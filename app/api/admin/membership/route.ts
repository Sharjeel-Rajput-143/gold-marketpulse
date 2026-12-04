import {requireAdmin} from '../../../../lib/security/guard';
import {db,memberConfigured} from '../../../../lib/membership';
import {checkoutEnabled} from '../../../../lib/binance-membership';
export const runtime='nodejs';
export async function GET(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 const headers={'Cache-Control':'private, no-store'};
 if(!memberConfigured())return Response.json({configured:false,checkout:false},{headers});
 try{return Response.json({configured:true,checkout:checkoutEnabled(),stats:await db('rpc/smp_stats',{})},{headers});}
 catch{return Response.json({error:'Membership storage unavailable'},{status:503,headers});}
}
