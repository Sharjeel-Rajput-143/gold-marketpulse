import {buildReading,type Candle} from '../technical-rating';
import {cached,fetchJson,takeCredit} from '../cache';
import {TF_MS,TIMEFRAMES,unavailableReading,unavailableResult,type Provider,type ProviderAccess,type ProviderResult,type Reading,type Tf} from './types';

/**
 * Twelve Data (https://twelvedata.com/docs). Authorised access with the account's own API key (server-side env only, never sent to the browser).
 *
 * Design:
 *  - one documented `time_series` request per timeframe and closed candle (1 credit each); RSI, MACD, ADX, ATR, Bollinger Bands, Stochastic and
 *    the moving averages are calculated locally from those candles by lib/nq/technical-rating.ts. Calling each indicator endpoint separately
 *    would cost ~8x the credits for numbers we can compute exactly, which matters on the free plan (8 credits/minute, 800/day);
 *  - symbol safety: "NDX" alone resolves to an unrelated German company on Twelve Data. Data is accepted only when the response says the
 *    instrument is an index or future AND the price is plausible for the Nasdaq-100, so wrong-instrument data can never reach the dashboard;
 *  - symbol, exchange and type are configurable (TWELVE_DATA_SYMBOL / _EXCHANGE / _TYPE) because index/futures entitlements depend on the plan;
 *  - personal-use plans forbid showing the data to the public, so the API route that serves it is admin-only.
 * Verified 2026-12-08 without a key: response shape (using the public demo key), symbol ambiguity, and plan limits. Index/futures entitlement
 * could not be verified because no TWELVE_DATA_API_KEY is configured.
 */
export const twelveDataAccess:ProviderAccess={provider:'twelve-data',url:'https://twelvedata.com/docs/technical-indicators',status:'integrated-needs-key',summary:'Integrated via the documented time_series endpoint; needs TWELVE_DATA_API_KEY. Index/futures entitlement depends on the plan and is unverified.'};
const META={id:'twelve-data' as const,label:'Twelve Data (Nasdaq-100)',external:true,market:'NQ futures / Nasdaq-100 (external)' as const};
const INTERVAL:Record<Tf,string>={M1:'1min',M5:'5min',M15:'15min',M30:'30min',H1:'1h',H4:'4h',D1:'1day'};
const BASE='https://api.twelvedata.com/time_series';

export type TdConfig={apiKey:string;symbol:string;exchange?:string;type?:string;timeframes:Tf[];perMinute:number;perDay:number};
export function tdConfig(env:Record<string,string|undefined>=process.env):TdConfig|null{
 const apiKey=env.TWELVE_DATA_API_KEY?.trim();if(!apiKey)return null;
 const want=(env.TWELVE_DATA_TIMEFRAMES??'M5,M15,M30,H1,H4,D1').split(',').map(x=>x.trim().toUpperCase()).filter((x):x is Tf=>(TIMEFRAMES as readonly string[]).includes(x));
 const n=(v:string|undefined,d:number)=>{const x=Number(v);return Number.isFinite(x)&&x>0?x:d;};
 return {apiKey,symbol:env.TWELVE_DATA_SYMBOL?.trim()||'NDX',exchange:env.TWELVE_DATA_EXCHANGE?.trim()||undefined,type:env.TWELVE_DATA_TYPE?.trim()||undefined,timeframes:want,perMinute:n(env.TWELVE_DATA_CREDITS_PER_MIN,8),perDay:n(env.TWELVE_DATA_DAILY_LIMIT,800)};
}
const parseTime=(s:string)=>Date.parse(s.includes(' ')||s.includes('T')?s.replace(' ','T')+(/Z|[+-]\d\d:?\d\d$/.test(s)?'':'Z'):s+'T00:00:00Z');
export type TdSeries={instrument:string;candles:Candle[]};
/** Validates a time_series response and returns ascending CLOSED candles. Throws a credential-free Error otherwise. */
export function parseTimeSeries(body:unknown,tf:Tf,now=Date.now(),secret=''):TdSeries{
 const b=body as {status?:string;code?:number;message?:string;meta?:{symbol?:string;type?:string;exchange?:string};values?:Record<string,string>[]}|null;
 if(!b||typeof b!=='object')throw new Error('Twelve Data returned an unreadable response');
 if(b.status==='error'||(b.code&&b.code>=400)){
  const msg=String(b.message??'').replace(secret||'\u0000','***').slice(0,100);
  throw new Error(`Twelve Data error ${b.code??''}: ${msg}`.trim());
 }
 const type=String(b.meta?.type??'').toLowerCase();
 if(!/index|future/.test(type))throw new Error(`Symbol did not resolve to an index or futures instrument (got "${b.meta?.type??'unknown'}")`);
 if(!Array.isArray(b.values)||!b.values.length)throw new Error('Twelve Data returned no candles');
 const byTime=new Map<number,Candle>();
 for(const r of b.values){
  const t=parseTime(String(r.datetime)),o=+r.open,h=+r.high,l=+r.low,c=+r.close,v=r.volume===undefined?NaN:+r.volume;
  if(![t,o,h,l,c].every(Number.isFinite)||h<Math.max(o,c)||l>Math.min(o,c))throw new Error('Twelve Data returned an invalid candle');
  byTime.set(t,{t,o,h,l,c,v:Number.isFinite(v)&&v>0?v:null});
 }
 const candles=[...byTime.values()].sort((a,c)=>a.t-c.t).filter(x=>x.t+TF_MS[tf]<=now);
 const last=candles[candles.length-1];
 if(!last||last.c<5000||last.c>100000)throw new Error('Price is not plausible for the Nasdaq-100; refusing to use this symbol');
 return {instrument:`${b.meta?.symbol??'?'} (${b.meta?.type??'?'}, ${b.meta?.exchange??'?'})`,candles};
}
async function loadSeries(cfg:TdConfig,tf:Tf,now:number):Promise<TdSeries>{
 if(!takeCredit('td-min',cfg.perMinute,60_000)||!takeCredit('td-day',cfg.perDay,86_400_000))throw new Error('Twelve Data credit limit reached; waiting');
 const q=new URLSearchParams({symbol:cfg.symbol,interval:INTERVAL[tf],outputsize:'300',order:'ASC',timezone:'UTC',apikey:cfg.apiKey});
 if(cfg.exchange)q.set('exchange',cfg.exchange);if(cfg.type)q.set('type',cfg.type);
 const {body}=await fetchJson(`${BASE}?${q}`,9000);
 return parseTimeSeries(body,tf,now,cfg.apiKey);
}
export function makeTwelveData(env:Record<string,string|undefined>=process.env):Provider{
 return {
  ...META,
  async fetch(now=Date.now()):Promise<ProviderResult>{
   const cfg=tdConfig(env);
   if(!cfg)return unavailableResult(META,'TWELVE_DATA_API_KEY is not configured',null,now);
   const readings={} as Record<Tf,Reading>;let instrument:string|null=null,anyOk=false,firstError='';
   // one request per timeframe per candle period (5 s after the close), so credits are spent only when a new candle exists
   const series=async(tf:Tf)=>cached(`td:${cfg.symbol}:${tf}:${Math.floor((now-5000)/TF_MS[tf])}`,TF_MS[tf]*2,()=>loadSeries(cfg,tf,now),{backoffBaseMs:60_000,backoffMaxMs:900_000,now});
   let daily:Candle[]|null=null;
   if(cfg.timeframes.includes('D1')){try{const d=await series('D1');daily=d.value.candles;instrument=d.value.instrument;}catch(e){firstError=(e as Error).message;}}
   await Promise.all(TIMEFRAMES.map(async tf=>{
    if(!cfg.timeframes.includes(tf)){readings[tf]=unavailableReading('twelve-data',instrument??cfg.symbol,tf,'Timeframe not enabled for Twelve Data (TWELVE_DATA_TIMEFRAMES)',now);return;}
    try{
     const s=(await series(tf)).value;instrument=s.instrument;
     readings[tf]=buildReading({provider:'twelve-data',instrument:s.instrument,timeframe:tf,candles:s.candles,daily,now});
     if(readings[tf].rating!=='UNAVAILABLE')anyOk=true;
    }catch(e){const m=(e as Error).message;firstError||=m;readings[tf]=unavailableReading('twelve-data',instrument??cfg.symbol,tf,m,now);}
   }));
   return {provider:'twelve-data',label:META.label,instrument,market:META.market,external:true,available:anyOk,reason:anyOk?undefined:firstError||'No data',fetchedAt:now,readings};
  },
 };
}
export const twelveDataProvider=makeTwelveData();
