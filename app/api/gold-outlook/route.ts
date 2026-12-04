import {requireMember} from '../../../lib/membership';
import {goldOutlook} from '../../../lib/gold-outlook-provider';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 try{return Response.json(await goldOutlook(),{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({error:'Gold outlook temporarily unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
