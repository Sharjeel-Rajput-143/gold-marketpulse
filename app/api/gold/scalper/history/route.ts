import {authorized} from '../../../../../lib/gold/auth';
import {decisions,history,scalperStore} from '../../../../../lib/gold/store';
import {noStore,publicLimit} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 if(!authorized(req))return Response.json({error:'Unlock to view the trading history'},{status:401,headers:noStore});
 try{const store=scalperStore();return Response.json({...history(store,Number(new URL(req.url).searchParams.get('limit')??50)),decisions:decisions(store)},{headers:noStore});}
 catch(e){return Response.json({error:e instanceof Error?e.message:'Storage unavailable'},{status:503,headers:noStore});}
}
