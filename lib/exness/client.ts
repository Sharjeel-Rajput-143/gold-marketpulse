import type {KeyObject} from 'node:crypto';
import {loadPrivateKey,signedHeaders} from './signing';

/**
 * READ-ONLY Exness client. It can only issue GET requests to an allowlist of configuration, market-data and account-state paths:
 * the trading endpoints (orders, positions) are unreachable from this file by construction. Orders live in trading.ts, which is gated separately.
 * Credentials come from server environment variables and never appear in responses, errors or logs.
 */
export type ExnessConfig={apiKey:string;secret:string;accountId:string;gateway:string};
export function exnessConfig(env:Record<string,string|undefined>=process.env):ExnessConfig|null{
 const apiKey=env.EXNESS_LIVE_API_KEY?.trim(),secret=env.EXNESS_LIVE_API_SECRET?.trim(),accountId=env.EXNESS_LIVE_ACCOUNT_ID?.trim(),gateway=env.EXNESS_GATEWAY_URL?.trim();
 return apiKey&&secret&&accountId&&gateway?{apiKey,secret,accountId,gateway}:null;
}
export const missingConfig=(env:Record<string,string|undefined>=process.env)=>['EXNESS_LIVE_API_KEY','EXNESS_LIVE_API_SECRET','EXNESS_LIVE_ACCOUNT_ID','EXNESS_GATEWAY_URL'].filter(k=>!env[k]?.trim());

/**
 * Process-wide state. Next.js can bundle each API route separately, which would give every route its own copy of module-level variables:
 * separate rate-limit pacers (and so HTTP 429s), separate caches and separate WebSocket connections. Keeping state on globalThis makes
 * every route share one pacer, one cache and one stream.
 */
const GLOBAL=globalThis as unknown as {__exnessShared?:Record<string,unknown>};
export function shared<T>(name:string,init:()=>T):T{const s=GLOBAL.__exnessShared??={};return (s[name] as T|undefined)??(s[name]=init() as unknown) as T;}

export class ExnessError extends Error{constructor(public stage:string,public status:number|null,public code?:string,message?:string){super(message??`Exness ${stage} failed${status?` (HTTP ${status})`:''}`);}}
const CODES:Record<number,string>={1:'RATE_LIMIT',2:'TEMPORARILY_UNAVAILABLE',1000:'AUTH_INVALID_API_KEY',1001:'AUTH_INVALID_SIGNATURE',1002:'AUTH_PERMISSION_DENIED',2000:'ACCOUNT_NOT_FOUND'};

/** Only these GET paths may ever be signed and sent. */
const ACCOUNT=/^\d{1,20}$/;
export function isReadOnlyPath(pathWithQuery:string,accountId:string):boolean{
 if(!ACCOUNT.test(accountId))return false;
 const [path,query='']=pathWithQuery.split('?');
 const a=`/v1/configuration/accounts/${accountId}`;
 if(path==='/v1/trading/access-point')return query===`account_id=${accountId}`;
 if(path===`${a}/account`||path===`${a}/instruments`||path===`${a}/limits`)return query==='';
 if(new RegExp(`^${a.replace(/\//g,'\\/')}\\/instruments\\/[A-Za-z0-9._-]{1,11}\\/conditions$`).test(path))return query==='';
 if(path===`/v1/market-data/accounts/${accountId}/candles`)return true;
 // Read-only account state: open positions/orders snapshot and the status of an earlier operation.
 if(path===`/v1/trading/accounts/${accountId}/snapshot`)return query==='';
 if(new RegExp(`^/v1/trading/accounts/${accountId}/operations/\\d{1,20}$`).test(path))return query==='';
 return false;
}
export function assertExnessHost(raw:string):URL{
 let u:URL;try{u=new URL(raw.startsWith('https://')?raw:'https://'+raw);}catch{throw new ExnessError('config',null,undefined,'Invalid Exness host');}
 if(u.protocol!=='https:'||!/(^|\.)(exness\.com|exness-api\.com)$/.test(u.hostname)||u.username||u.password||u.port)throw new ExnessError('config',null,undefined,'Exness host is not allowed');
 return u;
}
const keyCache=shared('keys',()=>new Map<string,KeyObject>());
export const keyFor=(c:ExnessConfig)=>{let k=keyCache.get(c.accountId);if(!k){k=loadPrivateKey(c.secret);keyCache.set(c.accountId,k);}return k;};

async function request(c:ExnessConfig,host:string,pathWithQuery:string,stage:string):Promise<unknown>{
 if(!isReadOnlyPath(pathWithQuery,c.accountId))throw new ExnessError(stage,null,undefined,'Blocked: only read-only market-data paths may be called');
 const u=assertExnessHost(host);
 let res:Response;
 try{
  res=await fetch(u.origin+pathWithQuery,{method:'GET',cache:'no-store',signal:AbortSignal.timeout(9000),headers:{...signedHeaders({apiKey:c.apiKey,key:keyFor(c),method:'GET',pathWithQuery}),'User-Agent':'MarketPulse/0.1'}});
 }catch{throw new ExnessError(stage,null,'NETWORK','Exness request failed (network or timeout)');}
 if(!res.ok){
  let code:string|undefined;
  try{const j=await res.json() as {code?:unknown;error?:{code?:unknown}};const n=Number(j?.code??j?.error?.code);code=CODES[n]??(typeof j?.code==='string'?String(j.code).replace(/[^A-Z0-9_]/g,'').slice(0,40):undefined);}catch{/* body not JSON */}
  throw new ExnessError(stage,res.status,code);
 }
 return res.json();
}

// ---------------------------------------------------------------- access point (cached)
const AP=shared('accessPoint',()=>({hit:undefined as {key:string;url:string;at:number}|undefined,pending:undefined as Promise<string>|undefined}));
export function accessPoint(c:ExnessConfig):Promise<string>{
 const key=c.gateway+'|'+c.accountId;
 if(AP.hit&&AP.hit.key===key&&Date.now()-AP.hit.at<30*60_000)return Promise.resolve(AP.hit.url);
 return AP.pending??=request(c,c.gateway,'/v1/trading/access-point?account_id='+encodeURIComponent(c.accountId),'discovery').then(j=>{
  const p=(j as {access_point?:unknown})?.access_point;
  if(typeof p!=='string')throw new ExnessError('discovery',null,undefined,'Unexpected discovery response');
  const url=assertExnessHost(p).origin;AP.hit={key,url,at:Date.now()};return url;
 }).finally(()=>{AP.pending=undefined;});
}
export const resetAccessPoint=()=>{AP.hit=undefined;};
/** GET on the account's access point. Rediscovers once if the cached access point stopped answering. */
export async function exnessGet(c:ExnessConfig,pathWithQuery:string,stage:string):Promise<unknown>{
 try{return await request(c,await accessPoint(c),pathWithQuery,stage);}
 catch(e){
  if(e instanceof ExnessError&&(e.status===null||(e.status!==null&&e.status>=500))){resetAccessPoint();return request(c,await accessPoint(c),pathWithQuery,stage);}
  throw e;
 }
}
