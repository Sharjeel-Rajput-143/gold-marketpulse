import {requireMember} from '../../../../lib/membership';
import {runWeekly} from '../../../../lib/strategies/orchestrator';
import {publicLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 try{return Response.json(await runWeekly(),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Weekly outlook unavailable'},{status:503});}
}
