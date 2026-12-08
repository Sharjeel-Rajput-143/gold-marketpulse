import {engine,inWindow,missingFor,readLog,readOwned,readSim,type Mode} from '../../../../lib/nq-exec';
import {liveDeps,liveSignal} from '../../../../lib/nq-live';
import {reasonOf} from '../../../../lib/exness/market';
import {liveEnabled} from '../../../../lib/exness/trading';
import {noStore,requireAdmin} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/** ADMIN ONLY. Engine state for the NQ desk: mode, settings (numbers only), USTEC positions, signal and the decision log. Read-only. */
let cached:{at:number;remote:Record<string,unknown>}|undefined;
async function remoteState(deps:NonNullable<ReturnType<typeof liveDeps>>):Promise<Record<string,unknown>>{
 const s=deps.settings,out:Record<string,unknown>={
  settings:{gap:s.gap,stopPoints:s.stopPoints,lots:s.lots,maxLots:s.maxLots,maxSlots:s.maxSlots,maxDailyLoss:s.maxDailyLoss,maxTradesPerDay:s.maxTradesPerDay},
  missing:{dry:missingFor('dry',s),live:missingFor('live',s)},
 };
 try{
  const [snap,owned,sig]=await Promise.all([deps.broker.snapshot(),readOwned(),liveSignal(s.gap)]);
  out.account={balance:snap.balance,equity:snap.equity,usedMargin:snap.usedMargin,otherInstrumentPositions:snap.otherCount};
  out.positions=snap.ustec.map(p=>({...p,managed:owned.includes(p.id)}));
  out.pendingOrders=snap.orderCount;
  out.signal=sig;
  out.simulated=await readSim();
 }catch(err){out.error=reasonOf(err);}
 return out;
}
export async function GET(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 const e=engine(),deps=liveDeps(),now=Date.now();
 // Engine fields are always live (so a disarm shows immediately); only the Exness account/signal reads are cached for 4 s.
 const body:Record<string,unknown>={
  mode:e.mode,armedAt:e.armedAt,killed:e.killed,halt:e.halt,inWindow:inWindow(now),liveEnabled:liveEnabled(),
  configured:!!deps,last:e.last,autopilot:e.autopilot,
 };
 if(deps){
  if(!cached||now-cached.at>=4000)cached={at:now,remote:await remoteState(deps)};
  Object.assign(body,cached.remote);
  if(body.simulated!==undefined)body.simulated=await readSim();
 }
 body.log=(await readLog()).slice(0,40);
 return Response.json(body,{headers:noStore});
}
export type {Mode};
