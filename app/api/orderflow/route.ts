import {requireMember} from '../../../lib/membership';
import {orderFlow} from '../../../lib/orderflow';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
/** Public: order-book depth, taker flow and large prints for BTC or the gold token, from public Binance data (cached 5 s). */
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 const asset=new URL(req.url).searchParams.get('asset')==='GOLD'?'GOLD':'BTC';
 try{return Response.json(await orderFlow(asset),{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({error:'Order-flow data is unavailable right now.'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
