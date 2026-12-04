import {requireMember} from '../../../../lib/membership';
import {runBacktests} from '../../../../lib/strategies/orchestrator';
import {ALL_TF,type TF} from '../../../../lib/strategies/types';
import {publicLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 const u=new URL(req.url),asset=u.searchParams.get('asset')==='GOLD'?'GOLD':'BTC',tf=u.searchParams.get('tf') as TF,id=u.searchParams.get('id')??undefined;
 if(!ALL_TF.includes(tf))return Response.json({error:`tf must be one of ${ALL_TF.join(', ')}`},{status:400});
 if(id&&!/^[a-z0-9-]{1,60}$/.test(id))return Response.json({error:'Invalid id'},{status:400});
 try{return Response.json(await runBacktests(asset,tf,id),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Backtest unavailable'},{status:503});}
}
