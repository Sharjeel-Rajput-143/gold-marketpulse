import {getAll,completed,freshness} from './strategies/data';
import {analyzeTimeframe} from './strategies/regime';
import {TF_MS} from './strategies/types';
import {getSnapshot} from './sync';
import {livePrices} from './prices';
import {store} from './storage';
import {selectiveDirection,spotObservation,advance,accuracy,VERSION,type RecordRow} from './gold-direction';
import {macroObservation,eventContext,outlook,recentRange,type Frame,type Macro,type MacroId} from './gold-outlook';
import {publicFred,priorContext} from './fred-public';
const IDS:MacroId[]=['DTWEXBGS','DFII10'];
let cache:{at:number;values:Macro[]}|undefined;
let pending:Promise<Macro[]>|undefined;
async function macro(){
 const key=process.env.FRED_API_KEY;
 if(cache&&Date.now()-cache.at<30*60_000)return cache.values;
 if(pending)return pending;
 pending=Promise.all(IDS.map(async id=>{
  if(key)try{
   const url=new URL('https://api.stlouisfed.org/fred/series/observations');
   url.search=new URLSearchParams({series_id:id,api_key:key,file_type:'json',sort_order:'desc',limit:'20'}).toString();
   const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
   if(r.ok){const m=macroObservation(id,await r.json(),Date.now());if(m&&!m.stale)return m;}
  }catch{/* public graph fallback */}
  const observations=await publicFred(id);
  return macroObservation(id,{observations},Date.now());
 })).then(rows=>{const values=rows.filter((x):x is Macro=>x!==null);cache={at:Date.now(),values};return values;}).finally(()=>{pending=undefined;});
 return pending;
}
async function computeGoldOutlook(){
 const started=Date.now();
 const [candles,snapshot,prices,context]=await Promise.all([getAll('GOLD',['M15','H1','H4']),getSnapshot().catch(()=>null),livePrices().catch(()=>null),macro()]);
 const now=Date.now();
 const frames:Frame[]=(['M15','H1','H4'] as const).map(tf=>{
  const set=candles.sets[tf],bars=completed(set?.bars??[]).filter(b=>b.timestamp+TF_MS[tf]<=now),last=bars.at(-1);
  return {tf,analysis:bars.length>=80?analyzeTimeframe(tf,bars):null,source:set?.source??null,closedAt:last?last.timestamp+TF_MS[tf]:null,stale:freshness(bars,tf,now).stale};
 });
 const spot=prices?.prices.GOLD,spotAge=spot?.providerAt?now-Date.parse(spot.providerAt):NaN;
 const spotFresh=!!spot&&spot.source==='Gold API XAU/USD spot'&&Number.isFinite(spotAge)&&spotAge>=0&&spotAge<=180_000;
 const sourceIds=['fed-fomc-calendar','bea-schedule','bls-calendar'];
 const snapshotAge=snapshot?now-Date.parse(snapshot.at):NaN;
 const coverage=Number.isFinite(snapshotAge)&&snapshotAge>=0&&snapshotAge<=120_000&&sourceIds.every(id=>snapshot?.sources.some(s=>s.id===id&&s.ok&&!s.stale));
 const rawNews=eventContext(snapshot?.events??[],coverage,now);
 const titles=rawNews.next.map(e=>e.title);
 const ids:('DFEDTARL'|'DFEDTARU'|'CPIAUCSL'|'PPIFIS')[]=[];
 if(titles.some(t=>/^FOMC Interest Rate Decision/i.test(t)))ids.push('DFEDTARL','DFEDTARU');
 if(titles.some(t=>/^Consumer Price Index for /i.test(t)))ids.push('CPIAUCSL');
 if(titles.some(t=>/^Producer Price Index for /i.test(t)))ids.push('PPIFIS');
 const series=Object.fromEntries(await Promise.all(ids.map(async id=>[id,await publicFred(id)] as const)));
 const news={...rawNews,next:rawNews.next.map(e=>({...e,priorContext:priorContext(e,series,now)}))};
 const set=candles.sets.M15;
 const range=set?recentRange(set.bars,set.source,now):null;
 const headline=snapshot?.signals.find(s=>s.asset==='GOLD')??null;
 const decision=selectiveDirection({frames,range,macro:context,headline,newsRisk:news.risk,spot:spotObservation(spot,now),now});
 const st=store();
 let history:RecordRow[]=[];
 let accuracyStorage:'local-json'|'memory'|'unavailable'=st.mode;
 try{history=await st.update<RecordRow[]>('gold-direction-history',[],old=>advance(old,decision,spotObservation(spot,now),now));}
 catch{accuracyStorage='unavailable';}
 const quality=accuracy(history);
 // No raw headlines, credentials or personal data in the diagnostic event.
 console.info(JSON.stringify({event:'gold-outlook',version:VERSION,durationMs:Date.now()-started,decision:decision.direction??'WAIT',reason:decision.reason,spotFresh:!!spotObservation(spot,now),calendarCoverage:coverage,frames:frames.map(f=>({tf:f.tf,stale:f.stale})),macroCount:context.length,historyStorage:accuracyStorage,resolved:quality.resolved}));
 return {decision,accuracy:quality,accuracyStorage,at:new Date(now).toISOString(),spot:spot??null,spotFresh,frames,range,macro:context,macroConfigured:!!process.env.FRED_API_KEY,news,headline,outlook:outlook({frames,headline,macro:context,news,spotFresh,range}),note:'Technical candles are PAXG gold-token reference data, not broker XAUUSD candles. Daily FRED data may be delayed. No probability or trade recommendation.'};
}

// Concurrent requests within a server instance share one computation. No cross-instance guarantee.
let outlookPending:ReturnType<typeof computeGoldOutlook>|undefined;
export function goldOutlook(){
 if(outlookPending)return outlookPending;
 outlookPending=computeGoldOutlook().finally(()=>{outlookPending=undefined;});
 return outlookPending;
}
