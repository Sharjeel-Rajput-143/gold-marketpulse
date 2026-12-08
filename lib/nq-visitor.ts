import type {ExnessConfig} from './exness/client';
import {closeUstecPosition,readSnapshot,type OpResult} from './exness/trading';
import {liveSignal} from './nq-live';
import {readSettings} from './nq-exec';
import {maskAccount} from './nq-session';

/**
 * Visitor desk: monitoring and manual close for the visitor's OWN Exness account, using the credentials from their own session cookie.
 * No engine, no autopilot and no order opening happen here (the server holds no key once the visitor leaves). Positions on instruments other
 * than USTEC are counted but never touched; closing goes through closeUstecPosition, which only accepts an open USTEC position id.
 */
export async function visitorState(cfg:ExnessConfig){
 const s=readSettings();
 const [snap,sig]=await Promise.all([readSnapshot(cfg),liveSignal(s.gap)]);
 return {
  connected:true,account:{id:maskAccount(cfg.accountId),balance:snap.balance,equity:snap.equity,usedMargin:snap.usedMargin,otherInstrumentPositions:snap.otherCount},
  positions:snap.ustec,pendingOrders:snap.orderCount,signal:sig,settings:{gap:s.gap,stopPoints:s.stopPoints,lots:s.lots,maxSlots:s.maxSlots},
 };
}
/** Closes one USTEC position (id) or every open USTEC position on the visitor's account. */
export async function visitorClose(cfg:ExnessConfig,id?:string,now=Date.now()):Promise<{closed:{id:string;status:OpResult['status'];errorCode?:string}[]}>{
 const snap=await readSnapshot(cfg);
 const ids=id?[id]:snap.ustec.map(p=>p.id);
 const closed:{id:string;status:OpResult['status'];errorCode?:string}[]=[];
 for(const p of ids){
  try{const r=await closeUstecPosition(cfg,p,`nqv-close-${p}-${Math.floor(now/60000)}`,{ownSession:true});closed.push({id:p,status:r.status,errorCode:r.errorCode});}
  catch(e){closed.push({id:p,status:'failed',errorCode:(e as {code?:string})?.code??'BLOCKED'});}
 }
 return {closed};
}
