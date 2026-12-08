import type {Asset} from './types';
import {BASE_FOR_ASSET,reasonOf} from './exness/market';
import {exnessChange24h,exnessQuote} from './exness/quotes';

export type LivePrice={asset:Asset;price:number;changePct24h:number|null;source:string;/** when we fetched it */at:string;/** when the provider says it last updated */providerAt:string|null;note?:string;
 /** Exness only: the two sides of the market, and their difference (the real spread) */bid?:number;ask?:number;spread?:number;
 /** true when Exness has not produced a new quote for 2+ minutes (market closed or feed idle); the last price is shown */stale?:boolean;
 /** set when this price is NOT from Exness: why Exness was not used */fallbackFrom?:string};
export type LivePrices={at:string;prices:Partial<Record<Asset,LivePrice>>;errors:Partial<Record<Asset,string>>};

const num=(v:unknown):number|null=>{const n=Number(v);return Number.isFinite(n)&&n>0?n:null;};
const pct=(v:unknown):number|null=>{const n=Number(v);return Number.isFinite(n)?+n.toFixed(2):null;};

/** Binance 24h tickers → {SYMBOL: {price, changePct}} */
export function parseBinanceTickers(rows:unknown):Record<string,{price:number;changePct:number|null}>{
 if(!Array.isArray(rows))throw Error('Unexpected ticker response');
 const out:Record<string,{price:number;changePct:number|null}>={};
 for(const r of rows){const p=num(r?.lastPrice);if(p&&typeof r.symbol==='string')out[r.symbol]={price:p,changePct:pct(r.priceChangePercent)};}
 return out;
}
/** Kraken ticker: c[0] = last trade, o = today's open (UTC day), so the % is "since 00:00 UTC", not rolling 24h. */
export function parseKrakenTicker(j:{error?:string[];result?:Record<string,{c?:string[];o?:string}>}){
 if(j?.error?.length)throw Error(j.error.join(', '));
 const t=Object.values(j?.result??{})[0];const price=num(t?.c?.[0]);if(!price)throw Error('No price in response');
 const open=num(t?.o);return {price,changePct:open?pct((price/open-1)*100):null};
}
/** Gold API: {price, updatedAt}. The provider refreshes roughly once a minute. */
export function parseGoldApi(j:{price?:unknown;updatedAt?:unknown}){
 const price=num(j?.price);if(!price)throw Error('Invalid gold price');
 const t=typeof j.updatedAt==='string'?Date.parse(j.updatedAt):NaN;
 return {price,providerAt:Number.isFinite(t)?new Date(t).toISOString():null};
}

async function get(url:string){
 const r=await fetch(url,{signal:AbortSignal.timeout(6000),cache:'no-store'});
 if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();
}
/** Tiny shared cache + in-flight dedupe: many visitors polling every few seconds cost one upstream call per TTL. Serves stale data (≤5 min) on failure. */
function cached<T>(ttl:number,fn:()=>Promise<T>){
 let hit:{at:number;v:T}|undefined,pending:Promise<T>|undefined;
 return ()=>{
  if(hit&&Date.now()-hit.at<ttl)return Promise.resolve(hit.v);
  return pending??=fn().then(v=>{hit={at:Date.now(),v};return v;}).catch(e=>{if(hit&&Date.now()-hit.at<300_000)return hit.v;throw e;}).finally(()=>{pending=undefined;});
 };
}
const binance=cached(3000,async()=>parseBinanceTickers(await get('https://data-api.binance.vision/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22PAXGUSDT%22%5D')));
const kraken=cached(5000,async()=>parseKrakenTicker(await get('https://api.kraken.com/0/public/Ticker?pair=XBTUSD')));
const goldSpot=cached(10_000,async()=>parseGoldApi(await get('https://api.gold-api.com/price/XAU')));

/**
 * USD reference basis. Candles come from Binance (BTC/USDT, PAXG/USDT), which are not quoted in USD and can sit a little away from
 * the Exness-style BTC/USD and XAU/USD prices. The basis is reference ÷ candle-source, measured from two tickers fetched at the same
 * moment. Multiplying a candle series by it moves absolute levels onto the USD reference while leaving every ratio-based result
 * (indicator signals, R multiples, percentage moves) unchanged. Rejected when implausible (±1.5 %) or when the gold spot feed is stale
 * (market closed: spot is frozen while PAXG keeps trading, so the ratio would measure the closure, not a basis).
 */
export type Basis={factor:number;reference:string;measuredAt:string};
export const BASIS_LIMIT=0.015,GOLD_SPOT_MAX_AGE_MS=10*60_000;
export function basisFactor(ref:unknown,src:unknown,limit=BASIS_LIMIT):number|null{
 const r=Number(ref),s=Number(src),f=r/s;
 return Number.isFinite(f)&&r>0&&s>0&&Math.abs(f-1)<=limit?+f.toFixed(5):null;
}
export const goldSpotFresh=(providerAt:string|null,now=Date.now())=>{const t=providerAt?Date.parse(providerAt):NaN;return Number.isFinite(t)&&now-t<=GOLD_SPOT_MAX_AGE_MS;};
export async function referenceBasis(asset:Asset):Promise<Basis|null>{
 try{
  const b=await binance(),measuredAt=new Date().toISOString();
  // best reference: the live Exness bid, so fallback candles land on the same price level as the Exness Terminal
  try{
   const q=await exnessQuote(BASE_FOR_ASSET[asset]);
   if(!q.stale&&q.via!=='1-minute candle'){const f=basisFactor(q.bid,(asset==='BTC'?b.BTCUSDT:b.PAXGUSDT)?.price);if(f)return {factor:f,reference:`Exness ${BASE_FOR_ASSET[asset]} bid`,measuredAt};}
  }catch{/* Exness unavailable: use the public USD references below */}
  if(asset==='BTC'){const k=await kraken(),f=basisFactor(k.price,b.BTCUSDT?.price);return f?{factor:f,reference:'Kraken BTC/USD',measuredAt}:null;}
  const g=await goldSpot();if(!goldSpotFresh(g.providerAt))return null;
  const f=basisFactor(g.price,b.PAXGUSDT?.price);return f?{factor:f,reference:'gold XAU/USD spot',measuredAt}:null;
 }catch{return null;}
}

async function btcFallback():Promise<LivePrice>{
 const at=new Date().toISOString();
 // Price from the USD-quoted market (Exness BTCUSD is USD); the rolling 24h % comes from Binance, as Kraken only gives "since 00:00 UTC".
 try{
  const k=await kraken();let change:number|null=null;
  try{change=(await binance()).BTCUSDT?.changePct??null;}catch{/* optional */}
  return {asset:'BTC',price:k.price,changePct24h:change??k.changePct,source:'Kraken BTC/USD',at,providerAt:null,note:change===null?'% change is since 00:00 UTC.':'USD-quoted price; 24h % is from Binance BTC/USDT.'};
 }catch{
  const t=(await binance()).BTCUSDT;if(!t)throw Error('missing BTCUSDT');
  return {asset:'BTC',price:t.price,changePct24h:t.changePct,source:'Binance BTC/USDT',at,providerAt:null,note:'Fallback: quoted in USDT, so it can sit slightly above BTC/USD.'};
 }
}
async function goldFallback():Promise<LivePrice>{
 const at=new Date().toISOString();
 // 24h % comes from PAXG (a rolling 24h figure); spot XAU itself has no free % field.
 let change:number|null=null,paxg:number|null=null;
 try{const t=(await binance()).PAXGUSDT;if(t){change=t.changePct;paxg=t.price;}}catch{/* optional */}
 try{const g=await goldSpot();return {asset:'GOLD',price:g.price,changePct24h:change,source:'Gold API XAU/USD spot',at,providerAt:g.providerAt,note:'Spot price; the provider updates about once a minute. 24h % is from the PAXG gold token.'};}
 catch(e){if(paxg===null)throw e;return {asset:'GOLD',price:paxg,changePct24h:change,source:'Binance PAXG/USDT (gold token)',at,providerAt:null,note:'Fallback: PAXG is a token and can trade away from XAU spot (about 0.1–1%).'};}
}

/**
 * Exness first: the bid the Exness Terminal charts, with the real ask and spread. Only when Exness cannot be used (not configured, rejected
 * key, network error, no quote) does the public source take over, and the card then says so and why. A stale Exness quote (market closed) is
 * still the Exness price, flagged, rather than a different market's price.
 */
async function withExness(asset:Asset,fallback:()=>Promise<LivePrice>):Promise<LivePrice>{
 let why:string;
 try{
  const base=BASE_FOR_ASSET[asset],q=await exnessQuote(base),change=await exnessChange24h(base,q.bid);
  return {asset,price:q.bid,bid:q.bid,...(q.ask!==null?{ask:q.ask,spread:q.spread??undefined}:{}),changePct24h:change,source:`Exness ${base} (bid, ${q.via})`,at:new Date().toISOString(),providerAt:new Date(q.at).toISOString(),stale:q.stale||undefined,
   note:q.stale?`No new Exness quote for ${Math.round(q.ageMs/60000)} min: the market may be closed. Showing the last Exness price.`:q.ask===null?'Bid from Exness candle data; the live ask is not available right now.':'Live Exness bid and ask.'};
 }catch(e){why=reasonOf(e);}
 const p=await fallback();
 return {...p,source:`${p.source} (fallback)`,fallbackFrom:`Exness unavailable: ${why}`,note:[`Not an Exness price: Exness is unavailable (${why}).`,p.note].filter(Boolean).join(' ')};
}
const btc=()=>withExness('BTC',btcFallback),gold=()=>withExness('GOLD',goldFallback);

export async function livePrices():Promise<LivePrices>{
 const [b,g]=await Promise.allSettled([btc(),gold()]);
 const prices:LivePrices['prices']={},errors:LivePrices['errors']={};
 if(b.status==='fulfilled')prices.BTC=b.value;else errors.BTC='Provider unavailable';
 if(g.status==='fulfilled')prices.GOLD=g.value;else errors.GOLD='Provider unavailable';
 return {at:new Date().toISOString(),prices,errors};
}
