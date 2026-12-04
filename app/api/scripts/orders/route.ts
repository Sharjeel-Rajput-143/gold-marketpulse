import {requireMember} from '../../../../lib/membership';
import {createOrder,loadSettings} from '../../../../lib/scripts/orders';
import {store} from '../../../../lib/storage';
import {clientKey,fail,jsonBody,noStore,publicLimit,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** Public: a customer asks for access to one or more scripts. Returns the order ID and the private access code ONCE. */
export async function POST(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 if(!rateLimit('scriptorder:'+clientKey(req),5,3_600_000))return Response.json({error:'Too many requests from this device. Please try again later.'},{status:429,headers:{'Retry-After':'3600'}});
 try{
  const {order,code}=await createOrder(await jsonBody(req,8_000));
  const s=await loadSettings();
  return Response.json({id:order.id,code,items:order.items,priceUsd:order.priceUsd,amountUsd:order.amountUsd,paymentInstructions:s.paymentInstructions,persistent:store().mode==='local-json'},{status:201,headers:noStore});
 }catch(e){return fail(e);}
}
