import {createHmac} from 'node:crypto';
import {rateLimit,tokenMatches} from '../security/guard';

/**
 * Access control for the paper-bot controls. The owner enters ADMIN_TOKEN once; the browser then holds a signed, expiring, httpOnly cookie
 * (never the token itself). Without a configured token the controls stay locked.
 */
export const COOKIE='bs_gold_ctl';
export const TTL_MS=12*3600000;
const secret=()=>{const t=process.env.ADMIN_TOKEN;return t&&t.length>=20?t:null;};
export const configured=()=>!!secret();
const sign=(exp:number,key:string)=>createHmac('sha256',key).update('gold-scalper-control:'+exp).digest('base64url');

export function issueCookie(secure:boolean,now=Date.now()):string{
 const key=secret();if(!key)throw Error('ADMIN_TOKEN is not configured');
 const exp=now+TTL_MS;
 return `${COOKIE}=${exp}.${sign(exp,key)}; Path=/api/gold; HttpOnly; SameSite=Strict; Max-Age=${TTL_MS/1000}${secure?'; Secure':''}`;
}
export const clearCookie=()=>`${COOKIE}=; Path=/api/gold; HttpOnly; SameSite=Strict; Max-Age=0`;

export function authorized(req:Request,now=Date.now()):boolean{
 const key=secret();if(!key)return false;
 const bearer=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
 if(bearer)return tokenMatches(bearer,key);
 const raw=(req.headers.get('cookie')??'').split(/;\s*/).find(c=>c.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 const [expText,mac]=raw?.split('.')??[];
 const exp=Number(expText);
 return !!mac&&Number.isFinite(exp)&&exp>now&&exp<=now+TTL_MS&&tokenMatches(mac,sign(exp,key));
}
/** Checks a typed token. Attempts are limited across all clients, because client addresses can be faked. */
export function checkToken(token:unknown,now=Date.now()):'ok'|'wrong'|'limited'|'unconfigured'{
 const key=secret();if(!key)return 'unconfigured';
 if(!rateLimit('gold-unlock',20,900_000,now))return 'limited';
 return typeof token==='string'&&token.length<=500&&tokenMatches(token,key)?'ok':'wrong';
}
/** Rejects requests another website could make from the owner's browser. */
export function sameOriginJson(req:Request):Response|null{
 const origin=req.headers.get('origin');
 let host:string|null=null;try{host=origin?new URL(origin).host:null;}catch{host='';}
 if(origin&&host!==req.headers.get('host'))return Response.json({error:'Cross-site request refused'},{status:403});
 if(!req.headers.get('content-type')?.startsWith('application/json'))return Response.json({error:'JSON required'},{status:415});
 return null;
}
