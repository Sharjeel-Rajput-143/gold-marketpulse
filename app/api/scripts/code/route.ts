import {requireMember} from '../../../../lib/membership';
import {SCRIPTS} from '../../../../lib/scripts/catalog';
import {findOrder,mayCopy} from '../../../../lib/scripts/orders';
import {clientKey,fail,jsonBody,noStore,publicLimit,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** The ONLY place script source leaves the server: approved + paid + granted for that script, otherwise nothing. */
export async function POST(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 try{
  const b=await jsonBody(req,2_000) as {id?:unknown;code?:unknown;scriptId?:unknown},o=await findOrder(b?.id,b?.code);
  if(!o){
   if(!rateLimit('scriptfail:'+clientKey(req),10,900_000))return Response.json({error:'Too many failed attempts. Try again in 15 minutes.'},{status:429,headers:{'Retry-After':'900'}});
   return Response.json({error:'Order not found or access code incorrect.'},{status:404,headers:noStore});
  }
  const sid=typeof b.scriptId==='string'?b.scriptId:'',s=SCRIPTS.find(x=>x.id===sid);
  if(!s||!mayCopy(o,sid))return Response.json({error:'This script is locked. It is released after the admin confirms your payment and approves the request.'},{status:403,headers:noStore});
  return Response.json({id:s.id,name:s.name,chart:s.chart,pine:s.pine,indie:s.indie},{headers:noStore});
 }catch(e){return fail(e);}
}
