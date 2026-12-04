import {requireMember} from '../../../../lib/membership';
import {findOrder,publicView} from '../../../../lib/scripts/orders';
import {clientKey,fail,jsonBody,noStore,publicLimit,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** Public: a customer checks their order with the order ID and access code (POST, so the code never appears in a URL or a log). */
export async function POST(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 try{
  const b=await jsonBody(req,2_000) as {id?:unknown;code?:unknown},o=await findOrder(b?.id,b?.code);
  if(!o){
   if(!rateLimit('scriptfail:'+clientKey(req),10,900_000))return Response.json({error:'Too many failed attempts. Try again in 15 minutes.'},{status:429,headers:{'Retry-After':'900'}});
   return Response.json({error:'Order not found or access code incorrect.'},{status:404,headers:noStore});
  }
  return Response.json(publicView(o),{headers:noStore});
 }catch(e){return fail(e);}
}
