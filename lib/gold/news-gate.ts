import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {FF_URL,parseForexFactory} from '../forexfactory';
import {etDay} from '../calendar';
import type {Event} from '../types';

/**
 * Automatic news protection for the Gold paper scalper. New entries are blocked around every HIGH-impact USD release found in either the
 * Forex Factory weekly feed (CPI, jobs, speeches…) or the app's official calendar (FOMC, BEA, manual events).
 * It fails CLOSED: without a recent Forex Factory copy that covers the current week, entries stay blocked.
 */
export const BEFORE_MS=30*60000,AFTER_MS=30*60000,FOMC_AFTER_MS=60*60000;
export const FF_MAX_AGE_MS=6*3600000;
const REFRESH_MS=15*60000,RETRY_MS=5*60000;

export type Gate={clear:boolean;reason:string;next:{title:string;time:string}|null;calendarAt:number|null};
export type FFData={events:Event[];fetchedAt:number};

const relevant=(e:Event)=>e.currency==='USD'&&e.impact==='HIGH'&&e.status!=='cancelled'&&e.status!=='postponed';
const afterFor=(e:Event)=>/federal funds rate|interest rate decision|fomc statement/i.test(e.title)?FOMC_AFTER_MS:AFTER_MS;
/** Sunday (New York) that starts the week containing `ms`. */
export function weekOf(ms:number){const d=new Date(etDay(ms)+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10);}

export function evaluateGate(now:number,ff:FFData|null,official:Event[]):Gate{
 const calendarAt=ff?.fetchedAt??null;
 const block=(reason:string,next:Gate['next']=null):Gate=>({clear:false,reason,next,calendarAt});
 if(!ff||now-ff.fetchedAt>FF_MAX_AGE_MS)return block('Economic calendar unavailable or out of date');
 if(!ff.events.some(e=>weekOf(Date.parse(e.time))===weekOf(now)))return block('Economic calendar does not cover this week yet');
 const all=[...ff.events,...official].filter(relevant);
 const timed=all.filter(e=>e.timePrecision==='datetime'&&Number.isFinite(Date.parse(e.time))).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
 const upcoming=timed.find(e=>Date.parse(e.time)>now);
 const next=upcoming?{title:upcoming.title,time:upcoming.time}:null;
 for(const e of timed){
  const t=Date.parse(e.time);
  if(now>=t-BEFORE_MS&&now<=t+afterFor(e)){
   const mins=Math.round((t-now)/60000);
   return block(`News protection: ${e.title} ${mins>0?`in ${mins} min`:mins<0?`${-mins} min ago`:'now'}`,next);
  }
 }
 // A release with a date but no published time blocks its whole New York day, unless a timed release already describes that day.
 const day=etDay(now);
 const untimed=all.find(e=>e.timePrecision==='date'&&e.time.slice(0,10)===day);
 if(untimed&&!timed.some(e=>etDay(Date.parse(e.time))===day))return block(`News protection: ${untimed.title} today (time not published)`,next);
 return {clear:true,reason:'No high-impact USD release nearby',next,calendarAt};
}

type Cache={ff:FFData|null;loaded:boolean;nextTry:number;pending:Promise<void>|null};
const g=globalThis as unknown as {goldNewsCache?:Cache};
const cache=()=>g.goldNewsCache??={ff:null,loaded:false,nextTry:0,pending:null};
export const resetNewsCache=()=>{g.goldNewsCache=undefined;};

export type GateDeps={cacheFile:string;official:()=>Promise<Event[]>;fetchFeed?:()=>Promise<unknown>};
async function defaultFetch(){
 const r=await fetch(FF_URL,{cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Calendar HTTP '+r.status);
 return r.json();
}
/** Refreshes the Forex Factory copy when due (kept on disk so a restart does not hit its rate limit) and evaluates the gate. */
export async function newsGate(deps:GateDeps,now=Date.now()):Promise<Gate>{
 const c=cache();
 if(!c.loaded){
  c.loaded=true;
  try{const d=JSON.parse(readFileSync(deps.cacheFile,'utf8')) as {raw:unknown;fetchedAt:number};c.ff={events:parseForexFactory(d.raw,now),fetchedAt:d.fetchedAt};}catch{/* no saved copy */}
 }
 if((!c.ff||now-c.ff.fetchedAt>=REFRESH_MS)&&now>=c.nextTry){
  c.pending??=(async()=>{
   try{
    const raw=await (deps.fetchFeed??defaultFetch)(),events=parseForexFactory(raw,now);
    if(!events.length)throw Error('Empty calendar');
    c.ff={events,fetchedAt:now};
    try{mkdirSync(path.dirname(deps.cacheFile),{recursive:true});writeFileSync(deps.cacheFile+'.tmp',JSON.stringify({raw,fetchedAt:now}));renameSync(deps.cacheFile+'.tmp',deps.cacheFile);}catch{/* the in-memory copy still works */}
   }catch{c.nextTry=now+RETRY_MS;}
  })().finally(()=>{c.pending=null;});
  await c.pending;
 }
 let official:Event[]=[];
 try{official=await deps.official();}catch{/* Forex Factory also lists these releases */}
 return evaluateGate(now,c.ff,official);
}
