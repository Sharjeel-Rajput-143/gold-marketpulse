import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import {CANDLE_WAIT_MS,scalperFeed,type ScalperFeed} from './feed';
import {newsGate,type Gate} from './news-gate';
import {scalperStore,snapshot,tick,type ScalperStore} from './store';
import {calendarEvents,syncDue} from '../sync';

/**
 * Server-side loop that keeps the PAPER scalper running with no browser open. It lives in the Next server process (the only writer of the
 * records file) and needs that process to stay up and the computer awake. It cannot place orders.
 */
export const EVERY_MS=3000;
const CALENDAR_SYNC_MS=5*60000,LOCK_STALE_MS=60000;
const CALENDAR_SOURCES=['fed-fomc-calendar','bea-schedule','fred-releases'];

export type WorkerState={feed:ScalperFeed|null;news:Gate|null;lastRunAt:number|null;error:string|null;owner:boolean};
type Internal=WorkerState&{timer:ReturnType<typeof setInterval>|null;busy:boolean;syncedAt:number};
const g=globalThis as unknown as {goldWorker?:Internal};
const state=()=>g.goldWorker??={feed:null,news:null,lastRunAt:null,error:null,owner:false,timer:null,busy:false,syncedAt:0};
export const workerState=():WorkerState=>{const {feed,news,lastRunAt,error,owner}=state();return {feed,news,lastRunAt,error,owner};};

/** Only one server process may drive a records file. A lock whose owner is gone or silent is taken over. */
export function acquireLock(file:string,pid=process.pid,now=Date.now()):boolean{
 const lock=file+'.lock';
 mkdirSync(path.dirname(lock),{recursive:true});
 const mine=JSON.stringify({pid,at:now});
 try{writeFileSync(lock,mine,{flag:'wx'});return true;}catch{/* held */}
 try{
  const held=JSON.parse(readFileSync(lock,'utf8')) as {pid:number;at:number};
  let alive=true;try{process.kill(held.pid,0);}catch{alive=false;}
  if(held.pid!==pid&&alive&&now-held.at<LOCK_STALE_MS)return false;
 }catch{/* unreadable lock: replace it */}
 writeFileSync(lock,mine);return true;
}

export type Deps={store:ScalperStore;feed:(waitMs:number)=>Promise<ScalperFeed>;gate:()=>Promise<Gate>;now?:()=>number};
/** One cycle: refresh the news gate, and when a session is running, advance it on a fresh server price. */
export async function runOnce(d:Deps):Promise<{feed:ScalperFeed|null;news:Gate}>{
 const news=await d.gate();
 const s=snapshot(d.store);
 if(!s.running)return {feed:null,news};
 // With a basket open, the profit/loss check never waits for candles: it uses whatever is already there.
 const feed=await d.feed(s.state.side==='WAIT'?CANDLE_WAIT_MS:0);
 tick(d.store,feed,news,d.now?.()??Date.now());
 return {feed,news};
}

export const gateFor=(store:ScalperStore)=>newsGate({cacheFile:store.file+'.news',official:()=>calendarEvents()});

export function startScalperWorker(env:Record<string,string|undefined>=process.env){
 const s=state();
 if(env.VERCEL||env.GOLD_WORKER==='off'||s.timer)return;
 const loop=async()=>{
  if(s.busy)return;s.busy=true;
  try{
   const store=scalperStore();
   s.owner=acquireLock(store.file);
   if(!s.owner){s.error='Another server on this computer is running the scalper';return;}
   if(Date.now()-s.syncedAt>=CALENDAR_SYNC_MS){s.syncedAt=Date.now();void syncDue({ids:CALENDAR_SOURCES}).catch(()=>{});}
   const r=await runOnce({store,feed:scalperFeed,gate:()=>gateFor(store)});
   s.feed=r.feed;s.news=r.news;s.error=null;s.lastRunAt=Date.now();
  }catch(e){s.error=e instanceof Error?e.message:'Worker error';}
  finally{s.busy=false;}
 };
 s.timer=setInterval(()=>void loop(),EVERY_MS);
 void loop();
}
