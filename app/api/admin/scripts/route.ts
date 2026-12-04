import {ORDER_ID,PRICE_USD,decide,listOrders,loadSettings,saveSettings,type Decision} from '../../../../lib/scripts/orders';
import {store} from '../../../../lib/storage';
import {fail,jsonBody,noStore,requireAdmin} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** Admin: every script order (contact details included, so this stays behind the admin token) and the payment instructions. */
export async function GET(req:Request){
 const d=requireAdmin(req);if(d)return d;
 return Response.json({orders:await listOrders(),settings:await loadSettings(),priceUsd:PRICE_USD,storage:{mode:store().mode}},{headers:noStore});
}
/** Admin: approve (requires paymentReceived:true), reject, revoke, or issue a new access code. */
export async function POST(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const b=await jsonBody(req,10_000) as Partial<Decision>&{id?:string};
  if(typeof b.id!=='string'||!ORDER_ID.test(b.id))throw Error('Invalid order id');
  if(!['approve','reject','revoke','reset-code'].includes(String(b.action)))throw Error('Unknown action');
  return Response.json(await decide(b.id,{action:b.action!,paymentReceived:b.paymentReceived,paymentRef:b.paymentRef,adminNote:b.adminNote,grant:Array.isArray(b.grant)?b.grant.map(String):undefined}),{headers:noStore});
 }catch(e){return fail(e);}
}
/** Admin: the payment instructions customers see after they send a request. */
export async function PUT(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{return Response.json(await saveSettings(await jsonBody(req,5_000)),{headers:noStore});}catch(e){return fail(e);}
}
