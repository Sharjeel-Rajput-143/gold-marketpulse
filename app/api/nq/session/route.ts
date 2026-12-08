import {ExnessError,exnessGet} from '../../../../lib/exness/client';
import {reasonOf} from '../../../../lib/exness/market';
import {clearCookie,maskAccount,parseCredentials,seal,sessionConfig,sessionCookie} from '../../../../lib/nq-session';
import {clientKey,fail,jsonBody,noStore,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/**
 * Visitor "Connect your Exness account". POST verifies the visitor's own read access with a snapshot request, then seals the credentials into
 * an httpOnly session cookie. Nothing is stored server-side and nothing secret is ever returned or logged. DELETE ends the session.
 */
export async function POST(req:Request){
 const ip=clientKey(req);
 if(!rateLimit('nq-connect:'+ip,10,900_000))return Response.json({error:'Too many connection attempts. Try again later.'},{status:429,headers:{...noStore,'Retry-After':'900'}});
 let body:unknown;try{body=await jsonBody(req,8000);}catch(e){return fail(e);}
 const c=parseCredentials(body);
 if('error' in c)return fail(Error(c.error));
 const gateway=process.env.EXNESS_GATEWAY_URL?.trim();
 if(!gateway)return Response.json({error:'The server is not set up to reach Exness'},{status:503,headers:noStore});
 try{
  await exnessGet({...c,gateway},`/v1/trading/accounts/${c.accountId}/snapshot`,'snapshot');
 }catch(e){
  // Never echo the credentials; reasonOf only returns a sanitised category.
  const reason=reasonOf(e);
  // A network failure means Exness was never reached, so the credentials were not checked: say so instead of blaming them.
  if(e instanceof ExnessError&&e.code==='NETWORK')return Response.json({error:'The server could not reach Exness (network problem), so your credentials were not checked. Try again in a moment.',reason},{status:503,headers:noStore});
  return Response.json({error:'Exness did not accept these credentials',reason},{status:401,headers:noStore});
 }
 return Response.json({connected:true,account:maskAccount(c.accountId)},{headers:{...noStore,'Set-Cookie':sessionCookie(req,seal(c))}});
}
export async function GET(req:Request){
 const cfg=sessionConfig(req);
 return Response.json({connected:!!cfg,account:cfg?maskAccount(cfg.accountId):null},{headers:noStore});
}
export async function DELETE(req:Request){
 return Response.json({connected:false},{headers:{...noStore,'Set-Cookie':clearCookie(req)}});
}
