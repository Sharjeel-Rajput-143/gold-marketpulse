import type {Asset} from '../types';
import {ALL_TF,TF_MS,type Bar,type TF} from './types';
import {aggregate,MONDAY_ANCHOR} from './aggregate';
import {referenceBasis,type Basis} from '../prices';
import {BASE_FOR_ASSET,getExnessBars,reasonOf} from '../exness/market';

const BINANCE:Record<TF,string>={M1:'1m',M3:'3m',M5:'5m',M15:'15m',M30:'30m',H1:'1h',H4:'4h',D1:'1d',W1:'1w'};
/** Kraken has no 3-minute candles, so M3 is BUILT from completed M1 candles when Binance is unavailable (see aggregate.ts). */
const KRAKEN:Partial<Record<TF,number>>={M1:1,M5:5,M15:15,M30:30,H1:60,H4:240,D1:1440,W1:10080};
export const INSTRUMENT:Record<Asset,{binance:string;kraken:string;label:string;krakenLabel:string;note:string;symbol:'BTCUSD'|'XAUUSD'}>={
 BTC:{symbol:'BTCUSD',binance:'BTCUSDT',kraken:'XBTUSD',label:'BTC/USDT spot (Binance)',krakenLabel:'BTC/USD (Kraken)',note:'BTC/USDT is quoted in USDT and sits about 0.1% from BTC/USD, so prices are rescaled to the live Kraken BTC/USD reference. BTC trades continuously.'},
 GOLD:{symbol:'XAUUSD',binance:'PAXGUSDT',kraken:'PAXGUSD',label:'PAXG/USDT (Binance), a gold-backed token',krakenLabel:'PAXG/USD (Kraken), a gold-backed token',
  note:'PAXG is a token backed by physical gold. It is NOT XAU/USD spot or an Exness CFD: it trades 24/7 with its own liquidity and can sit about 0.1% to 1% away from spot. Prices are rescaled to the live XAU/USD spot reference when that feed is fresh. Session-based Gold strategies are therefore approximations.'},
};
const num=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid candle value');return n;};

/** Binance kline rows: [openTime, o, h, l, c, volume, closeTime, …]. A candle is closed once its closeTime has passed. */
export function parseBinance(rows:unknown[][],now=Date.now()):Bar[]{
 return rows.map(r=>({timestamp:num(r[0]),open:num(r[1]),high:num(r[2]),low:num(r[3]),close:num(r[4]),volume:num(r[5]),closed:num(r[6])<now}));
}
/** Kraken rows: [time(s), o, h, l, c, vwap, volume, count]. Closed when open + interval has passed. */
export function parseKraken(j:{error?:string[];result?:Record<string,unknown>},tf:TF,now=Date.now()):Bar[]{
 if(j?.error?.length)throw Error(j.error.join(', '));
 const key=Object.keys(j?.result??{}).find(k=>k!=='last'),rows=key?j.result![key] as unknown[][]:null;
 if(!Array.isArray(rows))throw Error('No candles in response');
 return rows.map(r=>({timestamp:num(r[0])*1000,open:num(r[1]),high:num(r[2]),low:num(r[3]),close:num(r[4]),volume:num(r[6]),closed:num(r[0])*1000+TF_MS[tf]<=now}));
}
/** Drops the forming candle: strategies must only ever see completed candles. */
export const completed=(b:Bar[])=>b.filter(x=>x.closed);

export type CandleSet={asset:Asset;tf:TF;bars:Bar[];source:string;fetchedAt:number;note:string;volume:'actual'|'none';
 /** true when the candles are quoted in USDT / a token (Binance), so they can be moved onto the USD reference */needsBasis?:boolean;
 /** set on the sets handed to strategies: the USD reference adjustment that was applied */basis?:Basis};
async function json(url:string){const r=await fetch(url,{signal:AbortSignal.timeout(8000),cache:'no-store'});if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}
const EXNESS_NOTE='Exness BID candles, the prices the Exness Terminal charts by default. Exness volume is a tick count, not traded volume, so volume-based strategies are unavailable on this data instead of using a made-up figure.';
/**
 * Exness first. Only if Exness cannot supply the candles (not configured, rejected key, network error) does the public chain below take
 * over, and the data source then says "fallback" and why, so a chart is never silently a different market.
 */
async function load(asset:Asset,tf:TF):Promise<CandleSet>{
 let why:string;
 try{
  const e=await getExnessBars(BASE_FOR_ASSET[asset],tf);
  return {asset,tf,bars:e.bars,source:`Exness ${e.instrument} (bid candles)`,fetchedAt:e.fetchedAt,note:EXNESS_NOTE,volume:'none'};
 }catch(err){why=reasonOf(err);}
 const r=await loadPublic(asset,tf);
 return {...r,source:`${r.source}, FALLBACK: Exness unavailable (${why})`,note:`Not Exness data: Exness is unavailable (${why}). ${r.note}`};
}
async function loadPublic(asset:Asset,tf:TF):Promise<CandleSet>{
 const ins=INSTRUMENT[asset],limit=tf==='M1'?1000:500,errors:string[]=[];
 try{
  const bars=parseBinance(await json(`https://data-api.binance.vision/api/v3/klines?symbol=${ins.binance}&interval=${BINANCE[tf]}&limit=${limit}`));
  return {asset,tf,bars,source:ins.label,fetchedAt:Date.now(),note:ins.note,volume:'actual',needsBasis:true};
 }catch(e){errors.push(`Binance: ${e instanceof Error?e.message:e}`);}
 const km=KRAKEN[tf];
 if(km){
  try{
   const bars=parseKraken(await json(`https://api.kraken.com/0/public/OHLC?pair=${ins.kraken}&interval=${km}`),tf).slice(-limit);
   return {asset,tf,bars,source:ins.krakenLabel,fetchedAt:Date.now(),note:ins.note,volume:'actual'};
  }catch(e){errors.push(`Kraken: ${e instanceof Error?e.message:e}`);}
 }else errors.push(`Kraken: no native ${tf} candles`);
 // last resort: derive from a finer native timeframe. Never overlapping, never partial (aggregate.ts drops incomplete buckets).
 const derive=tf==='M3'?{from:'M1' as TF,anchor:0}:tf==='W1'?{from:'D1' as TF,anchor:MONDAY_ANCHOR}:null;
 if(derive){
  try{
   const base=await getRaw(asset,derive.from),bars=aggregate(base.bars,derive.from,tf,derive.anchor);
   if(bars.length)return {asset,tf,bars,source:`${base.source}, ${tf} candles built from ${derive.from}`,fetchedAt:base.fetchedAt,note:ins.note,volume:base.volume,needsBasis:base.needsBasis};
   errors.push(`Aggregation from ${derive.from} produced no complete ${tf} candles`);
  }catch(e){errors.push(`Aggregation: ${e instanceof Error?e.message:e}`);}
 }
 throw Error(errors.join('; '));
}
const TTL:Record<TF,number>={M1:15_000,M3:25_000,M5:30_000,M15:60_000,M30:90_000,H1:120_000,H4:300_000,D1:600_000,W1:1_800_000};
const cache=new Map<string,CandleSet>(),pending=new Map<string,Promise<CandleSet>>();
/** Raw candle cache (exactly as the exchange sent them). */
function getRaw(asset:Asset,tf:TF):Promise<CandleSet>{
 const key=`${asset}:${tf}`,hit=cache.get(key);
 if(hit&&Date.now()-hit.fetchedAt<TTL[tf])return Promise.resolve(hit);
 let p=pending.get(key);
 if(!p){
  p=load(asset,tf).then(v=>{cache.set(key,v);return v;})
   .catch(e=>{if(hit&&Date.now()-hit.fetchedAt<TTL[tf]*10)return hit;throw e;}) // serve last good data; staleness is flagged separately
   .finally(()=>pending.delete(key));
  pending.set(key,p);
 }
 return p;
}

/** Multiplies prices (not volume) by the basis. A constant factor leaves indicator signals, percentages and R multiples unchanged. */
export const rescale=(bars:Bar[],f:number):Bar[]=>f===1?bars:bars.map(b=>({...b,open:b.open*f,high:b.high*f,low:b.low*f,close:b.close*f}));
// One shared factor per asset (30 s), so every timeframe read in the same evaluation uses the identical adjustment.
const basisCache=new Map<Asset,{at:number;v:Basis|null}>();
async function basisFor(asset:Asset):Promise<Basis|null>{
 const hit=basisCache.get(asset);if(hit&&Date.now()-hit.at<30_000)return hit.v;
 const v=await referenceBasis(asset);basisCache.set(asset,{at:Date.now(),v});return v;
}
const scaled=new WeakMap<CandleSet,{factor:number;set:CandleSet}>();
/**
 * Shared candle cache: indicators and strategies read the same set, so identical data is never downloaded per strategy.
 * Binance candles are moved onto the USD reference (Kraken BTC/USD, XAU/USD spot) so entry, stop and target levels match the prices
 * shown elsewhere; when no trustworthy reference exists the raw candles are used and the source label says so.
 */
export async function getCandles(asset:Asset,tf:TF):Promise<CandleSet>{
 const raw=await getRaw(asset,tf);
 if(!raw.needsBasis)return raw;
 const basis=await basisFor(asset);
 if(!basis){return {...raw,source:`${raw.source}, not adjusted to a USD reference`};}
 const m=scaled.get(raw);if(m&&m.factor===basis.factor)return m.set;
 const set:CandleSet={...raw,bars:rescale(raw.bars,basis.factor),basis,source:`${raw.source}, prices ×${basis.factor} to match ${basis.reference}`};
 scaled.set(raw,{factor:basis.factor,set});return set;
}
export async function getAll(asset:Asset,tfs:TF[]=ALL_TF){
 const out:Partial<Record<TF,CandleSet>>={},errors:Partial<Record<TF,string>>={};
 await Promise.all(tfs.map(async tf=>{try{out[tf]=await getCandles(asset,tf);}catch(e){errors[tf]=e instanceof Error?e.message:String(e);}}));
 return {sets:out,errors};
}
/** Data is stale when the newest completed candle is older than two intervals (plus a small allowance). */
export function freshness(bars:Bar[],tf:TF,now=Date.now()):{stale:boolean;ageMs:number|null;label:string}{
 const c=completed(bars),l=c[c.length-1];
 if(!l)return {stale:true,ageMs:null,label:'no completed candles'};
 const age=now-(l.timestamp+TF_MS[tf]),stale=age>2*TF_MS[tf]+120_000;
 return {stale,ageMs:age,label:stale?`stale: last completed candle closed ${Math.round(age/60000)} min ago`:'fresh'};
}
