import {scalperFeed} from '../../../../lib/gold/feed';
import {publicLimit,noStore} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 return Response.json(await scalperFeed(),{headers:noStore});
}
