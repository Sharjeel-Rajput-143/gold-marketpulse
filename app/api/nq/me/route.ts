import {reasonOf} from '../../../../lib/exness/market';
import {clearCookie,renewedCookie,sessionConfig} from '../../../../lib/nq-session';
import {visitorClose,visitorState} from '../../../../lib/nq-visitor';
import {clientKey,fail,jsonBody,noStore,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/** The visitor's own desk (their Exness session cookie, never the server's account): GET = state, POST {action:'close', id?} = close USTEC positions. */
const limited=(req:Request)=>rateLimit('nq-me:'+clientKey(req),90,60_000)?null:Response.json({error:'Too many requests'},{status:429,headers:{...noStore,'Retry-After':'60'}});
const notConnected=(req:Request)=>Response.json({connected:false,error:'Not connected'},{status:401,headers:{...noStore,'Set-Cookie':clearCookie(req)}});

export async function GET(req:Request){
 const l=limited(req);if(l)return l;
 const cfg=sessionConfig(req);if(!cfg)return notConnected(req);
 try{const body=await visitorState(cfg),renew=renewedCookie(req);return Response.json(body,{headers:renew?{...noStore,'Set-Cookie':renew}:noStore});}
 catch(e){return Response.json({connected:true,error:'Could not read your Exness account',reason:reasonOf(e)},{status:502,headers:noStore});}
}
export async function POST(req:Request){
 const l=limited(req);if(l)return l;
 const cfg=sessionConfig(req);if(!cfg)return notConnected(req);
 let b:{action?:unknown;id?:unknown};try{b=await jsonBody(req,1000) as typeof b;}catch(e){return fail(e);}
 if(b?.action!=='close')return fail(Error('Unknown action'));
 if(b.id!==undefined&&(typeof b.id!=='string'||!/^\d{1,20}$/.test(b.id)))return fail(Error('Invalid position id'));
 try{return Response.json({ok:true,...await visitorClose(cfg,b.id as string|undefined)},{headers:noStore});}
 catch(e){return Response.json({error:'Close failed',reason:reasonOf(e)},{status:502,headers:noStore});}
}
