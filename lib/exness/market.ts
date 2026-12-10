import {TF_MS,type Bar,type TF} from '../strategies/types';
import {ExnessError,exnessConfig,exnessGet,shared,type ExnessConfig} from './client';

/**
 * Exness market data (read-only): instrument discovery, bid candles, and a health/circuit state so the rest of the app can fall back to
 * other sources transparently. Candles are BID prices (what the Exness Terminal charts by default). Exness volume is a tick count, not
 * traded volume, so bars carry volume = null and volume-based strategies report themselves unavailable rather than use a fake figure.
 */
export type ExnessBase='XAUUSD'|'XAGUSD'|'BTCUSD'|'USTEC';
export const BASE_FOR_ASSET={BTC:'BTCUSD',GOLD:'XAUUSD'} as const;
export const EXNESS_BASES:ExnessBase[]=['XAUUSD','XAGUSD','BTCUSD','USTEC'];
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const iso=(ms:number)=>new Date(ms).toISOString().replace(/\.\d+Z$/,'Z');

// ---------------------------------------------------------------- health / circuit breaker
type Health={state:'unknown'|'ok'|'down';reason:string;since:number;downUntil:number};
const g=globalThis as unknown as {__exnessHealth?:Health};
const health:Health=g.__exnessHealth??={state:'unknown',reason:'',since:0,downUntil:0};
const AUTH_CODES=['AUTH_INVALID_API_KEY','AUTH_INVALID_SIGNATURE','AUTH_PERMISSION_DENIED','ACCOUNT_NOT_FOUND'];
/** A short, credential-free reason such as "AUTH_INVALID_SIGNATURE (HTTP 401)" or "network or timeout". */
export function reasonOf(e:unknown):string{
 if(e instanceof ExnessError){
  if(e.stage==='config')return e.message;
  return [e.code??e.stage,e.status?`(HTTP ${e.status})`:''].filter(Boolean).join(' ');
 }
 return 'unexpected error';
}
export function markFailure(e:unknown,now=Date.now()){
 const auth=e instanceof ExnessError&&!!e.code&&AUTH_CODES.includes(e.code);
 health.state='down';health.reason=reasonOf(e);health.since=now;health.downUntil=now+(auth?600_000:30_000); // do not hammer a rejected key
}
export function markOk(){health.state='ok';health.reason='';health.downUntil=0;} // a success proves the connection works: end any cool-down
export const exnessConfigured=()=>exnessConfig()!==null;
/** True when Exness should be tried: configured, and not in a cool-down after a failure. */
export const exnessUsable=(now=Date.now())=>exnessConfigured()&&now>=health.downUntil;
export const exnessHealth=()=>({configured:exnessConfigured(),state:health.state,reason:health.reason,retryAt:health.downUntil>Date.now()?new Date(health.downUntil).toISOString():null});
export const unavailableReason=()=>!exnessConfigured()?'Exness is not configured':health.reason||'Exness is cooling down after an error';
export const resetHealth=()=>{health.state='unknown';health.reason='';health.downUntil=0;};
/** Clears cached instrument names and candles (used by tests and after a configuration change). */
export const resetMarketCache=()=>{LIST.hit=undefined;cache.clear();asks.clear();};

// ---------------------------------------------------------------- request pacing (candles are limited to 2 requests / second)
const PACER=shared('pacer',()=>({next:0}));
async function paced<T>(fn:()=>Promise<T>):Promise<T>{
 const now=Date.now(),t=Math.max(now,PACER.next);PACER.next=t+550;
 if(t>now)await sleep(t-now);
 try{return await fn();}
 catch(e){
  if(e instanceof ExnessError&&e.code==='RATE_LIMIT'){await sleep(1500);return fn();} // one polite retry
  throw e;
 }
}

// ---------------------------------------------------------------- instruments
const LIST=shared('instruments',()=>({hit:undefined as {at:number;names:string[]}|undefined,pending:undefined as Promise<string[]>|undefined}));
export function instrumentNames(cfg:ExnessConfig):Promise<string[]>{
 if(LIST.hit&&Date.now()-LIST.hit.at<3_600_000)return Promise.resolve(LIST.hit.names);
 return LIST.pending??=paced(()=>exnessGet(cfg,`/v1/configuration/accounts/${cfg.accountId}/instruments`,'instruments')).then(j=>{
  const names=(j as {instruments?:unknown})?.instruments;
  if(!Array.isArray(names))throw new ExnessError('instruments',null,undefined,'Unexpected instrument list');
  const n=names.map(String);LIST.hit={at:Date.now(),names:n};return n;
 }).finally(()=>{LIST.pending=undefined;});
}
/** Picks the account's symbol for a base: an env override, else the exact name, else the shortest name that is the base plus up to 2 suffix characters (e.g. XAUUSDm). */
export function resolveInstrument(base:string,names:string[],override?:string):string|null{
 const up=new Map(names.map(n=>[n.toUpperCase(),n]));
 if(override&&up.has(override.toUpperCase()))return up.get(override.toUpperCase())!;
 if(up.has(base))return up.get(base)!;
 const c=names.filter(n=>n.toUpperCase().startsWith(base)&&n.length<=base.length+2).sort((a,b)=>a.length-b.length);
 return c[0]??null;
}
export async function instrumentFor(base:ExnessBase,cfg:ExnessConfig):Promise<string>{
 const r=resolveInstrument(base,await instrumentNames(cfg),process.env['EXNESS_SYMBOL_'+base]);
 if(!r)throw new ExnessError('instruments',null,'MARKET_INSTRUMENT_NOT_FOUND',`${base} is not available on this account`);
 return r;
}

// ---------------------------------------------------------------- candles
type Row={time?:unknown;open?:unknown;high?:unknown;low?:unknown;close?:unknown;bid?:{open?:unknown;high?:unknown;low?:unknown;close?:unknown}};
const fin=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n)||n<=0)throw Error('Invalid candle value');return n;};
/** Exness candle history → Bar[] (ascending, de-duplicated, bid prices, no volume). A bar is closed once open + timeframe has passed. */
export function parseCandles(json:unknown,tf:TF,now=Date.now()):Bar[]{
 const rows=(json as {candles?:unknown})?.candles;
 if(!Array.isArray(rows))throw Error('No candles in response');
 const byTime=new Map<number,Bar>();
 for(const r of rows as Row[]){
  const t=Date.parse(String(r.time));if(!Number.isFinite(t))throw Error('Invalid candle time');
  const p=r.bid??r; // price_type=both nests bid/ask; bid-only responses are flat
  byTime.set(t,{timestamp:t,open:fin(p.open),high:fin(p.high),low:fin(p.low),close:fin(p.close),volume:null,closed:t+TF_MS[tf]<=now});
 }
 return [...byTime.values()].sort((a,b)=>a.timestamp-b.timestamp);
}
const TTL:Record<TF,number>={M1:15_000,M3:25_000,M5:30_000,M15:60_000,M30:90_000,H1:120_000,H4:300_000,D1:600_000,W1:1_800_000};
const countFor=(tf:TF)=>tf==='M1'?1000:500; // the account limit is 1000 candles per request
export type ExnessBars={base:ExnessBase;instrument:string;tf:TF;bars:Bar[];/** when the request was sent: bars are marked closed as of then */requestedAt:number;fetchedAt:number};
const cache=shared('bars',()=>new Map<string,ExnessBars>()),pending=shared('barsPending',()=>new Map<string,Promise<ExnessBars>>());
async function fetchBars(base:ExnessBase,tf:TF,count:number):Promise<ExnessBars>{
 const cfg=exnessConfig();if(!cfg)throw new ExnessError('config',null,undefined,'Exness is not configured');
 const instrument=await instrumentFor(base,cfg),now=Date.now();
 // from = now with a negative count returns the newest N candles ending now, including the one still forming
 const path=`/v1/market-data/accounts/${cfg.accountId}/candles?instrument=${encodeURIComponent(instrument)}&timeframe=${tf}&from=${encodeURIComponent(iso(now))}&count=-${count}`;
 const bars=parseCandles(await paced(()=>exnessGet(cfg,path,'candles')),tf,now);
 if(!bars.length)throw new ExnessError('candles',null,'MARKET_NO_QUOTES','Exness returned no candles');
 return {base,instrument,tf,bars,requestedAt:now,fetchedAt:Date.now()};
}
// ---------------------------------------------------------------- candle boundaries (opt-in: callers that pass nothing behave as before)
/** A copy requested sooner than this after a close is not trusted to hold the final candle. */
export const SETTLE_MS=500;
/** Waits between requests while a closed candle is still missing: about 40 s in all, inside the 60 s a candle can be acted on. */
export const RETRY_MS=[2000,3000,5000,10000,15000] as const;
const closeAt=(tf:TF,at:number)=>Math.floor(at/TF_MS[tf])*TF_MS[tf];
/** True when the copy holds the newest candle that had closed by `at`. For timeframes up to H1, which start on whole UTC multiples. */
export function coversClose(v:ExnessBars,at:number):boolean{
 const end=closeAt(v.tf,at);
 return v.requestedAt>=end+SETTLE_MS&&v.bars.some(b=>b.closed&&b.timestamp===end-TF_MS[v.tf]);
}
type Ask={end:number;tries:number;limit:number;nextAt:number};
const asks=shared('barAsks',()=>new Map<string,Ask>());
/**
 * Permission for one extra request for a candle that is still missing. If the previous candle never arrived either (market closed,
 * provider outage), only one is allowed for the next.
 */
function mayAsk(key:string,end:number,now:number):boolean{
 let a=asks.get(key);
 if(!a||a.end!==end){a={end,tries:0,limit:a&&a.tries>=a.limit?1:RETRY_MS.length+1,nextAt:0};asks.set(key,a);}
 if(a.tries>=a.limit||now<a.nextAt)return false;
 a.nextAt=now+(RETRY_MS[a.tries]??0);a.tries++;
 return true;
}
/**
 * Shared cache + in-flight de-duplication: strategies, indicators and charts read the same Exness candles (one request per TTL).
 * With `closedThrough`, a cached copy is also thrown out as soon as a newer candle has closed than the ones it holds, and is kept as long
 * as it holds the newest one. The result may still lack that candle (not published, retries used up): check with `coversClose`.
 */
export function getExnessBars(base:ExnessBase,tf:TF,o:{closedThrough?:number}={}):Promise<ExnessBars>{
 const key=`${base}:${tf}`,hit=cache.get(key),live=!!hit&&Date.now()-hit.fetchedAt<TTL[tf];
 if(o.closedThrough===undefined){if(live)return Promise.resolve(hit!);}
 else if(hit){
  if(coversClose(hit,o.closedThrough)){asks.delete(key);return Promise.resolve(hit);}
  const end=closeAt(tf,o.closedThrough),now=Date.now();
  if(now<end+SETTLE_MS||!exnessUsable())return Promise.resolve(hit);
  // within the TTL this is an extra request, so it is rationed; joining one already in flight is free
  if(live&&!pending.has(key)&&!mayAsk(key,end,now))return Promise.resolve(hit);
 }
 if(!hit&&!exnessUsable())return Promise.reject(new ExnessError('config',null,undefined,unavailableReason()));
 let p=pending.get(key);
 if(!p){
  p=fetchBars(base,tf,countFor(tf)).then(v=>{cache.set(key,v);markOk();return v;})
   .catch(e=>{markFailure(e);if(hit&&Date.now()-hit.fetchedAt<TTL[tf]*10)return hit;throw e;}) // keep serving last good bars; staleness is flagged separately
   .finally(()=>pending.delete(key));
  pending.set(key,p);
 }
 return p;
}
/** Close of the last completed H1 bar at least 24 h old, for a 24-hour % change measured on Exness's own prices. */
export function change24h(bars:Bar[],price:number,now=Date.now()):number|null{
 const ref=[...bars].reverse().find(b=>b.timestamp+TF_MS.H1<=now-24*3_600_000);
 return ref?+((price/ref.close-1)*100).toFixed(2):null;
}
