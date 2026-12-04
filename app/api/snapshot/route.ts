import {requireMember} from '../../../lib/membership';
import {getSnapshot} from '../../../lib/sync';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 return Response.json(await getSnapshot(),{headers:{'Cache-Control':'private, no-store'}});
}
