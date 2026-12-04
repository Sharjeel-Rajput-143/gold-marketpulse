import {livePrices} from '../../../lib/prices';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const limited=publicLimit(req);if(limited)return limited;
 return Response.json(await livePrices(),{headers:{'Cache-Control':'public, s-maxage=3, stale-while-revalidate=3'}});
}
