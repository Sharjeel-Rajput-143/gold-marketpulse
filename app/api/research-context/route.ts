import {requireMember} from '../../../lib/membership';
import {publicLimit} from '../../../lib/security/guard';
import {researchContext} from '../../../lib/intermarket-provider';
export const runtime='nodejs';
export async function GET(req:Request){
 const limit=publicLimit(req);if(limit)return limit;
 const denied=await requireMember(req);if(denied)return denied;
 try{return Response.json(await researchContext(),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Research context unavailable'},{status:503,headers:{'Cache-Control':'private, no-store'}});}
}
