import {getSnapshot} from '../../../lib/sync';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const limited=publicLimit(req);if(limited)return limited;
 return Response.json(await getSnapshot(),{headers:{'Cache-Control':'public, s-maxage=15, stale-while-revalidate=15'}});
}
