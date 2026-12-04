import type {ProviderHealth} from './types';

export const emptyHealth=(id:string):ProviderHealth=>({id,status:'pending',okCount:0,failCount:0,consecutiveFails:0,lastAttempt:null,lastSuccess:null,lastError:null,lastHttp:null,lastMs:0,lastCount:0,nextSync:null,rateLimit:null});
const iso=(ms:number)=>new Date(ms).toISOString();
const HOUR=3600_000;

/** Exponential backoff capped at 1h. Blocked endpoints (401/403) are retried only every 6h and never hammered. */
export function backoffMs(consecutiveFails:number,http:number|null,intervalSec:number):number{
 if(http===401||http===403)return 6*HOUR;
 if(http===429)return Math.min(HOUR,Math.max(300_000,intervalSec*1000*2**Math.max(0,consecutiveFails-1)));
 return Math.min(HOUR,intervalSec*1000*2**Math.max(0,consecutiveFails-1));
}
export function onSuccess(h:ProviderHealth,o:{ms:number;count:number;now:number;intervalSec:number;rateLimit?:string|null}):ProviderHealth{
 return {...h,status:'healthy',okCount:h.okCount+1,consecutiveFails:0,lastAttempt:iso(o.now),lastSuccess:iso(o.now),lastError:null,lastHttp:200,lastMs:o.ms,lastCount:o.count,nextSync:iso(o.now+o.intervalSec*1000),rateLimit:o.rateLimit??h.rateLimit??null};
}
export function onFailure(h:ProviderHealth,o:{error:string;http:number|null;ms:number;now:number;intervalSec:number}):ProviderHealth{
 const fails=h.consecutiveFails+1;
 const status=o.http===401||o.http===403?'blocked':fails>=3?'offline':'degraded';
 return {...h,status,failCount:h.failCount+1,consecutiveFails:fails,lastAttempt:iso(o.now),lastError:o.error.slice(0,300),lastHttp:o.http,lastMs:o.ms,nextSync:iso(o.now+backoffMs(fails,o.http,o.intervalSec))};
}
export const isDue=(h:ProviderHealth|undefined,now:number)=>!h?.nextSync||Date.parse(h.nextSync)<=now;
/** Data is stale when the latest attempt failed, or nothing succeeded within 3 polling intervals. */
export function isStale(h:ProviderHealth|undefined,intervalSec:number,now:number):boolean{
 if(!h?.lastSuccess)return true;
 return h.consecutiveFails>0||now-Date.parse(h.lastSuccess)>3*intervalSec*1000;
}
