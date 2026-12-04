import {compareM1M3} from '../../../../../lib/strategies/orchestrator';
import {noStore,requireAdmin} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const asset=new URL(req.url).searchParams.get('asset')==='GOLD'?'GOLD':'BTC';
 try{return Response.json({asset,pairs:await compareM1M3(asset)},{headers:noStore});}catch{return Response.json({error:'Comparison unavailable'},{status:503,headers:noStore});}
}
