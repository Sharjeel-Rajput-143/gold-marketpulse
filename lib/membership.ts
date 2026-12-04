import {createHash,randomBytes} from 'node:crypto';
import {activeUntil,uuid} from './membership-core';
export const COOKIE='smp_session';
export const SESSION_AGE=7*86400;
export function membershipRequired(){return process.env.MEMBERSHIP_MODE==='required';}
export function memberConfigured(){return !!(process.env.SUPABASE_URL&&process.env.SUPABASE_ANON_KEY&&process.env.SUPABASE_SERVICE_ROLE_KEY);}
function config(){
 if(!memberConfigured())throw Error('Membership service not configured');
 const base=new URL(process.env.SUPABASE_URL!);
 if(base.protocol!=='https:'||!base.hostname.endsWith('.supabase.co')||base.username||base.password||base.pathname!=='/')throw Error('Invalid Supabase URL');
 return {base:base.origin,anon:process.env.SUPABASE_ANON_KEY!,service:process.env.SUPABASE_SERVICE_ROLE_KEY!};
}
export async function db<T>(path:string,body?:unknown,method='POST'):Promise<T>{
 const c=config(),r=await fetch(c.base+'/rest/v1/'+path,{method:body===undefined?'GET':method,headers:{apikey:c.service,Authorization:'Bearer '+c.service,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Membership storage unavailable');
 return r.status===204?null as T:await r.json() as T;
}
export async function auth(path:'signup'|'token?grant_type=password',email:string,password:string){
 const c=config(),r=await fetch(c.base+'/auth/v1/'+path,{method:'POST',headers:{apikey:c.anon,'Content-Type':'application/json'},body:JSON.stringify({email,password}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Account request failed. Check credentials and email verification.');
 return await r.json() as {user?:{id?:string;email?:string;email_confirmed_at?:string};access_token?:string};
}
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export function readToken(req:Request){
 const v=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 return v&&/^[a-f0-9]{64}$/.test(v)?v:null;
}
export type Member={user_id:string;email:string;expires_at:string|null};
export async function currentMember(req:Request):Promise<Member|null>{
 const token=readToken(req);if(!token)return null;
 const rows=await db<Member[]>('rpc/smp_current_member',{p_hash:hash(token)});
 const m=rows[0];return m&&uuid(m.user_id)?m:null;
}
export async function newSession(id:string,email:string){
 if(!uuid(id))throw Error('Invalid account');
 const token=randomBytes(32).toString('hex');
 await db('rpc/smp_new_session',{p_user:id,p_email:email,p_hash:hash(token)});
 return token;
}
export async function endSession(req:Request){
 const token=readToken(req);if(token)await db('rpc/smp_end_session',{p_hash:hash(token)});
}
export function sameOrigin(req:Request){
 const origin=req.headers.get('origin');
 if(!origin)return false;
 try{return new URL(origin).origin===new URL(req.url).origin;}catch{return false;}
}
export async function requireMember(req:Request):Promise<Response|null>{
 if(!membershipRequired())return null;
 const headers={'Cache-Control':'private, no-store'};
 try{const member=await currentMember(req);
 if(!member)return Response.json({error:'Sign in required'},{status:401,headers});
 if(!activeUntil(member.expires_at))return Response.json({error:'Membership required'},{status:402,headers});
 return null;}catch{return Response.json({error:'Membership verification temporarily unavailable'},{status:503,headers});}
}
