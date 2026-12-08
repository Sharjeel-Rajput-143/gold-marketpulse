import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import type {ExnessConfig} from './exness/client';
import {loadPrivateKey} from './exness/signing';

/**
 * Visitor Exness session ("browser session only"). The visitor's API key, private key and account id are sealed with AES-256-GCM into an
 * httpOnly, SameSite=Strict cookie that the browser keeps for this session only. Nothing is written to disk, a database or a log: the server
 * holds the credentials only for the duration of one request, after unsealing the visitor's own cookie. The sealing key is NQ_SESSION_SECRET
 * (>= 32 chars) or, when unset, a random key made at server start (sessions then end on every restart).
 * The gateway host is always the server's EXNESS_GATEWAY_URL (never visitor-supplied) and the Exness host allowlist still applies.
 */
export const SESSION_COOKIE='bs_nq_session';
const MAX_AGE_MS=8*3600_000;
type Creds={k:string;s:string;a:string;exp:number};

const G=globalThis as unknown as {__nqSessionKey?:Buffer};
function sealKey(env:Record<string,string|undefined>=process.env):Buffer{
 const s=env.NQ_SESSION_SECRET;
 if(s&&s.length>=32)return createHash('sha256').update('bs-nq-session|'+s).digest();
 return G.__nqSessionKey??=randomBytes(32);
}
export function seal(c:{apiKey:string;secret:string;accountId:string},now=Date.now(),env?:Record<string,string|undefined>):string{
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',sealKey(env),iv);
 const body:Creds={k:c.apiKey,s:c.secret,a:c.accountId,exp:now+MAX_AGE_MS};
 const enc=Buffer.concat([cipher.update(JSON.stringify(body),'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),enc]).toString('base64url');
}
export function unseal(token:string,now=Date.now(),env?:Record<string,string|undefined>):{apiKey:string;secret:string;accountId:string}|null{
 try{
  const raw=Buffer.from(token,'base64url');if(raw.length<29)return null;
  const d=createDecipheriv('aes-256-gcm',sealKey(env),raw.subarray(0,12));d.setAuthTag(raw.subarray(12,28));
  const j=JSON.parse(Buffer.concat([d.update(raw.subarray(28)),d.final()]).toString('utf8')) as Creds;
  if(typeof j.k!=='string'||typeof j.s!=='string'||typeof j.a!=='string'||typeof j.exp!=='number'||j.exp<now)return null;
  return {apiKey:j.k,secret:j.s,accountId:j.a};
 }catch{return null;}
}
const cookieAttrs=(req:Request)=>`; Path=/api/nq; HttpOnly; SameSite=Strict${new URL(req.url).protocol==='https:'||req.headers.get('x-forwarded-proto')==='https'?'; Secure':''}`;
/** Session cookie (no Max-Age: it ends when the browser session ends; the sealed payload also expires after 8 h). */
export const sessionCookie=(req:Request,token:string)=>`${SESSION_COOKIE}=${token}${cookieAttrs(req)}`;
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
 return gateway?{...c,gateway}:null;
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
