import {adoptPositions,arm,closeNow,disarm,engine,kill,openNow,resetKill,runExclusive} from '../../../../lib/nq-exec';
import {liveDeps} from '../../../../lib/nq-live';
import {fail,jsonBody,noStore,requireAdmin} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/**
 * ADMIN ONLY. Controls the NQ engine:
 *  arm {mode:'dry'|'live', confirm:'LIVE' for live} | disarm | kill | reset | run (one cycle now) | close (close USTEC positions now) | adopt
 *  | open {side:'BUY'|'SELL', confirm:'OPEN'} (manual: opens the whole ladder, e.g. 7 x 0.1 lots, once; works while disarmed).
 * Live arming additionally needs NQ_LIVE_ENABLED=true, NQ_MIN_EMA_GAP, NQ_STOP_POINTS and NQ_MAX_DAILY_LOSS on the server.
 */
export async function POST(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 let b:{action?:unknown;mode?:unknown;confirm?:unknown;side?:unknown};
 try{b=await jsonBody(req,2000) as typeof b;}catch(e){return fail(e);}
 const deps=liveDeps();
 if(!deps)return Response.json({error:'Exness server configuration is missing'},{status:503,headers:noStore});
 const a=b?.action;
 try{
  if(a==='disarm'){disarm();return Response.json({ok:true,mode:engine().mode},{headers:noStore});}
  if(a==='kill'){kill();return Response.json({ok:true,mode:engine().mode,killed:true},{headers:noStore});}
  if(a==='reset'){resetKill();return Response.json({ok:true,killed:false},{headers:noStore});}
  if(a==='arm'){
   if(b.mode!=='dry'&&b.mode!=='live')return fail(Error('mode must be dry or live'));
   if(b.mode==='live'&&b.confirm!=='LIVE')return fail(Error('Live arming needs confirm:"LIVE"'));
   const r=arm(b.mode,deps);
   if(!r.ok)return Response.json({error:'Cannot arm',missing:r.missing},{status:409,headers:noStore});
   const first=await runExclusive(deps);
   return Response.json({ok:true,mode:b.mode,first},{headers:noStore});
  }
  if(a==='run'){return Response.json({ok:true,decision:await runExclusive(deps)},{headers:noStore});}
  if(a==='open'){
   if(b.side!=='BUY'&&b.side!=='SELL')return fail(Error('side must be BUY or SELL'));
   if(b.confirm!=='OPEN')return fail(Error('Opening needs confirm:"OPEN"'));
   return Response.json({ok:true,decision:await openNow(deps,b.side)},{headers:noStore});
  }
  if(a==='close'){return Response.json({ok:true,decision:await closeNow(deps)},{headers:noStore});}
  if(a==='adopt'){return Response.json({ok:true,adopted:await adoptPositions(deps)},{headers:noStore});}
  return fail(Error('Unknown action'));
 }catch{return Response.json({error:'Action failed'},{status:500,headers:noStore});}
}
