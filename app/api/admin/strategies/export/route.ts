import {loadPaper} from '../../../../../lib/strategies/orchestrator';
import {noStore,requireAdmin} from '../../../../../lib/security/guard';
export const runtime='nodejs';
/** Recorded paper-trading signals (the strategy signal history), optionally filtered by strategy id. */
export async function GET(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const id=new URL(req.url).searchParams.get('id'),all=await loadPaper();
 return Response.json({exportedAt:new Date().toISOString(),count:all.length,note:'Simulated paper signals. Not orders and not trading results.',signals:id?all.filter(s=>s.strategyId===id):all},{headers:noStore});
}
