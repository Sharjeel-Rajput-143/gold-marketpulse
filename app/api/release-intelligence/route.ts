import {requireMember} from '../../../lib/membership';
import {releaseIntelligence} from '../../../lib/release-feed';
import {publicLimit,noStore} from '../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 try{return Response.json(await releaseIntelligence(),{headers:noStore});}
 catch{return Response.json({error:'Release intelligence temporarily unavailable'},{status:503,headers:noStore});}
}
