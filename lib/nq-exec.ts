import {planFlip,type Side} from './nq-flip';
import {capped,store as defaultStore,type Store} from './storage';

/**
 * NQ (USTEC) execution engine. It decides and sequences; it never talks to Exness itself - the caller injects a Broker, which makes every
 * path testable with a fake broker and keeps the real order sender in lib/exness/trading.ts.
 *
 * Safety model:
 *  - starts DISARMED on every server start; arming is an explicit admin action ('dry' simulates, 'live' sends orders);
 *  - live additionally needs NQ_LIVE_ENABLED=true plus a configured EMA gap, stop distance and daily loss limit - otherwise it refuses;
 *  - only positions this engine opened (tracked by position id) are ever closed automatically; any other USTEC position, or a pending
 *    order, stops the engine with "needs attention";
 *  - a ladder of up to NQ_MAX_SLOTS (default 7) positions of NQ_LOTS (default 0.1) each, at most one new position per closed 5-minute bar while the
 *    signal agrees; a flip closes every opposite position, re-reads the account flat, and only then opens; every bar is handled once;
 *  - flat before the session ends (no overnight), daily trade cap, daily equity-drop guard, kill switch.
 */
export type Mode='off'|'dry'|'live';
export type Pos={id:string;side:Side;lots:number;openPrice:number|null;at:string|null};
export type Snap={balance:number;equity:number;usedMargin:number;ustec:Pos[];otherCount:number;orderCount:number};
export type OpResult={ok:boolean;operationId:string|null;status:string;errorCode?:string};
export interface Broker{
 snapshot():Promise<Snap>;
 pointDigits():Promise<number>;
 open(a:{side:Side;lots:number;stopLoss:number;pointDigits:number;key:string}):Promise<OpResult>;
 close(positionId:string,key:string):Promise<OpResult>;
}
export type SignalView={direction:'BUY'|'SELL'|'WAIT';reason:string;at:number|null;bid:number|null;ask:number|null;fresh:boolean};
export type Settings={gap:number|null;stopPoints:number|null;lots:number;maxDailyLoss:number|null;maxTradesPerDay:number;liveAllowed:boolean;maxLots:number;maxSlots:number};
export const HARD_MAX_SLOTS=10;

const pos=(v:string|undefined)=>{const n=v?Number(v):NaN;return Number.isFinite(n)&&n>0?n:null;};
export function readSettings(env:Record<string,string|undefined>=process.env):Settings{
 const maxLots=Math.min(pos(env.NQ_MAX_LOTS)??0.1,0.5),lots=pos(env.NQ_LOTS)??0.1,maxSlots=Math.min(Math.floor(pos(env.NQ_MAX_SLOTS)??7),HARD_MAX_SLOTS);
 return {gap:pos(env.NQ_MIN_EMA_GAP),stopPoints:pos(env.NQ_STOP_POINTS),lots:Math.min(lots,maxLots),maxLots,maxSlots:Math.max(1,maxSlots),maxDailyLoss:pos(env.NQ_MAX_DAILY_LOSS),maxTradesPerDay:Math.floor(pos(env.NQ_MAX_TRADES_PER_DAY)??14),liveAllowed:env.NQ_LIVE_ENABLED==='true'};
}
/** What is still missing before a mode may be armed. */
export function missingFor(mode:Mode,s:Settings):string[]{
 if(mode==='off')return [];
 const m:string[]=[];
 if(s.gap===null)m.push('NQ_MIN_EMA_GAP');
 if(mode==='live'){
  if(!s.liveAllowed)m.push('NQ_LIVE_ENABLED=true');
  if(s.stopPoints===null)m.push('NQ_STOP_POINTS');
  if(s.maxDailyLoss===null)m.push('NQ_MAX_DAILY_LOSS');
 }
 return m;
}

export type Decision={t:number;mode:Mode;barAt:number|null;signal:string;action:string;ok:boolean;reason:string;detail?:string};
/** sim: the virtual position ladder kept in dry-run mode (nothing exists on the account). */
export type Sim={side:Side;n:number}|null;
type Persist={owned:string[];handled:string|null;sim?:Sim};
type State={mode:Mode;armedAt:number|null;killed:boolean;halt:string|null;/** NY day of the last automatic halt (daily loss) */haltDay:string|null;/** disarmed by an admin: the autopilot must not re-arm */manualOff:boolean;autopilot:{mode:Mode;status:string}|null;busy:boolean;timer?:ReturnType<typeof setInterval>;baseline:{day:string;equity:number}|null;last:Decision|null;lastLogged:string|null};
const G=globalThis as unknown as {__nqEngine?:State};
export const engine=():State=>G.__nqEngine??={mode:'off',armedAt:null,killed:false,halt:null,haltDay:null,manualOff:false,autopilot:null,busy:false,baseline:null,last:null,lastLogged:null};
export function resetEngine(){const s=G.__nqEngine;if(s?.timer)clearInterval(s.timer);G.__nqEngine=undefined;}

/** New York wall-clock time. */
export function nyParts(t:number){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t).map(x=>[x.type,x.value]));
 return {day:`${p.year}-${p.month}-${p.day}`,weekday:p.weekday,minute:Number(p.hour)*60+Number(p.minute)};
}
/** Strategy window: Mon-Fri 09:35 to 15:55 New York. Positions are flattened outside it (no overnight). */
export function inWindow(t:number){const p=nyParts(t);return !['Sat','Sun'].includes(p.weekday)&&p.minute>=575&&p.minute<955;}

const KEYS={state:'nq-engine',log:'nq-decisions'};
export async function readLog(st:Store=defaultStore()):Promise<Decision[]>{return st.read<Decision[]>(KEYS.log,[]);}
async function record(st:Store,s:State,d:Decision){
 s.last=d;
 const sig=`${d.action}|${d.reason}|${d.barAt}`;
 if(['WAIT','IDLE','SIM_FLATTEN','ERROR'].includes(d.action)&&sig===s.lastLogged)return;
 s.lastLogged=sig;
 await st.update<Decision[]>(KEYS.log,[],cur=>capped([d,...cur],200));
}
const persisted=(st:Store)=>st.read<Persist>(KEYS.state,{owned:[],handled:null});
const savePersisted=(st:Store,fn:(p:Persist)=>Persist)=>st.update<Persist>(KEYS.state,{owned:[],handled:null},fn);

export type Deps={broker:Broker;signal:()=>Promise<SignalView>;settings:Settings;now?:()=>number;store?:Store};

function stopPrice(side:Side,sig:SignalView,points:number,digits:number){
 const raw=side==='BUY'?(sig.bid as number)-points:(sig.ask as number)+points;
 return Number(raw.toFixed(digits));
}
async function tradesToday(st:Store,day:string,now:number){
 const log=await readLog(st);
 return log.filter(d=>d.ok&&d.action==='OPEN'&&(d.mode==='live'||d.mode==='dry')&&nyParts(d.t).day===day).length;
}

/** One decision cycle. Safe to call repeatedly; never throws (failures become a WAIT/ERROR decision). */
export async function runCycle(d:Deps):Promise<Decision>{
 const s=engine(),st=d.store??defaultStore(),now=(d.now??Date.now)(),mode=s.mode,cfg=d.settings;
 const make=(action:string,reason:string,ok=true,sig?:SignalView,detail?:string):Decision=>({t:now,mode,barAt:sig?.at??null,signal:sig?.direction??'-',action,ok,reason,detail});
 const out=async(x:Decision)=>{await record(st,s,x);return x;};
 try{
  if(mode==='off')return await out(make('IDLE',s.killed?'Kill switch active':s.halt??'Disarmed'));
  const miss=missingFor(mode,cfg);
  if(miss.length)return await out(make('WAIT','Configuration incomplete: '+miss.join(', ')));

  const snap=await d.broker.snapshot();
  const ny=nyParts(now);
  // Daily equity guard (account equity, so it also reacts to other bots on the same account - deliberately conservative).
  if(!s.baseline||s.baseline.day!==ny.day)s.baseline={day:ny.day,equity:snap.equity};
  if(cfg.maxDailyLoss!==null&&s.baseline.equity-snap.equity>=cfg.maxDailyLoss){
   s.haltDay=ny.day;s.manualOff=false;
   s.halt=`Daily loss limit reached (${(s.baseline.equity-snap.equity).toFixed(2)} >= ${cfg.maxDailyLoss}); disarmed`;
   const x=make('HALT',s.halt,false);s.mode='off';if(s.timer){clearInterval(s.timer);s.timer=undefined;}
   return await out(x);
  }

  const p=await persisted(st);
  const present=new Set(snap.ustec.map(x=>x.id));
  const owned=snap.ustec.filter(x=>p.owned.includes(x.id)),foreign=snap.ustec.filter(x=>!p.owned.includes(x.id));
  if(p.owned.some(id=>!present.has(id)))await savePersisted(st,c=>({...c,owned:c.owned.filter(id=>present.has(id))}));

  const win=inWindow(now);
  if(!win){
   if(mode==='dry'&&p.sim){await savePersisted(st,c=>({...c,sim:null}));return await out(make('SIM_FLATTEN','Session ended; simulated positions flattened (no overnight)',true,undefined,`${p.sim.n} simulated`));}
   if(mode==='live'&&owned.length){
    const results:string[]=[];let ok=true;
    for(const o of owned){
     if(mode==='live'){const r=await d.broker.close(o.id,`nq-flat-${o.id}-${ny.day}`);ok=ok&&r.ok;results.push(`${o.id}:${r.status}${r.errorCode?'/'+r.errorCode:''}`);}
     else results.push(`${o.id}:simulated`);
    }
    return await out(make(mode==='live'?'FLATTEN':'SIM_FLATTEN','Session ended; flatten before close (no overnight)',ok,undefined,results.join(' ')));
   }
   return await out(make('WAIT','Outside window'));
  }
  if(foreign.length)return await out(make('WAIT','Needs attention: USTEC position not opened by this engine ('+foreign.map(f=>f.id).join(',')+')'));
  if(snap.orderCount>0)return await out(make('WAIT','Needs attention: pending USTEC order exists'));

  const sig=await d.signal();
  if(!sig.fresh)return await out(make('WAIT','Stale data: '+sig.reason,true,sig));
  const dupKey=`${sig.at}:${sig.direction}`;
  if(sig.direction!=='WAIT'&&(await tradesToday(st,ny.day,now))>=cfg.maxTradesPerDay)return await out(make('WAIT','Daily trade limit reached',true,sig));
  // Gate only (enabled / window / fresh / one attempt per bar / signal present); position handling is the slot ladder below.
  const gate=planFlip({enabled:true,inWindow:true,fresh:sig.fresh,duplicate:p.handled===dupKey,signal:sig.direction,positions:[]});
  if(gate.action==='WAIT')return await out(make('WAIT',gate.reason,true,sig));
  const side=sig.direction as Side,live=mode==='live';
  if(sig.bid===null||sig.ask===null)return await out(make('WAIT','Quote unavailable',true,sig));

  const book:{id:string;side:Side}[]=live?owned.map(o=>({id:o.id,side:o.side})):Array.from({length:p.sim?.n??0},(_,i)=>({id:'sim'+i,side:p.sim!.side}));
  const opposite=book.filter(x=>x.side!==side),same=book.length-opposite.length;
  if(!opposite.length&&same>=cfg.maxSlots)return await out(make('WAIT',`All ${cfg.maxSlots} slots in use`,true,sig));

  // ---- signal flipped: close every opposite position and prove the account is flat of them before opening
  if(opposite.length){
   if(live){
    for(const o of opposite){
     const r=await d.broker.close(o.id,`nq-close-${o.id}-${sig.at}`);
     if(!r.ok)return await out(make('CLOSE',`Close of ${o.id} not confirmed (${r.status}${r.errorCode?'/'+r.errorCode:''}); needs attention`,false,sig));
    }
    const again=await d.broker.snapshot();
    if(opposite.some(o=>again.ustec.some(x=>x.id===o.id)))return await out(make('CLOSE','Close not confirmed on re-read; needs attention',false,sig));
    await out(make('CLOSE',`Closed ${opposite.length} opposite position(s)`,true,sig));
   }else{
    await savePersisted(st,c=>({...c,sim:null}));
    await out(make('SIM_CLOSE',`Would close ${opposite.length} opposite position(s)`,true,sig));
   }
  }
  // ---- open one more slot (at most one per closed bar)
  const slot=same+1;
  if(live){
   const digits=await d.broker.pointDigits(),before=new Set((await d.broker.snapshot()).ustec.map(x=>x.id));
   const stop=stopPrice(side,sig,cfg.stopPoints as number,digits);
   const r=await d.broker.open({side,lots:cfg.lots,stopLoss:stop,pointDigits:digits,key:`nq-open-${sig.at}-${side}`});
   await savePersisted(st,c=>({...c,handled:dupKey}));
   const after=await d.broker.snapshot(),fresh=after.ustec.filter(x=>!before.has(x.id));
   if(fresh.length)await savePersisted(st,c=>({...c,owned:[...new Set([...c.owned,...fresh.map(x=>x.id)])]}));
   if(!r.ok||!fresh.length)return await out(make('OPEN',`Open not confirmed (${r.status}${r.errorCode?'/'+r.errorCode:''}); needs attention`,false,sig,`stop ${stop}`));
   return await out(make('OPEN',`Opened ${side} ${cfg.lots} lots (slot ${slot}/${cfg.maxSlots})`,true,sig,`position ${fresh[0].id} stop ${stop}`));
  }
  await savePersisted(st,c=>({...c,handled:dupKey,sim:{side,n:slot}}));
  return await out(make('OPEN',`SIMULATED ${side} ${cfg.lots} lots, slot ${slot}/${cfg.maxSlots} (dry-run, no order sent)`,true,sig));
 }catch(e){
  const m=e instanceof Error?e.message:'unknown error';
  return await out(make('ERROR','Cycle failed: '+m.slice(0,120),false));
 }
}

/** Single-flight wrapper: overlapping timer ticks and manual runs never execute at the same time. */
export async function runExclusive(d:Deps):Promise<Decision|null>{
 const s=engine();if(s.busy)return null;
 s.busy=true;try{return await runCycle(d);}finally{s.busy=false;}
}
export function arm(mode:Mode,d:Deps,intervalMs=20_000):{ok:boolean;missing:string[]}{
 const s=engine(),miss=missingFor(mode,d.settings);
 if(mode==='off'||miss.length||s.killed)return {ok:false,missing:s.killed?['kill switch active (restart or reset)']:miss};
 if(s.timer)clearInterval(s.timer);
 s.mode=mode;s.armedAt=(d.now??Date.now)();s.halt=null;s.haltDay=null;s.manualOff=false;s.baseline=null;
 s.timer=setInterval(()=>{void runExclusive(d);},intervalMs);s.timer.unref?.();
 return {ok:true,missing:[]};
}
/**
 * Autopilot tick (Option Alpha style: runs by itself, no clicking). Re-arms the engine whenever it is off for no deliberate reason:
 * after a server restart, or on a new New York day after a daily-loss halt. It never overrides an admin disarm or the kill switch.
 */
export function superviseTick(want:Mode,d:Deps):string{
 const s=engine(),now=(d.now??Date.now)();
 if(s.killed)return 'Kill switch active';
 if(s.mode!=='off')return 'Running ('+s.mode+')';
 if(s.manualOff)return 'Disarmed by admin; autopilot paused';
 if(s.haltDay===nyParts(now).day)return 'Halted for today; resumes next New York day';
 const r=arm(want,d);
 return r.ok?'Armed automatically ('+want+')':'Blocked: missing '+r.missing.join(', ');
}
export function disarm(reason='Disarmed by admin'){const s=engine();s.mode='off';s.halt=reason;s.manualOff=true;if(s.timer){clearInterval(s.timer);s.timer=undefined;}}
export function kill(){disarm('Kill switch');engine().killed=true;}
export function resetKill(){engine().killed=false;}

/**
 * Admin "close now" panic button: closes every open USTEC position, including ones this engine did not open. It sends real close orders
 * whenever live trading is enabled on the server, even if the engine is disarmed or killed; only a dry-run arming makes it simulate.
 */
export async function closeNow(d:Deps):Promise<Decision>{
 const s=engine(),st=d.store??defaultStore(),now=(d.now??Date.now)(),real=d.settings.liveAllowed&&s.mode!=='dry';
 const mk=(action:string,reason:string,ok:boolean,detail?:string):Decision=>({t:now,mode:real?'live':'dry',barAt:null,signal:'-',action,ok,reason,detail});
 const done=async(x:Decision)=>{await record(st,s,x);return x;};
 try{
  const snap=await d.broker.snapshot();
  if(!snap.ustec.length)return await done(mk('CLOSE_NOW','No open USTEC positions',true));
  const res:string[]=[];let ok=true;
  for(const o of snap.ustec){
   if(real){const r=await d.broker.close(o.id,`nq-closenow-${o.id}-${Math.floor(now/60000)}`);ok=ok&&r.ok;res.push(`${o.id}:${r.status}${r.errorCode?'/'+r.errorCode:''}`);}
   else res.push(`${o.id}:simulated`);
  }
  return await done(mk('CLOSE_NOW',real?'Manual close of USTEC positions':'Dry-run or live disabled: no order sent',ok,res.join(' ')));
 }catch(e){return await done(mk('ERROR','Close failed: '+(e instanceof Error?e.message:'unknown').slice(0,120),false));}
}
/**
 * Manual "Open trade" button: opens the full ladder (maxSlots x lots, e.g. 7 x 0.1) in ONE direction, only when an admin clicks it.
 * It does not need the engine to be armed and does not arm it, so nothing else opens automatically. Refuses (and sends nothing) when live
 * trading is off, no stop distance is configured, there is no fresh streamed quote, a pending USTEC order exists, a USTEC position this
 * engine did not open exists, or opposite-side positions are open. Every order carries the stop loss; the first failure stops the sequence.
 */
export async function openNow(d:Deps,side:Side):Promise<Decision>{
 const s=engine(),st=d.store??defaultStore(),now=(d.now??Date.now)(),cfg=d.settings;
 const mk=(ok:boolean,reason:string,detail?:string,sig?:SignalView):Decision=>({t:now,mode:'live',barAt:null,signal:sig?.direction??'-',action:'OPEN_MANUAL',ok,reason,detail});
 const done=async(x:Decision)=>{await record(st,s,x);return x;};
 if(side!=='BUY'&&side!=='SELL')return mk(false,'Invalid side');
 if(s.killed)return await done(mk(false,'Kill switch active; reset it first'));
 if(!cfg.liveAllowed)return await done(mk(false,'Live trading is not enabled on the server (NQ_LIVE_ENABLED)'));
 if(cfg.stopPoints===null)return await done(mk(false,'No stop distance configured (NQ_STOP_POINTS)'));
 if(s.busy)return await done(mk(false,'Another engine action is running; try again in a moment'));
 s.busy=true;
 try{
  const snap=await d.broker.snapshot(),p=await persisted(st);
  if(snap.orderCount>0)return await done(mk(false,'Needs attention: a pending USTEC order exists'));
  const owned=snap.ustec.filter(x=>p.owned.includes(x.id)),foreign=snap.ustec.filter(x=>!p.owned.includes(x.id));
  if(foreign.length)return await done(mk(false,'Needs attention: USTEC position(s) not opened by this engine ('+foreign.map(f=>f.id).join(',')+'). Adopt or close them first'));
  if(owned.some(o=>o.side!==side))return await done(mk(false,'Opposite-side positions are open; close them first'));
  const n=cfg.maxSlots-owned.length;
  if(n<=0)return await done(mk(false,`All ${cfg.maxSlots} slots are already in use`));
  const sig=await d.signal();
  if(sig.bid===null||sig.ask===null)return await done(mk(false,'No fresh streamed Exness bid/ask: '+sig.reason,undefined,sig));
  const digits=await d.broker.pointDigits(),stop=stopPrice(side,sig,cfg.stopPoints,digits),bucket=Math.floor(now/30_000);
  const before=new Set(snap.ustec.map(x=>x.id));
  const res:string[]=[];let ok=true;
  for(let i=0;i<n;i++){
   const r=await d.broker.open({side,lots:cfg.lots,stopLoss:stop,pointDigits:digits,key:`nq-manual-${bucket}-${side}-${owned.length+i}`});
   res.push(r.ok?'ok':`${r.status}${r.errorCode?'/'+r.errorCode:''}`);
   if(!r.ok){ok=false;break;}
  }
  const after=await d.broker.snapshot(),fresh=after.ustec.filter(x=>!before.has(x.id));
  if(fresh.length)await savePersisted(st,c=>({...c,owned:[...new Set([...c.owned,...fresh.map(x=>x.id)])]}));
  const total=owned.length+fresh.length;
  return await done(mk(ok&&fresh.length===n,ok?`Opened ${fresh.length} ${side} position(s) of ${cfg.lots} lots (${total}/${cfg.maxSlots} slots)`:`Stopped after ${fresh.length} of ${n}; needs attention`,`stop ${stop} | ${res.join(' ')}`,sig));
 }catch(e){
  return await done(mk(false,'Open failed: '+(e instanceof Error?e.message:'unknown').slice(0,120)));
 }finally{s.busy=false;}
}
/** Marks currently open USTEC positions as managed by this engine (recovery after a restart). */
export async function adoptPositions(d:Deps):Promise<string[]>{
 const st=d.store??defaultStore(),snap=await d.broker.snapshot(),ids=snap.ustec.map(x=>x.id);
 await savePersisted(st,c=>({...c,owned:[...new Set([...c.owned,...ids])]}));return ids;
}
export async function readOwned(st:Store=defaultStore()){return (await persisted(st)).owned;}
export async function readSim(st:Store=defaultStore()):Promise<Sim>{return (await persisted(st)).sim??null;}
