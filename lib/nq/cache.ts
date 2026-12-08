/**
 * Process-wide cache, in-flight de-duplication, exponential back-off and a credit limiter for the external providers.
 * State lives on globalThis because Next.js can bundle each API route separately (see lib/exness/client.ts).
 */
const G=globalThis as unknown as {__nqCache?:{hits:Map<string,{at:number;value:unknown}>;pending:Map<string,Promise<unknown>>;fails:Map<string,{n:number;until:number;reason:string}>;buckets:Map<string,number[]>}};
const S=()=>G.__nqCache??={hits:new Map(),pending:new Map(),fails:new Map(),buckets:new Map()};
export const resetNqCache=()=>{G.__nqCache=undefined;};

export type Cached<T>={value:T;at:number;fromCache:boolean;stale:boolean};
/**
 * Returns the cached value while it is younger than ttlMs. Concurrent callers share one request. After a failure the provider is left
 * alone for an exponentially growing time (base * 2^(n-1), capped), during which the last good value is served flagged stale.
 */
export async function cached<T>(key:string,ttlMs:number,load:()=>Promise<T>,o:{backoffBaseMs?:number;backoffMaxMs?:number;now?:number}={}):Promise<Cached<T>>{
 const s=S(),now=o.now??Date.now(),hit=s.hits.get(key) as {at:number;value:T}|undefined,fail=s.fails.get(key);
 if(hit&&now-hit.at<ttlMs)return {value:hit.value,at:hit.at,fromCache:true,stale:false};
 if(fail&&now<fail.until){
  if(hit)return {value:hit.value,at:hit.at,fromCache:true,stale:true};
  throw new Error(`backing off (${fail.reason})`);
 }
 let p=s.pending.get(key) as Promise<T>|undefined;
 if(!p){
  p=load().then(v=>{s.hits.set(key,{at:Date.now(),value:v});s.fails.delete(key);if(s.hits.size>600)for(const k of [...s.hits.keys()].slice(0,100))s.hits.delete(k);return v;})
   .catch(e=>{
    const n=(s.fails.get(key)?.n??0)+1,base=o.backoffBaseMs??30_000,max=o.backoffMaxMs??600_000;
    s.fails.set(key,{n,until:Date.now()+Math.min(base*2**(n-1),max),reason:e instanceof Error?e.message.slice(0,80):'error'});
    throw e;
   })
   .finally(()=>{s.pending.delete(key);});
  s.pending.set(key,p);
 }
 try{const v=await p;return {value:v,at:s.hits.get(key)?.at??Date.now(),fromCache:false,stale:false};}
 catch(e){if(hit)return {value:hit.value,at:hit.at,fromCache:true,stale:true};throw e;}
}
export const backoffState=(key:string)=>S().fails.get(key)??null;

/** Sliding-window limiter: allows at most `max` takes per `windowMs`. Used to respect provider credits per minute / per day. */
export function takeCredit(bucket:string,max:number,windowMs:number,now=Date.now()):boolean{
 const b=S().buckets,arr=(b.get(bucket)??[]).filter((t:number)=>now-t<windowMs);
 if(arr.length>=max){b.set(bucket,arr);return false;}
 arr.push(now);b.set(bucket,arr);return true;
}
export const creditsUsed=(bucket:string,windowMs:number,now=Date.now())=>(S().buckets.get(bucket)??[]).filter((t:number)=>now-t<windowMs).length;
/** fetch with a hard timeout; the URL is never included in errors (it may carry an API key). */
export async function fetchJson(url:string,timeoutMs=9000,init:RequestInit={}):Promise<{status:number;body:unknown}>{
 let res:Response;
 try{res=await fetch(url,{...init,cache:'no-store',signal:AbortSignal.timeout(timeoutMs),headers:{'User-Agent':'MarketPulse/0.1',Accept:'application/json',...(init.headers??{})}});}
 catch{throw new Error('request failed (network or timeout)');}
 let body:unknown=null;try{body=await res.json();}catch{/* not JSON */}
 return {status:res.status,body};
}
