import {techSignal} from './indicators';
import {referenceBasis} from './prices';
import {BASE_FOR_ASSET,getExnessBars,reasonOf} from './exness/market';
import type {TF} from './strategies/types';
import type {Asset,Candle,TechError,TechSignal,TechSnapshot,Timeframe} from './types';

export const TIMEFRAMES:Timeframe[]=['5m','15m','30m','1h','4h','1d'];
const ASSETS:Asset[]=['BTC','GOLD'];
// Reference data for the Exness symbols BTCUSD and XAUUSD. Exness itself has no public price API, so candles come from free public
// markets: BTC from BTC/USDT spot, gold from PAXG (a gold-backed token). Binance candles are moved onto the USD reference (Kraken BTC/USD,
// XAU/USD spot) with a measured ratio (see referenceBasis), so prices line up with the live price card. A constant ratio never changes a signal.
const SYMBOL:Record<Asset,string>={BTC:'BTCUSDT',GOLD:'PAXGUSDT'};
const KRAKEN_PAIR:Record<Asset,string>={BTC:'XBTUSD',GOLD:'PAXGUSD'};
const KRAKEN_MINUTES:Record<Timeframe,number>={'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'1d':1440};
// Longer timeframes change slowly, so cache them longer instead of re-fetching everything every poll.
const TTL:Record<Timeframe,number>={'5m':30_000,'15m':45_000,'30m':60_000,'1h':90_000,'4h':300_000,'1d':600_000};
const LIMIT=120;

type Provider={name:string;load:(asset:Asset,tf:Timeframe)=>Promise<Candle[]>};
async function json(url:string){
 const r=await fetch(url,{signal:AbortSignal.timeout(8000),cache:'no-store'});
 if(!r.ok)throw Error(`HTTP ${r.status}`);
 return r.json();
}
const num=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid candle');return n;};
export const parseBinanceKlines=(rows:unknown[][]):Candle[]=>rows.map(k=>({t:num(k[0]),o:num(k[1]),h:num(k[2]),l:num(k[3]),c:num(k[4])}));
/** Kraken OHLC rows are [time(s), open, high, low, close, vwap, volume, count]; the result key is the pair name, plus a "last" cursor. */
export function parseKrakenOhlc(j:{error?:string[];result?:Record<string,unknown>}):Candle[]{
 if(j?.error?.length)throw Error(j.error.join(', '));
 const key=Object.keys(j?.result??{}).find(k=>k!=='last');
 const rows=key?j.result![key] as unknown[][]:null;
 if(!Array.isArray(rows))throw Error('No candles in response');
 return rows.slice(-LIMIT).map(r=>({t:num(r[0])*1000,o:num(r[1]),h:num(r[2]),l:num(r[3]),c:num(r[4])}));
}
const providers:Provider[]=[
 {name:'Binance',load:async(a,tf)=>parseBinanceKlines(await json(`https://data-api.binance.vision/api/v3/klines?symbol=${SYMBOL[a]}&interval=${tf}&limit=${LIMIT}`))},
 {name:'Kraken',load:async(a,tf)=>parseKrakenOhlc(await json(`https://api.kraken.com/0/public/OHLC?pair=${KRAKEN_PAIR[a]}&interval=${KRAKEN_MINUTES[tf]}`))},
];

const EXNESS_TF:Record<Timeframe,TF>={'5m':'M5','15m':'M15','30m':'M30','1h':'H1','4h':'H4','1d':'D1'};
async function load(asset:Asset,tf:Timeframe):Promise<TechSignal>{
 const errors:string[]=[];
 // Exness bid candles first: the same prices the Exness Terminal charts. Public sources only when Exness cannot be used, and labelled so.
 let why:string;
 try{
  const e=await getExnessBars(BASE_FOR_ASSET[asset],EXNESS_TF[tf]);
  return techSignal(asset,tf,e.bars.slice(-LIMIT).map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close})),`Exness ${e.instrument} (bid)`);
 }catch(err){why=reasonOf(err);errors.push('Exness: '+why);}
 for(const p of providers){
  try{
   let candles=await p.load(asset,tf),label=p.name;
   if(p.name==='Binance'){
    const b=await referenceBasis(asset);
    if(b){const f=b.factor;candles=candles.map(c=>({t:c.t,o:c.o*f,h:c.h*f,l:c.l*f,c:c.c*f}));label=`Binance, adjusted to ${b.reference}`;}
   }
   return techSignal(asset,tf,candles,`${label}, FALLBACK: Exness unavailable (${why})`);
  }
  catch(e){errors.push(`${p.name}: ${e instanceof Error?e.message:e}`);}
 }
 throw Error(errors.join('; '));
}

const cache=new Map<string,{at:number;value:TechSignal}>();
const pending=new Map<string,Promise<TechSignal|TechError>>();
function get(asset:Asset,tf:Timeframe):Promise<TechSignal|TechError>{
 const key=`${asset}:${tf}`,hit=cache.get(key);
 if(hit&&Date.now()-hit.at<TTL[tf])return Promise.resolve(hit.value);
 let p=pending.get(key);
 if(!p){
  p=load(asset,tf)
   .then(value=>{cache.set(key,{at:Date.now(),value});return value;})
   // Serve the last good value (marked stale) rather than blanking the UI on a transient failure.
   .catch((e):TechSignal|TechError=>hit&&Date.now()-hit.at<TTL[tf]*10?{...hit.value,notes:[...hit.value.notes,'! stale: provider failed, showing last good data']}:{asset,tf,error:String(e)})
   .finally(()=>pending.delete(key));
  pending.set(key,p);
 }
 return p;
}

export async function technicals():Promise<TechSnapshot>{
 const items=await Promise.all(ASSETS.flatMap(a=>TIMEFRAMES.map(tf=>get(a,tf))));
 return {at:new Date().toISOString(),items};
}
