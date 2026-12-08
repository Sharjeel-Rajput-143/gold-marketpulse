import {runStrategies} from '../../../lib/strategies/orchestrator';
import {ALL_TF,type TF} from '../../../lib/strategies/types';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const limited=publicLimit(req);if(limited)return limited;
 const u=new URL(req.url),asset=u.searchParams.get('asset')==='GOLD'?'GOLD':'BTC',tf=u.searchParams.get('tf') as TF;
 if(!ALL_TF.includes(tf))return Response.json({error:`tf must be one of ${ALL_TF.join(', ')}`},{status:400});
 try{return Response.json(await runStrategies(asset,tf),{headers:{'Cache-Control':'public, s-maxage=10, stale-while-revalidate=10'}});}
 catch(e){console.error('[api/strategies]',e instanceof Error?e.message:'unknown error');return Response.json({error:'Strategy engine unavailable'},{status:503});}
}
