import {releaseIntelligence} from '../../../lib/release-feed';
import {publicLimit,noStore} from '../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const limited=publicLimit(req);if(limited)return limited;
 try{return Response.json(await releaseIntelligence(),{headers:noStore});}
 catch{return Response.json({error:'Release intelligence temporarily unavailable'},{status:503,headers:noStore});}
}
