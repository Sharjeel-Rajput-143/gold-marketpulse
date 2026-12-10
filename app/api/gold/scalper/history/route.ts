import {history,scalperStore} from '../../../../../lib/gold/store';
import {noStore,publicLimit} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 try{return Response.json(history(scalperStore(),Number(new URL(req.url).searchParams.get('limit')??50)),{headers:noStore});}
 catch(e){return Response.json({error:e instanceof Error?e.message:'Storage unavailable'},{status:503,headers:noStore});}
}
