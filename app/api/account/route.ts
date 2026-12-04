import {NextResponse} from 'next/server';
import {auth,currentMember,newSession,endSession,sameOrigin,memberConfigured,membershipRequired,COOKIE,SESSION_AGE,db} from '../../../lib/membership';
import {activeUntil} from '../../../lib/membership-core';
import {eligible} from '../../../lib/binance-membership';
import {clientKey,jsonBody,rateLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store'};
const out=(data:object,status=200)=>NextResponse.json(data,{status,headers});
const options={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax' as const,path:'/'};
export async function GET(req:Request){
 if(!rateLimit('account-read:'+clientKey(req),60,60000))return out({error:'Try again later'},429);
 if(!memberConfigured())return out({configured:false,required:membershipRequired(),user:null,checkout:false});
 try{
  const m=await currentMember(req);
  const orders=m?await db<{id:string;status:string;created_at:string;checkout_url:string|null}[]>('smp_orders?select=id,status,created_at,checkout_url&user_id=eq.'+m.user_id+'&order=created_at.desc&limit=20'):[];
  return out({configured:true,required:membershipRequired(),user:m?{email:m.email,expiresAt:m.expires_at,active:activeUntil(m.expires_at)}:null,checkout:eligible(req),orders});
 }catch{return out({error:'Account service temporarily unavailable'},503);}
}
export async function POST(req:Request){
 if(!sameOrigin(req))return out({error:'Invalid origin'},403);
 if(!rateLimit('account-write:'+clientKey(req),10,60000))return out({error:'Too many attempts'},429);
 if(!memberConfigured())return out({error:'Accounts are not configured yet'},503);
 try{
  const x=await jsonBody(req,4096) as {action?:string;email?:string;password?:string};
  if(x.action==='logout'){await endSession(req);const res=out({ok:true});res.cookies.set(COOKIE,'',{...options,maxAge:0});return res;}
  if(x.action!=='signup'&&x.action!=='login')return out({error:'Invalid action'},400);
  const email=typeof x.email==='string'?x.email.trim().toLowerCase():'',password=x.password;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof password!=='string'||password.length<10||password.length>128)return out({error:'Enter a valid email and password (10–128 characters)'},400);
  if(x.action==='signup'){await auth('signup',email,password);return out({message:'Check your email to confirm your account, then sign in.'});}
  const result=await auth('token?grant_type=password',email,password);
  if(!result.access_token||!result.user?.id||!result.user.email_confirmed_at||!result.user.email)return out({error:'Confirm your email before signing in'},401);
  const token=await newSession(result.user.id,result.user.email);
  const res=out({ok:true});res.cookies.set(COOKIE,token,{...options,maxAge:SESSION_AGE});return res;
 }catch{return out({error:'Account request unsuccessful. Check your details or try again.'},400);}
}
