import {runWeekly} from '../../../../lib/strategies/orchestrator';
import {publicLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const limited=publicLimit(req);if(limited)return limited;
 try{return Response.json(await runWeekly(),{headers:{'Cache-Control':'public, s-maxage=60, stale-while-revalidate=60'}});}
 catch{return Response.json({error:'Weekly outlook unavailable'},{status:503});}
}
