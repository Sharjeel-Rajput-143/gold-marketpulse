import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import type {ExnessConfig} from './exness/client';
import {loadPrivateKey} from './exness/signing';

/**
 * Visitor Exness session. The visitor's API key, private key and account id are sealed with AES-256-GCM into an httpOnly, SameSite=Strict
 * cookie. The login lasts 2 hours and renews while the visitor stays active (each desk read re-issues the cookie), up to 12 hours in total, so
 * a page refresh or a short break does not log them out. Nothing is written to disk, a database or a log: the server holds the credentials
 * only for the duration of one request, after unsealing the visitor's own cookie. The sealing key is NQ_SESSION_SECRET (>= 32 chars); when that
 * is unset it is derived from ADMIN_TOKEN (stable across restarts and serverless instances); only with neither is it random per process.
 * The gateway host is always the server's EXNESS_GATEWAY_URL (never visitor-supplied) and the Exness host allowlist still applies.
 */
export const SESSION_COOKIE='bs_nq_session';
export const IDLE_MS=2*3600_000,TOTAL_MS=12*3600_000;
type Creds={k:string;s:string;a:string;exp:number;iat:number};

const G=globalThis as unknown as {__nqSessionKey?:Buffer};
function sealKey(env:Record<string,string|undefined>=process.env):Buffer{
 const s=env.NQ_SESSION_SECRET;
 if(s&&s.length>=32)return createHash('sha256').update('bs-nq-session|'+s).digest();
 const a=env.ADMIN_TOKEN;
 if(a&&a.length>=20)return createHash('sha256').update('bs-nq-session-admin|'+a).digest();
 return G.__nqSessionKey??=randomBytes(32);
}
export function seal(c:{apiKey:string;secret:string;accountId:string},now=Date.now(),env?:Record<string,string|undefined>,iat=now):string{
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',sealKey(env),iv);
 const body:Creds={k:c.apiKey,s:c.secret,a:c.accountId,exp:Math.min(now+IDLE_MS,iat+TOTAL_MS),iat};
 const enc=Buffer.concat([cipher.update(JSON.stringify(body),'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),enc]).toString('base64url');
}
export function unseal(token:string,now=Date.now(),env?:Record<string,string|undefined>):{apiKey:string;secret:string;accountId:string;iat:number}|null{
 try{
  const raw=Buffer.from(token,'base64url');if(raw.length<29)return null;
  const d=createDecipheriv('aes-256-gcm',sealKey(env),raw.subarray(0,12));d.setAuthTag(raw.subarray(12,28));
  const j=JSON.parse(Buffer.concat([d.update(raw.subarray(28)),d.final()]).toString('utf8')) as Creds;
  if(typeof j.k!=='string'||typeof j.s!=='string'||typeof j.a!=='string'||typeof j.exp!=='number'||typeof j.iat!=='number'||j.exp<now||now-j.iat>TOTAL_MS)return null;
  return {apiKey:j.k,secret:j.s,accountId:j.a,iat:j.iat};
 }catch{return null;}
}
const cookieAttrs=(req:Request)=>`; Path=/api/nq; HttpOnly; SameSite=Strict${new URL(req.url).protocol==='https:'||req.headers.get('x-forwarded-proto')==='https'?'; Secure':''}`;
/** Login cookie: lives 2 hours (the sealed payload enforces the same limit server-side). */
export const sessionCookie=(req:Request,token:string)=>`${SESSION_COOKIE}=${token}; Max-Age=${IDLE_MS/1000}${cookieAttrs(req)}`;
export const clearCookie=(req:Request)=>`${SESSION_COOKIE}=; Max-Age=0${cookieAttrs(req)}`;
export function readCookie(req:Request,name=SESSION_COOKIE):string|null{
 for(const part of (req.headers.get('cookie')??'').split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim()||null;}
 return null;
}
/** The visitor's own ExnessConfig from their cookie (gateway from the server environment), or null. */
export function sessionConfig(req:Request,env:Record<string,string|undefined>=process.env):ExnessConfig|null{
 const t=readCookie(req);if(!t)return null;
 const c=unseal(t,Date.now(),env);if(!c)return null;
 const gateway=env.EXNESS_GATEWAY_URL?.trim();
 return gateway?{apiKey:c.apiKey,secret:c.secret,accountId:c.accountId,gateway}:null;
}
/** A fresh cookie for an active session (renews the 2 h window, never past 12 h from the first login), or null when there is no valid session. */
export function renewedCookie(req:Request,env:Record<string,string|undefined>=process.env,now=Date.now()):string|null{
 const t=readCookie(req);if(!t)return null;
 const c=unseal(t,now,env);if(!c)return null;
 return sessionCookie(req,seal({apiKey:c.apiKey,secret:c.secret,accountId:c.accountId},now,env,c.iat));
}
/** Validates connect-form input. Returns a user-safe error, or the cleaned credentials. */
export function parseCredentials(b:unknown):{error:string}|{apiKey:string;secret:string;accountId:string}{
 const o=(b&&typeof b==='object'?b:{}) as Record<string,unknown>;
 const apiKey=typeof o.apiKey==='string'?o.apiKey.trim():'',secret=typeof o.secret==='string'?o.secret.trim():'',accountId=typeof o.accountId==='string'?o.accountId.trim():'';
 if(!/^\d{1,20}$/.test(accountId))return {error:'Account id must be digits only'};
 if(!/^[A-Za-z0-9._~-]{8,200}$/.test(apiKey))return {error:'API key looks invalid'};
 if(secret.length<32||secret.length>4000)return {error:'Private key looks invalid'};
 try{loadPrivateKey(secret);}catch{return {error:'Private key is not a valid Exness Ed25519 key'};}
 return {apiKey,secret,accountId};
}
export const maskAccount=(id:string)=>id.length<=4?'••••':'••••'+id.slice(-3);
