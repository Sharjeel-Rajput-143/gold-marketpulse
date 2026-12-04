import {analyze,compileRules,classify,type Rule,type RuleConfig} from './analysis';
import {mergeEvents} from './calendar';
import {emptyHealth,isDue,isStale,onFailure,onSuccess} from './health';
import {mergeNews,primaries} from './news';
import {runProvider} from './providers';
import {HttpError} from './security/url';
import {capped,store} from './storage';
import type {Event,News,ProviderHealth,Quote,Snapshot,SourceConfig,SourceStatus} from './types';

const KEEP_NEWS_MS=7*86400_000;
type LogEntry={t:string;level:'info'|'warn'|'error';source:string;msg:string};
type CalCache=Record<string,{at:string;events:Event[]}>;
type Quotes=Partial<Record<'BTC'|'GOLD',Quote>>;

export async function loadSources():Promise<SourceConfig[]>{return store().read<SourceConfig[]>('sources',[]);}
export const saveSources=(list:SourceConfig[])=>store().write('sources',list);
export async function loadRules():Promise<Rule[]>{return compileRules(await store().read<RuleConfig[]>('analysis-rules',[]));}
export async function log(level:LogEntry['level'],source:string,msg:string){
 await store().update<LogEntry[]>('logs',[],l=>capped([{t:new Date().toISOString(),level,source,msg:msg.slice(0,300)},...l],500));
}
export const readLogs=()=>store().read<LogEntry[]>('logs',[]);
export const readHealth=()=>store().read<Record<string,ProviderHealth>>('provider-health',{});
export const readManualEvents=()=>store().read<Event[]>('economic-events',[]);

let inflight:Promise<void>|undefined;
let lastCheck=0;

/**
 * Syncs every enabled source that is due (shared by all visitors: one upstream request per source per interval, and
 * concurrent callers share one run). `ids` + `force` is the admin manual sync, which bypasses the interval but never
 * touches disabled sources.
 */
export function syncDue(opts:{ids?:string[];force?:boolean}={}):Promise<void>{
 if(!opts.force&&Date.now()-lastCheck<5000)return inflight??Promise.resolve();
 if(inflight&&!opts.force)return inflight;
 const run=(async()=>{
  lastCheck=Date.now();
  const [sources,rules]=await Promise.all([loadSources(),loadRules()]);
  const health=await readHealth();
  const now=Date.now();
  const due=sources.filter(s=>s.enabled&&(!opts.ids||opts.ids.includes(s.id))&&(opts.force?true:isDue(health[s.id],now)));
  const results=await Promise.all(due.map(async s=>{
   const t=Date.now();
   if(s.requiresKey&&!process.env[s.requiresKey])return {s,skip:true as const};
   try{const r=await runProvider(s,rules,t);return {s,r,ms:Date.now()-t};}
   catch(e){return {s,err:e instanceof Error?e.message:String(e),http:e instanceof HttpError?e.status:null,ms:Date.now()-t};}
  }));
  if(!results.length)return;
  const incoming:News[]=[],quotes:Quotes={},cal:CalCache={};
  const logs:LogEntry[]=[];
  const h={...health};
  for(const x of results){
   const prev=h[x.s.id]??emptyHealth(x.s.id);
   if('skip' in x){h[x.s.id]={...prev,status:'needs-key',lastError:`${x.s.requiresKey} is not set`,lastAttempt:new Date(now).toISOString(),nextSync:new Date(now+x.s.intervalSec*1000).toISOString()};continue;}
   if('err' in x){
    h[x.s.id]=onFailure(prev,{error:x.err!,http:x.http!,ms:x.ms,now:Date.now(),intervalSec:x.s.intervalSec});
    logs.push({t:new Date().toISOString(),level:'error',source:x.s.id,msg:`${x.err}${h[x.s.id].status==='blocked'?' (blocked: next attempt in 6h)':''}`.slice(0,300)});
    continue;
   }
   h[x.s.id]=onSuccess(prev,{ms:x.ms,count:x.r.count,now:Date.now(),intervalSec:x.s.intervalSec,rateLimit:x.r.rateLimit});
   if(prev.consecutiveFails>0)logs.push({t:new Date().toISOString(),level:'info',source:x.s.id,msg:'recovered'});
   if(x.r.news)incoming.push(...x.r.news);
   if(x.r.quote)quotes[x.r.quote.asset]=x.r.quote;
   if(x.r.events)cal[x.s.id]={at:new Date().toISOString(),events:x.r.events};
  }
  const priority=Object.fromEntries(sources.map(s=>[s.id,s.priority]));
  const st=store();
  await Promise.all([
   st.write('provider-health',h),
   incoming.length?st.update<News[]>('news',[],cur=>mergeNews(cur.filter(n=>Date.now()-Date.parse(n.publishedAt)<KEEP_NEWS_MS),incoming,priority)):null,
   Object.keys(quotes).length?st.update<Quotes>('market-prices',{},cur=>({...cur,...quotes})):null,
   Object.keys(cal).length?st.update<CalCache>('calendar-cache',{},cur=>({...cur,...cal})):null,
   logs.length?st.update<LogEntry[]>('logs',[],l=>capped([...logs.reverse(),...l],500)):null,
  ]);
 })().finally(()=>{if(inflight===run)inflight=undefined;});
 inflight=run;return run;
}

/** Re-classifies every stored headline with the current rules (after an admin edits rules or weights). */
export async function reprocessNews():Promise<number>{
 const [rules,sources]=await Promise.all([loadRules(),loadSources()]);
 const by=Object.fromEntries(sources.map(s=>[s.id,s]));
 const priority=Object.fromEntries(sources.map(s=>[s.id,s.priority]));
 let n=0;
 await store().update<News[]>('news',[],cur=>{
  const redo=cur.map(i=>{const s=by[i.sourceId];n++;return {...i,...classify({title:i.title,summary:i.summary,sourceAsset:s?.asset??i.asset,official:s?.official},rules)};});
  return mergeNews([],redo.map(i=>({...i,clusterId:'',alsoReportedBy:[]})),priority);
 });
 return n;
}

export async function calendarEvents(now=Date.now()):Promise<Event[]>{
 const [sources,health,cache,manual]=await Promise.all([loadSources(),readHealth(),store().read<CalCache>('calendar-cache',{}),readManualEvents()]);
 const groups=sources.filter(s=>s.type==='calendar'&&s.enabled&&cache[s.id]).map(s=>({events:cache[s.id].events,stale:isStale(health[s.id],s.intervalSec,now)}));
 groups.push({events:manual,stale:false});
 return mergeEvents(groups,now);
}

export function statusOf(s:SourceConfig,h:ProviderHealth|undefined,now=Date.now()):SourceStatus['status']{
 if(!s.enabled)return 'disabled';
 if(s.requiresKey&&!process.env[s.requiresKey])return 'needs-key';
 return h?.status??'pending';
}

let snapCache:{at:number;value:Snapshot}|undefined;
/** Public snapshot. Error details are omitted here; the admin API exposes them. */
export async function getSnapshot():Promise<Snapshot>{
 if(snapCache&&Date.now()-snapCache.at<10_000)return snapCache.value;
 await syncDue();
 const now=Date.now();
 const [sources,health,news,quotes,events]=await Promise.all([loadSources(),readHealth(),store().read<News[]>('news',[]),store().read<Quotes>('market-prices',{}),calendarEvents(now)]);
 const q=(['BTC','GOLD'] as const).map(a=>quotes[a]??{asset:a,price:null,at:new Date(now).toISOString(),source:a==='BTC'?'CoinGecko':'Gold API',error:'Provider unavailable'});
 const value:Snapshot={
  at:new Date(now).toISOString(),
  news:primaries(news).slice(0,120).map(n=>({...n})),
  events:events.filter(e=>Date.parse(e.time)>now-86400_000).slice(0,60),
  quotes:q,
  signals:[analyze('BTC',news,now),analyze('GOLD',news,now)],
  sources:sources.map(s=>{const hh=health[s.id],status=statusOf(s,hh,now);return {id:s.id,name:s.name,ok:status==='healthy',status,count:hh?.lastCount??0,ms:hh?.lastMs??0,stale:s.enabled?isStale(hh,s.intervalSec,now):undefined};}),
  storage:{mode:store().mode},
 };
 snapCache={at:now,value};return value;
}
export const invalidateSnapshot=()=>{snapCache=undefined;};
