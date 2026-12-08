import {ExnessError,accessPoint,assertExnessHost,exnessGet,keyFor,resetAccessPoint,type ExnessConfig} from './client';
import {signedHeaders} from './signing';

/**
 * Exness order sender. This is the ONLY file that can place or close a trade, and it is deliberately narrow:
 *  - one instrument (USTEC, or EXNESS_SYMBOL_USTEC), market orders to open and "close position" to close - nothing else is reachable;
 *  - live sending needs NQ_LIVE_ENABLED=true in the server environment (off by default) on top of the engine being armed in live mode;
 *  - every order needs a stop loss and a volume at or below NQ_MAX_LOTS (hard-capped at HARD_MAX_LOTS);
 *  - closing re-reads the account first and only closes a position that is on the allowed instrument.
 * Other instruments on the account (for example the gold bot's XAUUSD positions) can never be opened, changed or closed from here.
 */
export const HARD_MAX_LOTS=0.5;
export const tradeInstrument=(env:Record<string,string|undefined>=process.env)=>env.EXNESS_SYMBOL_USTEC?.trim()||'USTEC';
export const liveEnabled=(env:Record<string,string|undefined>=process.env)=>env.NQ_LIVE_ENABLED==='true';
export const maxLots=(env:Record<string,string|undefined>=process.env)=>{const n=Number(env.NQ_MAX_LOTS??0.1);return Number.isFinite(n)&&n>0?Math.min(n,HARD_MAX_LOTS):0.1;};

export type Side='BUY'|'SELL';
export type Pos={id:string;side:Side;lots:number;openPrice:number|null;at:string|null};
export type Snap={balance:number;equity:number;usedMargin:number;ustec:Pos[];otherCount:number;orderCount:number};
export type OpResult={ok:boolean;operationId:string|null;status:'confirmed'|'rejected'|'failed'|'pending'|'unknown';errorCode?:string};

const num=(v:unknown)=>{const n=typeof v==='string'||typeof v==='number'?Number(v):NaN;return Number.isFinite(n)?n:null;};
export function parseSnapshot(raw:unknown,instrument=tradeInstrument()):Snap{
 const j=raw as {account_state?:{balance?:unknown;equity?:unknown;used_margin?:unknown};positions?:unknown[];orders?:unknown[]}|null;
 const a=j?.account_state,balance=num(a?.balance),equity=num(a?.equity),used=num(a?.used_margin);
 if(!j||balance===null||equity===null||used===null||!Array.isArray(j.positions??[]))throw new ExnessError('snapshot',null,undefined,'Unexpected account snapshot');
 const ustec:Pos[]=[];let other=0;
 for(const p of (j.positions??[]) as Record<string,unknown>[]){
  if(p?.state==='closed')continue;
  if(p?.instrument!==instrument){other++;continue;}
  const lots=num(p.volume),side=p.direction==='buy'?'BUY':p.direction==='sell'?'SELL':null;
  if(!side||lots===null||typeof p.position_id!=='string')throw new ExnessError('snapshot',null,undefined,'Unreadable position in snapshot');
  ustec.push({id:p.position_id,side,lots,openPrice:num(p.open_price),at:typeof p.create_time==='string'?p.create_time:null});
 }
 const orderCount=((j.orders??[]) as {instrument?:unknown}[]).filter(o=>o?.instrument===instrument).length;
 return {balance,equity,usedMargin:used,ustec,otherCount:other,orderCount};
}
export async function readSnapshot(cfg:ExnessConfig):Promise<Snap>{return parseSnapshot(await exnessGet(cfg,`/v1/trading/accounts/${cfg.accountId}/snapshot`,'snapshot'));}

export type Conditions={pointDigits:number;volumeMin:number;volumeMax:number;volumeStep:number;execMode:string;tradeMode:string};
export async function readConditions(cfg:ExnessConfig,instrument=tradeInstrument()):Promise<Conditions>{
 const j=await exnessGet(cfg,`/v1/configuration/accounts/${cfg.accountId}/instruments/${encodeURIComponent(instrument)}/conditions`,'conditions') as Record<string,unknown>;
 const pointDigits=num(j.point_digits),volumeMin=num(j.volume_min),volumeMax=num(j.volume_max),volumeStep=num(j.volume_step);
 if(pointDigits===null||volumeMin===null||volumeMax===null||volumeStep===null)throw new ExnessError('conditions',null,undefined,'Unexpected instrument conditions');
 return {pointDigits,volumeMin,volumeMax,volumeStep,execMode:String(j.exec_mode??''),tradeMode:String(j.trade_mode??'')};
}
/** Throws when the volume breaks the instrument's min/max/step. */
export function checkVolume(lots:number,c:Pick<Conditions,'volumeMin'|'volumeMax'|'volumeStep'>){
 const steps=(lots-c.volumeMin)/c.volumeStep;
 if(!(lots>=c.volumeMin-1e-9&&lots<=c.volumeMax+1e-9&&Math.abs(steps-Math.round(steps))<1e-6))throw new ExnessError('order',null,'TRADING_RULE_INVALID_VOLUME_STEP','Volume breaks the instrument volume rules');
}
export const formatPrice=(p:number,digits:number)=>p.toFixed(Math.max(0,Math.min(8,digits)));
const formatLots=(l:number)=>String(Number(l.toFixed(4)));

function assertLive(){if(!liveEnabled())throw new ExnessError('order',null,'LIVE_DISABLED','Live trading is not enabled on this server (NQ_LIVE_ENABLED)');}
const IDEM=/^[A-Za-z0-9._~-]{5,128}$/;

async function send(cfg:ExnessConfig,method:'POST'|'DELETE',pathWithQuery:string,body:string|undefined,key:string):Promise<{operation_id?:unknown}>{
 const own=`/v1/trading/accounts/${cfg.accountId}/positions`;
 const allowed=method==='POST'?pathWithQuery===own:new RegExp(`^${own.replace(/\//g,'\\/')}\\/\\d{1,20}$`).test(pathWithQuery);
 if(!allowed||!IDEM.test(key))throw new ExnessError('order',null,undefined,'Blocked: only USTEC position open/close requests may be sent');
 const attempt=async()=>{
  const u=assertExnessHost(await accessPoint(cfg));
  let res:Response;
  try{
   res=await fetch(u.origin+pathWithQuery,{method,cache:'no-store',signal:AbortSignal.timeout(12000),body,headers:{...signedHeaders({apiKey:cfg.apiKey,key:keyFor(cfg),method,pathWithQuery,body,idempotencyKey:key}),...(body?{'Content-Type':'application/json'}:{}),'User-Agent':'MarketPulse/0.1'}});
  }catch{throw new ExnessError('order',null,'NETWORK','Order request failed (network or timeout)');}
  if(!res.ok){let code:string|undefined;try{const j=await res.json() as {code?:unknown;error?:{code?:unknown}};const c=j?.code??j?.error?.code;code=typeof c==='string'?c.replace(/[^A-Z0-9_]/g,'').slice(0,40):c!==undefined?String(c).slice(0,10):undefined;}catch{/* not JSON */}throw new ExnessError('order',res.status,code);}
  return await res.json().catch(()=>({})) as {operation_id?:unknown};
 };
 try{return await attempt();}
 catch(e){
  // Same idempotency key on the retry: if the first request did arrive, Exness returns the original operation and does not trade twice.
  if(e instanceof ExnessError&&(e.status===null||e.status>=500)){resetAccessPoint(cfg);return attempt();}
  throw e;
 }
}
/** Exness reports a numeric error_code (e.g. 5001) and the readable reason (e.g. TRADING_RULE_VOLUME_TOO_SMALL) in error_message. */
export function operationErrorCode(j:{error_code?:unknown;error_message?:unknown}):string|undefined{
 const clean=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v).replace(/[^A-Za-z0-9_]/g,'').slice(0,60):'';
 return clean(j.error_message)||clean(j.error_code)||undefined;
}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
export async function waitForOperation(cfg:ExnessConfig,operationId:string,tries=12,gapMs=1000):Promise<OpResult>{
 if(!/^\d{1,20}$/.test(operationId))return {ok:false,operationId:null,status:'unknown'};
 for(let i=0;i<tries;i++){
  if(i)await sleep(gapMs);
  try{
   const j=await exnessGet(cfg,`/v1/trading/accounts/${cfg.accountId}/operations/${operationId}`,'operation') as {status?:string;error_code?:unknown;error_message?:unknown};
   if(j.status==='confirmed')return {ok:true,operationId,status:'confirmed'};
   if(j.status==='rejected'||j.status==='failed')return {ok:false,operationId,status:j.status,errorCode:operationErrorCode(j)};
  }catch(e){if(e instanceof ExnessError&&e.status===404&&i<3)continue;}
 }
 return {ok:false,operationId,status:'pending'};
}
const ack=(j:{operation_id?:unknown})=>typeof j.operation_id==='string'||typeof j.operation_id==='number'?String(j.operation_id):null;

/** Opens a market position with a mandatory stop loss. Throws before any request when a guard fails. */
export async function openMarket(cfg:ExnessConfig,a:{instrument:string;side:Side;lots:number;stopLoss:number;pointDigits:number;key:string;comment?:string}):Promise<OpResult>{
 assertLive();
 if(a.instrument!==tradeInstrument())throw new ExnessError('order',null,undefined,'Blocked: instrument not allowed');
 if(!Number.isFinite(a.lots)||a.lots<=0||a.lots>maxLots())throw new ExnessError('order',null,undefined,'Blocked: volume above NQ_MAX_LOTS');
 if(!Number.isFinite(a.stopLoss)||a.stopLoss<=0)throw new ExnessError('order',null,undefined,'Blocked: a stop loss is required');
 const body=JSON.stringify({instrument:a.instrument,side:a.side==='BUY'?'buy':'sell',volume:formatLots(a.lots),stop_loss_price:formatPrice(a.stopLoss,a.pointDigits),comment:(a.comment??'bluesharknq').slice(0,24)});
 const id=ack(await send(cfg,'POST',`/v1/trading/accounts/${cfg.accountId}/positions`,body,a.key));
 return id?waitForOperation(cfg,id):{ok:false,operationId:null,status:'unknown'};
}
/**
 * Closes one position, after re-reading the account to prove it is an open position on the allowed instrument.
 * `ownSession` is for a visitor closing a position on THEIR OWN account with THEIR OWN key (never the server's env account): closing only
 * reduces risk and is the visitor's explicit click, so it does not need the server's NQ_LIVE_ENABLED switch (which gates opening orders).
 */
export async function closeUstecPosition(cfg:ExnessConfig,positionId:string,key:string,opts:{ownSession?:boolean}={}):Promise<OpResult>{
 if(!opts.ownSession)assertLive();
 if(!/^\d{1,20}$/.test(positionId))throw new ExnessError('order',null,undefined,'Blocked: invalid position id');
 const snap=await readSnapshot(cfg);
 if(!snap.ustec.some(p=>p.id===positionId))throw new ExnessError('order',null,undefined,'Blocked: position is not an open position on the allowed instrument');
 const id=ack(await send(cfg,'DELETE',`/v1/trading/accounts/${cfg.accountId}/positions/${positionId}`,undefined,key));
 return id?waitForOperation(cfg,id):{ok:false,operationId:null,status:'unknown'};
}
