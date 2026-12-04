import {requireMember} from '../../../lib/membership';
import {technicals} from '../../../lib/market';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const t=await technicals();
 // Do not leak provider error details publicly (same policy as /api/snapshot).
 const items=t.items.map(i=>'error' in i?{asset:i.asset,tf:i.tf,error:'Provider unavailable'}:i);
 return Response.json({...t,items},{headers:{'Cache-Control':'private, no-store'}});
}
