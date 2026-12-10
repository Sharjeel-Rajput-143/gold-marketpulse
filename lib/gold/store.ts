import {appendFileSync,closeSync,fstatSync,fsyncSync,mkdirSync,openSync,readFileSync,readSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {initial,step,SETTINGS,type Quote,type Signal,type State} from './scalper';
import {explain,type Decision,type FrameNote,type Kind,type RejectKey} from './decisions';
import type {Pending} from './feed';

/**
 * JSON-file persistence for the Gold PAPER scalper. The server owns the session: it runs `step` on server-fetched prices and saves the new
 * state together with any basket entry/exit in one atomic file replace, so browser reloads, extra tabs and server restarts cannot lose or
 * duplicate records. Every read-modify-write is synchronous, so requests in the one server process never interleave.
 * Nothing here can place an order. History is never deleted: discarding a session only closes it. An unreadable file is never overwritten.
 */
export type Feed={signal:(Signal&{frames?:FrameNote[];pending?:Pending})|null;quote:Quote|null};
/** An open basket left unwatched this long (server off, computer asleep, no price) is flagged on its exit. */
export const GAP_MS=60000;
/** A candle still missing this long after its close is written to the log as DATA_PENDING. Shorter waits are normal request time. */
export const PENDING_LOG_MS=10000;

export type Basket={id:number;sessionId:number;status:'open'|'closed'|'discarded';direction:'BUY'|'SELL';lots:number;positions:number;contract:number;
 entryPrice:number;entryAt:number;entryCandle:number;entryBuyer:number|null;entrySeller:number|null;
 exitPrice:number|null;exitAt:number|null;exitBuyer:number|null;exitSeller:number|null;pnl:number|null;exitReason:string|null;gapSeconds:number|null};
type Session={id:number;createdAt:number;state:State;running:boolean;paused:boolean;contract:number;spread:number;lastTickAt:number|null;feedDown?:boolean;
 /** the candle currently DATA_PENDING, kept so it is reported once and survives a restart */pending?:Pending&{since:number;logged?:boolean}};
/** Running totals of what the engine did with the candles it looked at; the detail is in the append-only decision log. */
export type SignalTotals={since:number|null;kinds:Partial<Record<Kind,number>>;rejections:Partial<Record<RejectKey,number>>};
type Data={version:1;nextSessionId:number;nextBasketId:number;session:Session|null;baskets:Basket[];performance:Stats&{updatedAt:number|null};signals?:SignalTotals};
export type ScalperStore={file:string};
export const openStore=(file:string):ScalperStore=>({file});

const empty=():Data=>({version:1,nextSessionId:1,nextBasketId:1,session:null,baskets:[],performance:{...computeStats([]),updatedAt:null}});
function read({file}:ScalperStore):Data{
 let text:string;
 try{text=readFileSync(file,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return empty();throw Error('Scalper records could not be read');}
 let d:Data;
 try{d=JSON.parse(text) as Data;}catch{throw Error(`Scalper records file is damaged and was left untouched: ${path.basename(file)}`);}
 if(d?.version!==1||!Array.isArray(d.baskets))throw Error(`Scalper records file has an unknown format and was left untouched: ${path.basename(file)}`);
 // Sessions saved before automatic news protection recorded a pause as an unticked news box.
 const old=d.session as (Session&{newsClear?:boolean;newsAt?:number})|null;
 if(old&&old.paused===undefined){old.paused=old.newsClear===false;delete old.newsClear;delete old.newsAt;}
 return d;
}
function write({file}:ScalperStore,data:Data){
 mkdirSync(path.dirname(file),{recursive:true});
 const tmp=`${file}.${process.pid}.tmp`;
 const fd=openSync(tmp,'w');
 try{writeFileSync(fd,JSON.stringify(data,null,1));fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(tmp,file); // atomic replace: a crash leaves either the old file or the new one, never half of each
}
/** Read-modify-write. If `change` throws, nothing is saved. */
function update(store:ScalperStore,change:(d:Data)=>void|false){const d=read(store);if(change(d)!==false)write(store,d);}
export type Snapshot={sessionId:number|null;state:State;running:boolean;paused:boolean;contract:number;spread:number;lastTickAt:number|null};
export function snapshot(store:ScalperStore):Snapshot{
 const r=read(store).session;
 if(!r)return {sessionId:null,state:initial(),running:false,paused:false,contract:1,spread:0.3,lastTickAt:null};
 return {sessionId:r.id,state:r.state,running:r.running,paused:r.paused,contract:r.contract,spread:r.spread,lastTickAt:r.lastTickAt};
}

/** Starts (or resumes) the paper test. Contract settings are locked while a basket is open. News protection is applied on every tick. */
export function start(store:ScalperStore,input:{contract:number;spread:number},now=Date.now()):Snapshot{
 const {contract,spread}=input;
 if(!(Number.isFinite(contract)&&contract>0&&contract<=1000&&Number.isFinite(spread)&&spread>0&&spread<=100))throw Error('Invalid contract or spread setting');
 update(store,d=>{
  const r=d.session;
  if(!r){d.session={id:d.nextSessionId++,createdAt:now,state:{...initial(),reason:'Paper test running'},running:true,paused:false,contract,spread,lastTickAt:null};return;}
  if(r.state.side==='WAIT'){r.contract=contract;r.spread=spread;}
  r.running=true;r.paused=false;delete r.pending;
 });
 return snapshot(store);
}
/** Blocks new entries. With no open basket the test stops; an open basket stays monitored. */
export function pause(store:ScalperStore):Snapshot{
 update(store,d=>{if(!d.session)return false;d.session.paused=true;if(d.session.state.side==='WAIT'){d.session.running=false;d.session.state={...d.session.state,reason:'Paused: no new entries'};}});
 return snapshot(store);
}
export function discard(store:ScalperStore,now=Date.now()):Snapshot{
 update(store,d=>{
  if(!d.session)return false;
  for(const b of d.baskets)if(b.sessionId===d.session.id&&b.status==='open'){b.status='discarded';b.exitAt=now;b.exitReason='Discarded by user';}
  d.session=null;
 });
 return snapshot(store);
}

/** Advances the running session by one server-fetched price/signal. Safe to call from several tabs at once. */
export function tick(store:ScalperStore,feed:Feed,news:{clear:boolean;reason:string},now=Date.now()):Snapshot{
 const logged:Decision[]=[];
 const note=(d:Data,x:Decision)=>{
  logged.push(x);
  const t=d.signals??={since:x.at,kinds:{},rejections:{}};
  t.kinds[x.kind]=(t.kinds[x.kind]??0)+1;
  if(x.kind==='rejected')for(const k of x.keys)t.rejections[k]=(t.rejections[k]??0)+1;
 };
 update(store,d=>{
  const r=d.session;
  const {quote:q}=feed;
  // No usable price: leave the clock alone, so the time without monitoring is counted as a gap.
  if(!r||!r.running)return false;
  const down=!q?'No fresh live quote':!feed.signal?'Market data unavailable':null;
  const first=down!==null&&!r.feedDown;
  r.feedDown=down!==null;
  if(first)note(d,{at:now,sessionId:r.id,kind:'no-data',candle:null,signal:feed.signal?.direction??'WAIT',holding:r.state.side,buyer:feed.signal?.buyer??null,bid:q?.bid??null,ask:q?.ask??null,keys:[],reasons:[down],frames:[]});
  // Without candles an open basket is still priced from the live quote; closedAt 0 can neither open nor flip anything.
  if(!q||(!feed.signal&&r.state.side==='WAIT'))return first?undefined:false;
  const signal:NonNullable<Feed['signal']>=feed.signal??{direction:'WAIT',closedAt:0,buyer:null,reason:'Market data unavailable'};
  const prev=r.state;
  // A pending candle whose minute has passed without being judged is recorded as missed, not as a strategy rejection.
  const waiting=signal.pending,held=r.pending;
  const data=(kind:'data-pending'|'data-missed',p:Pending,reason:string)=>note(d,{at:now,sessionId:r.id,kind,candle:p.candle,signal:'WAIT',holding:prev.side,buyer:null,bid:q.bid,ask:q.ask,keys:[],reasons:[reason],frames:[]});
  if(held&&now-held.candle>=60000){
   if(held.candle>prev.lastCandle)data('data-missed',held,`${held.missing.join(', ')} candle did not arrive in time; this minute was not judged`);
   delete r.pending;
  }
  if(waiting&&waiting.candle>prev.lastCandle&&now-waiting.candle<60000){
   const p=r.pending?.candle===waiting.candle?r.pending:(r.pending={...waiting,since:now});
   p.missing=waiting.missing;
   if(!p.logged&&now-p.candle>=PENDING_LOG_MS){p.logged=true;data('data-pending',p,`DATA_PENDING: waiting for the closed ${p.missing.join(', ')} candle`);}
  }
  const buyer=signal.buyer,seller=buyer===null?null:100-buyer;
  const next={...step(prev,signal,q,now,r.contract,r.spread,news.clear&&!r.paused)};
  if(next.reason.startsWith('WAIT: invalid')){
   if(!prev.reason.startsWith('WAIT: invalid'))note(d,{at:now,sessionId:r.id,kind:'no-data',candle:null,signal:signal.direction,holding:prev.side,buyer,bid:q.bid,ask:q.ask,keys:[],reasons:[next.reason],frames:[]});
   r.state=next;return;
  }
  const decision=explain(prev,next,signal,q,{sessionId:r.id,now,news,paused:r.paused,maxSpread:r.spread});
  if(decision){
   if(decision.kind==='entry'){
    const last=d.baskets.filter(b=>b.sessionId===r.id&&b.status==='closed').at(-1);
    if(last?.exitReason?.startsWith('Paper reversal')&&last.direction!==next.side)decision.afterFlip=true;
   }
   if(r.pending&&decision.candle===r.pending.candle)decision.waitedMs=now-r.pending.since;
   note(d,decision);
  }
  if(r.pending&&next.lastCandle>=r.pending.candle)delete r.pending;
  const gap=r.lastTickAt===null?0:now-r.lastTickAt;
  const open=d.baskets.find(b=>b.sessionId===r.id&&b.status==='open');
  if(prev.side==='WAIT'&&next.side!=='WAIT'){
   if(open||d.baskets.some(b=>b.sessionId===r.id&&b.entryCandle===signal.closedAt))throw Error('Duplicate basket refused');
   d.baskets.push({id:d.nextBasketId++,sessionId:r.id,status:'open',direction:next.side,lots:SETTINGS.lots,positions:SETTINGS.maxPositions,contract:r.contract,
    entryPrice:next.entry,entryAt:now,entryCandle:signal.closedAt,entryBuyer:buyer,entrySeller:seller,exitPrice:null,exitAt:null,exitBuyer:null,exitSeller:null,pnl:null,exitReason:null,gapSeconds:null});
  }else if(prev.side!=='WAIT'&&next.side==='WAIT'){
   if(!open)throw Error('Open basket record missing');
   const late=gap>GAP_MS?Math.round(gap/1000):null;
   Object.assign(open,{status:'closed',exitPrice:prev.side==='BUY'?q.bid:q.ask,exitAt:now,exitBuyer:buyer,exitSeller:seller,pnl:round(next.realized-prev.realized),exitReason:next.reason+(late?` (after ${late}s without monitoring)`:''),gapSeconds:late});
   d.performance={...computeStats(closedPnls(d)),updatedAt:now};
  }
  // While flat, say why nothing new can open.
  if(next.side==='WAIT'&&prev.side==='WAIT'){
   if(r.paused||!news.clear)next.reason=r.paused?'Paused: no new entries':news.reason;
   else if(waiting&&waiting.candle>next.lastCandle)next.reason=signal.reason;
  }
  r.state=next;r.lastTickAt=now;
 });
 // Appended only after the state is safely saved, so a log line never describes something that was not stored.
 if(logged.length)appendFileSync(decisionFile(store),logged.map(x=>JSON.stringify(x)+'\n').join(''));
 return snapshot(store);
}

export type Stats={closed:number;wins:number;losses:number;cumulative:number;grossProfit:number;grossLoss:number;winRate:number|null;profitFactor:number|null;drawdown:number;maxDrawdown:number};
const round=(n:number)=>Math.round(n*100)/100;
/** All-time figures over closed baskets in exit order. Drawdown is peak-to-now of cumulative booked P/L, starting from zero. */
export function computeStats(pnls:number[]):Stats{
 let cum=0,peak=0,max=0,gp=0,gl=0,wins=0,losses=0;
 for(const p of pnls){cum+=p;if(p>0){wins++;gp+=p;}else if(p<0){losses++;gl-=p;}peak=Math.max(peak,cum);max=Math.max(max,peak-cum);}
 return {closed:pnls.length,wins,losses,cumulative:round(cum),grossProfit:round(gp),grossLoss:round(gl),winRate:pnls.length?round(wins/pnls.length*100):null,profitFactor:gl>0?round(gp/gl):null,drawdown:round(peak-cum),maxDrawdown:round(max)};
}
const closedPnls=(d:Data)=>d.baskets.filter(b=>b.status==='closed').sort((a,b)=>(a.exitAt??0)-(b.exitAt??0)||a.id-b.id).map(b=>b.pnl??0);
export function history(store:ScalperStore,limit=50):{stats:Stats;equity:number[];trades:Basket[]}{
 const n=Math.max(1,Math.min(500,Math.floor(limit)||50));
 const d=read(store),pnls=closedPnls(d);let c=0;
 return {stats:computeStats(pnls),equity:pnls.map(p=>round(c+=p)).slice(-200),trades:d.baskets.slice(-n).reverse()};
}

export const decisionFile=(store:ScalperStore)=>store.file+'.decisions.jsonl';
/** The newest decisions (newest first), read from the end of the log, plus all-time totals. */
export function decisions(store:ScalperStore,limit=30):{totals:SignalTotals;recent:Decision[]}{
 const totals=read(store).signals??{since:null,kinds:{},rejections:{}};
 let text='';
 try{
  const fd=openSync(decisionFile(store),'r');
  try{const size=fstatSync(fd).size,len=Math.min(size,512*1024),buf=Buffer.alloc(len);readSync(fd,buf,0,len,size-len);text=buf.toString('utf8');}finally{closeSync(fd);}
 }catch{/* nothing logged yet */}
 const recent:Decision[]=[];
 const lines=text.split('\n');
 for(let i=lines.length-1;i>=0&&recent.length<limit;i--){if(!lines[i])continue;try{recent.push(JSON.parse(lines[i]) as Decision);}catch{/* a partial line is skipped */}}
 return {totals,recent};
}

/** The server's records file. Serverless hosts have no durable disk, so storage is refused there instead of silently losing records. */
export function scalperStore():ScalperStore{
 if(process.env.VERCEL)throw Error('Scalper storage needs a server with a permanent disk; run it locally');
 return openStore(process.env.SCALPER_DATA_PATH||path.join(process.cwd(),'data','gold-scalper.json'));
}
