import {technicals} from '../../../lib/market';
export const runtime='nodejs';
export async function GET(){
 const t=await technicals();
 // Do not leak provider error details publicly (same policy as /api/snapshot).
 const items=t.items.map(i=>'error' in i?{asset:i.asset,tf:i.tf,error:'Provider unavailable'}:i);
 return Response.json({...t,items},{headers:{'Cache-Control':'public, s-maxage=30, stale-while-revalidate=30'}});
}
