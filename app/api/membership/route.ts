import {randomBytes} from 'node:crypto';
import {currentMember,db,sameOrigin,membershipRequired} from '../../../lib/membership';
import {eligible,createCheckout,verifyCheckout,checkoutEnabled} from '../../../lib/binance-membership';
import {checkoutUrl,orderId} from '../../../lib/membership-core';
import {clientKey,jsonBody,rateLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
const out=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
type Order={id:string;status:string;prepay:string|null;checkout_url:string|null;created_at:string};
export async function POST(req:Request){
 if(!sameOrigin(req))return out({error:'Invalid origin'},403);
 if(!rateLimit('billing:'+clientKey(req),10,60000))return out({error:'Try again later'},429);
 if(!membershipRequired())return out({error:'Payments are not enabled in preview mode'},503);
 try{
  const m=await currentMember(req);if(!m)return out({error:'Sign in required'},401);
  const x=await jsonBody(req,2048) as {action?:string;id?:string};
  if(x.action==='create'){
   if(!eligible(req))return out({error:'Checkout is not available in your region or has not been enabled'},403);
   const id=randomBytes(16).toString('hex');
   const [o]=await db<Order[]>('rpc/smp_begin_order',{p_user:m.user_id,p_id:id});
   if(!o)return out({error:'Order unavailable'},503);
   if(o.id!==id){const link=checkoutUrl(o.checkout_url);return link?out({id:o.id,url:link}):out({error:'An order is pending. Check payment status before starting another.'},409);}
   const c=await createCheckout(id);
   await db('smp_orders?id=eq.'+id+'&user_id=eq.'+m.user_id,{prepay:c.prepay,checkout_url:c.link},'PATCH');
   return out({id,url:c.link});
  }
  if(x.action==='verify'&&orderId(x.id)){
   const [o]=await db<Order[]>('smp_orders?select=id,status,prepay,checkout_url,created_at&id=eq.'+x.id+'&user_id=eq.'+m.user_id);
   if(!o)return out({error:'Order not found'},404);
   if(o.status==='paid')return out({paid:true,expiresAt:m.expires_at});
   if(!checkoutEnabled())return out({error:'Payment verification disabled'},503);
   const payment=await verifyCheckout(o.id,o.prepay);
   if(!payment)return out({paid:false,message:'Payment not confirmed by Binance yet.'});
   const expiry=await db<string>('rpc/smp_settle_order',{p_user:m.user_id,p_id:o.id,p_transaction:payment.transaction,p_prepay:payment.prepay});
   return out({paid:true,expiresAt:expiry});
  }
  return out({error:'Invalid payment request'},400);
 }catch{return out({error:'Payment service unavailable. Check existing orders before paying again.'},503);}
}
