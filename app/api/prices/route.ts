import {requireMember} from '../../../lib/membership';
import {livePrices} from '../../../lib/prices';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 return Response.json(await livePrices(),{headers:{'Cache-Control':'private, no-store'}});
}
