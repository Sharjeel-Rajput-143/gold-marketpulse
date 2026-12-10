import {closeSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {initial,step,SETTINGS,type Quote,type Signal,type State} from './scalper';

/**
 * JSON-file persistence for the Gold PAPER scalper. The server owns the session: it runs `step` on server-fetched prices and saves the new
 * state together with any basket entry/exit in one atomic file replace, so browser reloads, extra tabs and server restarts cannot lose or
 * duplicate records. Every read-modify-write is synchronous, so requests in the one server process never interleave.
 * Nothing here can place an order. History is never deleted: discarding a session only closes it. An unreadable file is never overwritten.
 */
export type Feed={signal:Signal|null;quote:Quote|null};
/** A news confirmation or an open basket left unwatched this long counts as a monitoring gap. Above 60 s because browsers slow hidden tabs to about one timer a minute. */
export const GAP_MS=90000;

export type Basket={id:number;sessionId:number;status:'open'|'closed'|'discarded';direction:'BUY'|'SELL';lots:number;positions:number;contract:number;
 entryPrice:number;entryAt:number;entryCandle:number;entryBuyer:number|null;entrySeller:number|null;
 exitPrice:number|null;exitAt:number|null;exitBuyer:number|null;exitSeller:number|null;pnl:number|null;exitReason:string|null;gapSeconds:number|null};
type Session={id:number;createdAt:number;state:State;running:boolean;newsClear:boolean;newsAt:number;contract:number;spread:number;lastTickAt:number|null};
type Data={version:1;nextSessionId:number;nextBasketId:number;session:Session|null;baskets:Basket[];performance:Stats&{updatedAt:number|null}};
export type ScalperStore={file:string};
export const openStore=(file:string):ScalperStore=>({file});

const empty=():Data=>({version:1,nextSessionId:1,nextBasketId:1,session:null,baskets:[],performance:{...computeStats([]),updatedAt:null}});
function read({file}:ScalperStore):Data{
 let text:string;
 try{text=readFileSync(file,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return empty();throw Error('Scalper records could not be read');}
 let d:Data;
 try{d=JSON.parse(text) as Data;}catch{throw Error(`Scalper records file is damaged and was left untouched: ${path.basename(file)}`);}
 if(d?.version!==1||!Array.isArray(d.baskets))throw Error(`Scalper records file has an unknown format and was left untouched: ${path.basename(file)}`);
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

const newsValid=(s:Session,now:number)=>s.newsClear&&now-Math.max(s.newsAt,s.lastTickAt??0)<=GAP_MS;
export type Snapshot={sessionId:number|null;state:State;running:boolean;newsClear:boolean;contract:number;spread:number;lastTickAt:number|null};
export function snapshot(store:ScalperStore,now=Date.now()):Snapshot{
 const r=read(store).session;
 if(!r)return {sessionId:null,state:initial(),running:false,newsClear:false,contract:1,spread:0.3,lastTickAt:null};
 return {sessionId:r.id,state:r.state,running:r.running,newsClear:newsValid(r,now),contract:r.contract,spread:r.spread,lastTickAt:r.lastTickAt};
}

/** Starts (or resumes) the paper test. The caller must have confirmed the news window. Contract settings are locked while a basket is open. */
export function start(store:ScalperStore,input:{contract:number;spread:number},now=Date.now()):Snapshot{
 const {contract,spread}=input;
 if(!(Number.isFinite(contract)&&contract>0&&contract<=1000&&Number.isFinite(spread)&&spread>0&&spread<=100))throw Error('Invalid contract or spread setting');
 update(store,d=>{
  const r=d.session;
  if(!r){d.session={id:d.nextSessionId++,createdAt:now,state:{...initial(),reason:'Paper test running'},running:true,newsClear:true,newsAt:now,contract,spread,lastTickAt:null};return;}
  if(r.state.side==='WAIT'){r.contract=contract;r.spread=spread;}
  r.running=true;r.newsClear=true;r.newsAt=now;
 });
 return snapshot(store,now);
}
export function setNews(store:ScalperStore,clear:boolean,now=Date.now()):Snapshot{
 update(store,d=>{if(!d.session)return false;d.session.newsClear=clear;d.session.newsAt=now;});
 return snapshot(store,now);
}
/** Blocks new entries. With no open basket the test stops; an open basket stays monitored. */
export function pause(store:ScalperStore,now=Date.now()):Snapshot{
 update(store,d=>{if(!d.session)return false;d.session.newsClear=false;if(d.session.state.side==='WAIT')d.session.running=false;});
 return snapshot(store,now);
}
export function discard(store:ScalperStore,now=Date.now()):Snapshot{
 update(store,d=>{
  if(!d.session)return false;
  for(const b of d.baskets)if(b.sessionId===d.session.id&&b.status==='open'){b.status='discarded';b.exitAt=now;b.exitReason='Discarded by user';}
  d.session=null;
 });
 return snapshot(store,now);
}

/** Advances the running session by one server-fetched price/signal. Safe to call from several tabs at once. */
export function tick(store:ScalperStore,feed:Feed,now=Date.now()):Snapshot{
 update(store,d=>{
  const r=d.session;
  const {quote:q,signal}=feed;
  // No usable data: leave the clock alone, so the time without monitoring is counted as a gap.
  if(!r||!r.running||!q||!signal)return false;
  const prev=r.state;
  const clear=newsValid(r,now);
  const next=step(prev,signal,q,now,r.contract,r.spread,clear);
  if(next.reason.startsWith('WAIT: invalid')){r.state=next;return;}
  const gap=r.lastTickAt===null?0:now-r.lastTickAt;
  const buyer=signal.buyer,seller=buyer===null?null:100-buyer;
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
  r.state=next;r.lastTickAt=now;r.newsClear=clear;
 });
 return snapshot(store,now);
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

/** The server's records file. Serverless hosts have no durable disk, so storage is refused there instead of silently losing records. */
export function scalperStore():ScalperStore{
 if(process.env.VERCEL)throw Error('Scalper storage needs a server with a permanent disk; run it locally');
 return openStore(process.env.SCALPER_DATA_PATH||path.join(process.cwd(),'data','gold-scalper.json'));
}
