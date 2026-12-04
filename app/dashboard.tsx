'use client';
import SiteSidebar from './site-sidebar';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {dashboardPath,dashboardTab,legacyDashboardPath,type Tab} from '../lib/dashboard-routes';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {topNews} from '../lib/analysis';
import {DIR_LABEL,KIND_OPTIONS,describeAlert,eventTitle,newsOutlookTitle,outlookTitle,type AlertDir} from '../lib/alertinfo';
import {EVENT_WHY,explainTech,glance,nextImportant} from '../lib/summary';
import ThemeToggle from './theme-toggle';
import ToolbarIcon from './toolbar-icon';
import ReleaseMonitor from './release-monitor';
import './release-monitor.css';
import {play,setSoundEnabled,unlock,useSound,type Kind} from './sound';
import type {LivePrice,LivePrices} from '../lib/prices';
import type {Asset,Event,News,Quote,Snapshot,TechError,TechSignal,TechSnapshot,Timeframe} from '../lib/types';

type Alert={id:string;title:string;at:string;dir?:AlertDir;asset?:string};
const TIMEFRAMES:Timeframe[]=['5m','15m','30m','1h','4h','1d'];
const TF_LABEL:Record<Timeframe,string>={'5m':'5m','15m':'15m','30m':'30m','1h':'1H','4h':'4H','1d':'1D'};
// 15m flips are too noisy to alert on.
const ALERT_TFS:Timeframe[]=['1h','4h','1d'];
const fmt=(v:string)=>new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const money=(v:number)=>v.toLocaleString('en-US',{style:'currency',currency:'USD'});
const cls=(d?:string)=>d==='BULLISH'?'up':d==='BEARISH'?'down':'';
const ago=(v:string,now:number)=>{const m=Math.max(0,Math.round((now-Date.parse(v))/60000));return m<1?'just now':m<60?`${m}m ago`:m<1440?`${Math.floor(m/60)}h ago`:`${Math.floor(m/1440)}d ago`;};
const PAGE=20;
const NEWS_MS=30000;
const tags=(n:News)=>(['BTC','GOLD'] as const).map(a=>({a,d:n.sentiment[a].direction})).filter(t=>t.d!=='NEUTRAL');
const na=(v:string|number|null)=>v===null||v===undefined?'—':String(v);
const dhms=(ms:number)=>{const t=Math.max(0,Math.floor(ms/1000)),d=Math.floor(t/86400),h=Math.floor(t%86400/3600),m=Math.floor(t%3600/60),sec=t%60;return `${d?d+'d ':''}${h?String(h).padStart(h&&d?2:1,'0')+'h ':d?'00h ':''}${String(m).padStart(2,'0')}m ${String(sec).padStart(2,'0')}s`;};
const isOk=(i:TechSignal|TechError):i is TechSignal=>!('error' in i);

function Countdown({last,every}:{last:number;every:number}){
 const [t,setT]=useState(Date.now());
 useEffect(()=>{const i=setInterval(()=>setT(Date.now()),1000);return()=>clearInterval(i);},[]);
 return <>{last?`next refresh in ${Math.max(0,Math.ceil((last+every-t)/1000))}s`:'connecting…'}</>;
}
function Headlines({items,now,empty}:{items:News[];now:number;empty:string}){
 if(!items.length)return empty==='Loading…'?<Skeleton lines={3}/>:<p>{empty}</p>;
 return <>{items.map(n=><div className="item" key={n.id}><small>{now-Date.parse(n.publishedAt)<3600000&&<span className="newdot" title="Published in the last hour"/>}{n.asset==='BOTH'?'BTC · GOLD':n.asset} · {n.source} · {ago(n.publishedAt,now)} · <span className={'imp '+n.impact}>{n.impact}</span></small><a href={n.url} target="_blank" rel="noreferrer">{n.title} ↗</a></div>)}</>;
}
function EventCountdown({e,t}:{e:Event;t:number}){
 if(e.status==='postponed'||e.status==='cancelled')return <span className="down">{e.status.toUpperCase()}</span>;
 if(e.status==='released'||(e.timePrecision==='datetime'&&Date.parse(e.time)<=t))return <span className="muted">Released</span>;
 if(e.timePrecision==='date'){const d=Math.ceil((Date.parse(e.time)-t)/86400000);return <span className="muted">{d<=0?'Today':`In ${d} day${d===1?'':'s'}`}<small>time not published</small></span>;}
 return <strong className="countdown">{dhms(Date.parse(e.time)-t)}</strong>;
}
const TABS:[Tab,string,string][]=[['overview','Overview','Market overview'],['markets','Markets & signals','Markets & signals'],['news','News','News intelligence'],['calendar','Calendar','Economic calendar'],['alerts','Alerts','Alerts']];
const EVENT_LIMIT=8;
/** One shared 1-second timer drives every countdown in the table, so only this component re-renders each second. */
function CalendarTable({events,compact=false,onMore}:{events:Event[];compact?:boolean;onMore?:()=>void}){
 const [t,setT]=useState(Date.now()),[impact,setImpact]=useState('ALL'),[past,setPast]=useState(false),[limit,setLimit]=useState(compact?4:EVENT_LIMIT);
 useEffect(()=>{const i=setInterval(()=>setT(Date.now()),1000);return()=>clearInterval(i);},[]);
 const rows=useMemo(()=>events.filter(e=>(past||e.status==='postponed'||e.status==='cancelled'||(e.timePrecision==='date'?Date.parse(e.time)+86400000>t:Date.parse(e.time)>t))&&(impact==='ALL'||e.impact===impact)),[events,impact,past,t>>>12]);
 const nextId=rows.find(e=>e.status==='upcoming')?.id;
 return <article id="calendar">
  <div className="sectionhead"><div><h2>{compact?'Next events':'Economic calendar'}</h2>{!compact&&<p>Official calendars · PKT</p>}</div>
   {!compact&&<div className="filters"><select aria-label="Impact" value={impact} onChange={e=>{setImpact(e.target.value);setLimit(EVENT_LIMIT);}}><option value="ALL">All impact</option><option value="HIGH">High impact</option><option value="MEDIUM">Medium</option></select>
    <label className="check"><input type="checkbox" checked={past} onChange={e=>setPast(e.target.checked)}/> Show released</label></div>}</div>
  <div className="tablewrap"><table className="caltable stack"><thead><tr><th>Date &amp; time (PKT)</th><th>Countdown</th><th>Event</th><th>Impact</th>{!compact&&<><th>Previous</th><th>Forecast</th><th>Actual</th></>}</tr></thead>
   <tbody>{rows.slice(0,limit).map(e=><tr key={e.id} className={e.id===nextId?'next':e.status==='released'?'done':''}>
    <td className="nowrap" data-label="When (PKT)">{dayBadge(e,t)}{e.timePrecision==='date'?<>{new Date(e.time).toLocaleDateString('en-PK',{timeZone:'UTC',dateStyle:'medium'})}<small>time not published</small></>:<>{new Date(e.time).toLocaleDateString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium'})}<small>{new Date(e.time).toLocaleTimeString('en-PK',{timeZone:'Asia/Karachi',timeStyle:'short'})}</small></>}</td>
    <td className="nowrap" data-label="Countdown">{e.id===nextId&&<span className="badge next">NEXT</span>}<EventCountdown e={e} t={t}/></td>
    <td className="headline" data-label=""><a href={e.url||'#'} target="_blank" rel="noreferrer">{e.title}{e.url?' ↗':''}</a>{!compact&&EVENT_WHY[e.type]&&<details className="inline-details"><summary>Why it matters</summary><p>{EVENT_WHY[e.type]}</p></details>}
     <div className="badges"><span className="muted">{e.type.replace('_',' ')}</span><span className={'badge '+(e.verification==='unverified'?'':'both')}>{e.verification.replace('-',' ')}</span>{e.stale&&<span className="badge stale" title="Provider failed or has not refreshed recently; showing the last collected data.">STALE</span>}</div></td>
    <td data-label="Impact"><span className={'imp '+e.impact}>{e.impact}</span></td>
    {!compact&&<><td className="num" data-label="Previous">{na(e.previous)}</td><td className="num" data-label="Forecast" title={e.forecast===null?'Consensus forecast not available from free sources':undefined}>{na(e.forecast)}</td><td className="num" data-label="Actual">{na(e.actual)}</td></>}</tr>)}
    {!rows.length&&<tr><td colSpan={compact?4:7}>No matching events. Check data status or filters.</td></tr>}</tbody></table></div>
  {compact&&<div className="more"><button onClick={onMore}>View full calendar →</button></div>}
  {!compact&&rows.length>limit&&<div className="more"><button onClick={()=>setLimit(l=>l+EVENT_LIMIT)}>Show {Math.min(EVENT_LIMIT,rows.length-limit)} more</button><small>Showing {limit} of {rows.length}</small></div>}
  {!compact&&<p className="muted">— = unavailable or unverified.</p>}
 </article>;
}
const ALERT_LIMIT=8;
function AlertsTable({alerts,onClear,now,compact=false,onMore}:{alerts:Alert[];onClear:()=>void;now:number;compact?:boolean;onMore?:()=>void}){
 const [kind,setKind]=useState('ALL'),[limit,setLimit]=useState(compact?4:ALERT_LIMIT);
 const rows=useMemo(()=>alerts.map(a=>({a,i:describeAlert(a)})).filter(r=>kind==='ALL'||r.i.kind===kind),[alerts,kind]);
 return <article id="alerts">
  <div className="sectionhead"><div><h2>{compact?'Recent alerts':'Alerts'} ({alerts.length})</h2>{!compact&&<p>Saved on this device · Indicative bias only</p>}</div>
   {!compact&&<div className="filters"><select aria-label="Alert type" value={kind} onChange={e=>{setKind(e.target.value);setLimit(ALERT_LIMIT);}}><option value="ALL">All alerts</option>{KIND_OPTIONS.map(k=><option key={k[0]} value={k[0]}>{k[1]}</option>)}</select><button onClick={onClear} disabled={!alerts.length}>Clear all</button></div>}</div>
  <div className="tablewrap"><table className="alerttable stack"><thead><tr><th>When</th><th>Alert</th><th>Indicative bias</th><th>Time window</th><th>What it means</th></tr></thead>
   <tbody>{rows.slice(0,limit).map(({a,i})=><tr key={a.id}>
    <td className="nowrap" data-label="When" title={fmt(a.at)}>{ago(a.at,now)}<small>{fmt(a.at)}</small></td>
    <td className="nowrap" data-label="Alert"><span className={'badge kind-'+i.kind}>{i.kindLabel}</span>{i.asset&&<span className="badge asset">{i.asset==='BTC'?'Bitcoin':i.asset==='GOLD'?'Gold':i.asset}</span>}</td>
    <td className="nowrap" data-label="Indicative bias">{i.direction?<strong className={'move '+(i.direction==='UP'?'up':i.direction==='DOWN'?'down':'amber')}>{DIR_LABEL[i.direction]}</strong>:<span className="muted">—</span>}</td>
    <td className="nowrap" data-label="Time window">{i.window?<span className="badge tf">{i.window[0].toUpperCase()+i.window.slice(1)}</span>:<span className="muted">—</span>}</td>
    <td className="headline" data-label="">{i.text}</td></tr>)}
    {!rows.length&&<tr><td colSpan={5}>{alerts.length?'No alerts of this type.':'No alerts yet. Market changes and event reminders will appear here.'}</td></tr>}</tbody></table></div>
  {compact&&<div className="more"><button onClick={onMore}>View all alerts →</button></div>}
  {!compact&&rows.length>limit&&<div className="more"><button onClick={()=>setLimit(l=>l+ALERT_LIMIT)}>Show {Math.min(ALERT_LIMIT,rows.length-limit)} more</button><small>Showing {limit} of {rows.length}</small></div>}
 </article>;
}
function LiveAge({at}:{at:string}){
 const [t,setT]=useState(Date.now());
 useEffect(()=>{const i=setInterval(()=>setT(Date.now()),1000);return()=>clearInterval(i);},[]);
 const s=Math.max(0,Math.round((t-Date.parse(at))/1000));
 return <>{s<2?'just now':s<60?`${s}s ago`:`${Math.floor(s/60)}m ${s%60}s ago`}</>;
}
/** Price with a brief green/red flash on each change, 24h %, and the live source + age. Falls back to the slower snapshot quote. */
function PriceTag({live,fallback,failed}:{live?:LivePrice;fallback?:Quote;failed?:boolean}){
 const price=live?.price??fallback?.price??null,change=live?live.changePct24h:fallback?.changePct24h??null;
 const prev=useRef<number|null>(null),[dir,setDir]=useState('');
 useEffect(()=>{if(price!==null&&prev.current!==null&&price!==prev.current)setDir(price>prev.current?'up':'down');prev.current=price;},[price]);
 return <>
  <h2><span key={price??'none'} className={'px '+dir}>{price!==null?money(price):failed?'Unavailable':<span className="skeleton skel-price"/>}</span>{change!=null&&<span className={'chg '+(change>=0?'up':'down')}>{change>0?'+':''}{change}% 24h</span>}</h2>
  <small className={live?'live':''} title={live?.note}>{live?<><span className="livedot"/>LIVE · {live.source} · updated <LiveAge at={live.providerAt??live.at}/></>:failed?'Live price temporarily unavailable':'Waiting for live price…'}</small>
 </>;
}
function Skeleton({lines=3}:{lines?:number}){return <div className="skel-wrap" aria-busy="true" aria-label="Loading">{Array.from({length:lines},(_,i)=><div key={i} className="skeleton" style={{width:`${92-i*14}%`}}/>)}</div>;}
const pktDay=(ms:number)=>new Date(ms).toLocaleDateString('en-CA',{timeZone:'Asia/Karachi'});
const dayBadge=(e:Event,t:number)=>{if(e.timePrecision!=='datetime'||e.status!=='upcoming')return null;const d=pktDay(Date.parse(e.time));return d===pktDay(t)?<span className="badge day">TODAY</span>:d===pktDay(t+86400000)?<span className="badge day">TOMORROW</span>:null;};

/** Connection summary in plain words instead of raw counts. */
function StatusPill({data,lastRefresh,error}:{data:Snapshot|null;lastRefresh:number;error:string}){
 const active=data?.sources.filter(x=>x.status!=='disabled'&&x.status!=='needs-key')??[],ok=active.filter(x=>x.ok).length,bad=active.length-ok;
 const state=error?'bad':!data?'wait':bad===0?'good':ok>=active.length*0.6?'warn':'bad';
 const label=error?'Connection problem':!data?'Connecting…':bad===0?'All data sources live':`${bad} data source${bad===1?'':'s'} having trouble`;
 return <div className={'status pill '+state}><span className="dot"/><strong>{label}</strong>
  <span>{lastRefresh?<>News updated <LiveAge at={new Date(lastRefresh).toISOString()}/></>:'Fetching data…'}</span>
  <span title="Sources that responded on their last attempt. A failing source keeps showing its last data, flagged as stale.">{ok} of {active.length} sources working</span><a href="/admin">Details →</a></div>;
}
function ConfluenceBar({bull,bear,total}:{bull:number;bear:number;total:number}){
 const neutral=total-bull-bear,w=(n:number)=>`${(n/total)*100}%`;
 return <div className="confbar" role="img" aria-label={`${bull} bullish, ${neutral} neutral, ${bear} bearish of ${total} timeframes`}><span className="cb-up" style={{width:w(bull)}} title={`${bull} bullish`}/><span className="cb-flat" style={{width:w(neutral)}} title={`${neutral} neutral`}/><span className="cb-down" style={{width:w(bear)}} title={`${bear} bearish`}/></div>;
}
function Glance({data,tech,now}:{data:Snapshot|null;tech:TechSnapshot|null;now:number}){
 const next=data?nextImportant(data.events,now):undefined;
 return <article className="glance"><div className="sectionhead"><h2>Trend summary</h2><small>CURRENT CONTEXT</small></div>
  {(['BTC','GOLD'] as const).map(a=>{
   const techs=(tech?.items??[]).filter((i):i is TechSignal=>isOk(i)&&i.asset===a),g=glance(a,techs,data?.signals.find(x=>x.asset===a));
   return <div className="glancerow" key={a}><span className={'badge '+(a==='BTC'?'btc':'gold')}>{a==='BTC'?'Bitcoin':'Gold'}</span>
    <span className={'bias '+cls(g.bias??undefined)}>{g.bias?g.bias.charAt(0)+g.bias.slice(1).toLowerCase():'Waiting'}</span>
    <span>{g.sentence} {g.news}{g.counts.total>0&&<small> {g.counts.bull} bullish · {g.counts.bear} bearish · {g.counts.neutral} neutral of {g.counts.total} timeframes</small>}</span></div>;})}
  {next&&<div className="glancerow"><span className="badge both">Next big event</span><span className="bias">{next.timePrecision==='date'?'Soon':dhms(Date.parse(next.time)-now)}</span><span><b>{next.title}</b>{EVENT_WHY[next.type]&&<small> {EVENT_WHY[next.type]}</small>}</span></div>}
 </article>;
}
function NotifPanel({sound,onSound,onTest,notif,onNotif}:{sound:boolean;onSound:()=>void;onTest:()=>void;notif:string;onNotif:()=>void}){
 return <article className="notifpanel"><h2>Notification settings</h2>
  <div className="grid"><div><strong>Sound</strong><p>{sound?'On · New-alert sound.':'Off · Enable sound to hear alerts.'}</p><div className="rowbtns"><button onClick={onSound}>{sound?'Turn off':'Turn on'}</button><button onClick={onTest}>Test sound</button></div></div>
   <div><strong>Desktop notifications</strong><p>{notif==='granted'?'Enabled · Browser notifications.':notif==='denied'?'Blocked · Change browser permissions.':notif==='unsupported'?'Not supported in this browser.':'Off · Enable browser notifications.'}</p>{notif==='default'&&<button onClick={onNotif}>Enable</button>}</div></div>
  <p className="muted">Alerts require an open page; background tabs may lag.</p></article>;
}
function Sparkline({values}:{values:number[]}){
 if(values.length<2)return null;
 const min=Math.min(...values),max=Math.max(...values),span=max-min||1;
 const pts=values.map((v,i)=>`${(i/(values.length-1)*100).toFixed(2)},${(28-(v-min)/span*26).toFixed(2)}`).join(' ');
 const up=values[values.length-1]>=values[0];
 return <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="Recent closing prices"><polyline points={pts} fill="none" stroke={up?'var(--green)':'var(--red)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/></svg>;
}

export default function Dashboard(){
 const [data,setData]=useState<Snapshot|null>(null);
 const [tech,setTech]=useState<TechSnapshot|null>(null);
 const [live,setLive]=useState<LivePrices|null>(null);
 const [notif,setNotif]=useState<string>('default'),[important,setImportant]=useState(false);
 useEffect(()=>{setNotif('Notification' in window?Notification.permission:'unsupported');},[]);
 const [alerts,setAlerts]=useState<Alert[]>([]);
 const [error,setError]=useState('');
 const {enabled:sound}=useSound();
 const [filter,setFilter]=useState('ALL');
 const [source,setSource]=useState('ALL'),[query,setQuery]=useState(''),[limit,setLimit]=useState(PAGE);
 const [tf,setTf]=useState<Timeframe>('1h');
 const pathname=usePathname(),router=useRouter();
 const tab=dashboardTab(pathname);
 const setTab=useCallback((t:Tab)=>{router.push(dashboardPath(t));},[router]);
 // Old bookmarks such as /#markets still work. Only known dashboard hashes are migrated.
 useEffect(()=>{
  const migrate=()=>{
   const target=legacyDashboardPath(window.location.pathname,window.location.hash);
   if(target!==null)router.replace(target+window.location.search);
  };
  migrate();window.addEventListener('hashchange',migrate);
  return()=>window.removeEventListener('hashchange',migrate);
 },[pathname,router]);
 useEffect(()=>{window.scrollTo({top:0});},[pathname]);
 const [now,setNow]=useState(Date.now());
 const [busy,setBusy]=useState(false),[lastRefresh,setLastRefresh]=useState(0);
 const seen=useRef(new Set<string>()),initialized=useRef(false),running=useRef(false);
 const techDirs=useRef<Map<string,string>|null>(null),techRunning=useRef(false);

 /** Each kind of alert gets its own tone: news, bullish lean, bearish lean, risk/event. */
 const toneFor=(id:string,extra?:{dir?:AlertDir}):Kind=>id.startsWith('news:')?'news':extra?.dir==='UP'?'bull':extra?.dir==='DOWN'?'bear':'risk';
 function persistSeen(){try{localStorage.setItem('mp-seen',JSON.stringify([...seen.current].slice(-2000)));}catch{}}
 function notify(id:string,title:string,extra?:{dir?:AlertDir;asset?:string}){
  if(seen.current.has(id))return;
  seen.current.add(id);
  setAlerts(old=>[{id,title,at:new Date().toISOString(),...extra},...old].slice(0,100));
  persistSeen();play(toneFor(id,extra));
  if('Notification'in window&&Notification.permission==='granted')new Notification('MarketPulse',{body:title});
 }

 async function refresh(){
  if(running.current)return;
  running.current=true;setBusy(true);
  try{
   const r=await fetch('/api/snapshot');
   if(!r.ok)throw Error(`Request failed ${r.status}`);
   const s:Snapshot=await r.json();
   if(initialized.current){
    for(const n of s.news)if(Date.now()-Date.parse(n.publishedAt)<86400000&&(n.impact!=='LOW'||tags(n).length>0)){
     // only headlines that matter raise an alert; say which asset they push and which way
     const b=n.sentiment.BTC.score,g=n.sentiment.GOLD.score,pick=Math.abs(b)>=Math.abs(g)?'BTC':'GOLD',sc=pick==='BTC'?b:g;
     notify('news:'+n.id,n.title,{asset:n.asset==='BOTH'&&sc===0?'BTC · GOLD':sc===0?n.asset:pick,dir:sc>0?'UP':sc<0?'DOWN':'MIXED'});
    }
    for(const a of s.signals)if(a.direction!=='NEUTRAL')notify(`signal:${a.asset}:${a.direction}:${a.reasons.join('|')}`,newsOutlookTitle(a.asset,a.direction==='BULLISH'?'UP':'DOWN'),{asset:a.asset,dir:a.direction==='BULLISH'?'UP':'DOWN'});
   }else{for(const n of s.news)seen.current.add('news:'+n.id);initialized.current=true;}
   setData(s);setError('');setLastRefresh(Date.now());
   persistSeen();
   try{localStorage.setItem('mp-snapshot',JSON.stringify(s));}catch{}
  }catch(e){setError(String(e));}
  finally{running.current=false;setBusy(false);}
 }

 // Technical signals poll separately and only while the tab is visible: they are cheap, cached server-side, and only matter when looked at.
 const refreshTech=useCallback(async()=>{
  if(techRunning.current||document.hidden)return;
  techRunning.current=true;
  try{
   const r=await fetch('/api/technicals');
   if(!r.ok)throw Error(`Technicals request failed ${r.status}`);
   const t:TechSnapshot=await r.json();
   const dirs=new Map<string,string>();
   for(const i of t.items)if(isOk(i))dirs.set(`${i.asset}:${i.tf}`,i.direction);
   // First load only seeds directions, so opening the page never fires a burst of alerts.
   if(techDirs.current){
    for(const i of t.items)if(isOk(i)&&ALERT_TFS.includes(i.tf)){
     const before=techDirs.current.get(`${i.asset}:${i.tf}`);
     if(before&&before!==i.direction&&i.direction!=='NEUTRAL')notify(`tech:${i.asset}:${i.tf}:${i.direction}:${i.at.slice(0,13)}`,outlookTitle(i.asset,i.direction==='BULLISH'?'UP':'DOWN',i.tf),{asset:i.asset,dir:i.direction==='BULLISH'?'UP':'DOWN'});
    }
   }
   techDirs.current=dirs;setTech(t);
  }catch{}
  finally{techRunning.current=false;}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);

 // Live prices: cheap, cached server-side (3–10 s), polled every 5 s while the tab is visible.
 const refreshLive=useCallback(async()=>{
  if(document.hidden)return;
  try{const r=await fetch('/api/prices');if(r.ok)setLive(await r.json());}catch{/* keep the last price */}
 },[]);

 useEffect(()=>{
  try{
   seen.current=new Set(JSON.parse(localStorage.getItem('mp-seen')||'[]'));
   setAlerts(JSON.parse(localStorage.getItem('mp-alerts')||'[]'));
   const s=localStorage.getItem('mp-snapshot');
   if(s){setData(JSON.parse(s));initialized.current=true;}
  }catch{}
  void refresh();void refreshTech();void refreshLive();
  const poll=setInterval(refresh,NEWS_MS),techPoll=setInterval(refreshTech,60000),livePoll=setInterval(refreshLive,5000);
  // 15s is plenty for minute-granularity countdowns and avoids re-rendering the whole page every second.
  const clock=setInterval(()=>setNow(Date.now()),15000);
  const onVisible=()=>{if(!document.hidden){void refreshTech();void refreshLive();}};
  document.addEventListener('visibilitychange',onVisible);
  return()=>{clearInterval(poll);clearInterval(techPoll);clearInterval(livePoll);clearInterval(clock);document.removeEventListener('visibilitychange',onVisible);};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 useEffect(()=>{try{localStorage.setItem('mp-alerts',JSON.stringify(alerts));}catch{}},[alerts]);
 useEffect(()=>{
  for(const e of data?.events??[]){
   if(e.status!=='upcoming'||e.timePrecision!=='datetime'||e.stale||e.verification==='unverified')continue;
   const min=(Date.parse(e.time)-now)/60000;
   if(e.impact==='HIGH'&&min>0)for(const threshold of [5,15,30,60])if(min<=threshold&&min>threshold-2){notify(`event:${e.id}:${threshold}`,eventTitle(e.title,Math.ceil(min)),{dir:'MIXED'});break;}
  }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[now,data]);

 async function enableNotifications(){if(!('Notification' in window))return;try{setNotif(await Notification.requestPermission());}catch{}}
 async function testSound(){await unlock();play('test');}
 function toggleSound(){setSoundEnabled(!sound);}

 const top=useMemo(()=>data?topNews(data.news,5,now):[],[data,now]);
 const sources=useMemo(()=>[...new Set(data?.news.map(n=>n.source)??[])].sort(),[data]);
 const filtered=useMemo(()=>{const q=query.trim().toLowerCase();return data?.news.filter(n=>(filter==='ALL'||n.asset===filter||n.asset==='BOTH')&&(source==='ALL'||n.source===source)&&(!important||n.impact!=='LOW')&&(!q||n.title.toLowerCase().includes(q)))??[];},[data,filter,source,query,important]);
 const news=filtered.slice(0,limit);
 const techFor=(asset:Asset,t:Timeframe)=>tech?.items.find(i=>i.asset===asset&&i.tf===t);

const topArticle=(n:number)=><article className="topcard"><div className="sectionhead"><h2>Top stories</h2><small>RECENCY + IMPACT</small></div>
    <Headlines items={top.slice(0,n)} now={now} empty={data?'No standout headlines in the last 24h.':'Loading…'}/></article>;
 // "Latest" excludes whatever is already shown under "Top news", so no headline is listed twice.
 const topLatest=(n:number)=>{const shown=new Set(top.slice(0,n).map(x=>x.id)),fresh=(data?.news??[]).filter(x=>!shown.has(x.id)).slice(0,n);
  return <section className="two topnews" id="topnews">{topArticle(n)}
   <article><div className="sectionhead"><h2>Latest stories</h2><small className="live"><span className="livedot"/>LIVE · <Countdown last={lastRefresh} every={NEWS_MS}/></small></div>
    <Headlines items={fresh} now={now} empty={data?'No news yet.':'Loading…'}/><div className="more"><button onClick={()=>setTab('news')}>View all news →</button></div></article></section>;};
 return <div className="shell"><SiteSidebar alertCount={alerts.length}/>
 <main id="overview">
  <header><div><small>MARKET INTELLIGENCE · PKT</small><h1>{TABS.find(t=>t[0]===tab)![2]}</h1><p>{{overview:'Prices, trends and the next market event.',markets:'Compare trend and momentum by timeframe.',news:'Headlines and their potential market impact.',calendar:'Release times, forecasts and actuals.',alerts:'Market changes and upcoming-event reminders.'}[tab]}</p></div>
   <div className="actions icon-toolbar" role="group" aria-label="Dashboard controls"><ThemeToggle/>
    <button type="button" className="icon-control" onClick={toggleSound} aria-pressed={sound} aria-label={sound?'Mute alert sounds':'Enable alert sounds'} title={sound?'Mute alert sounds':'Enable alert sounds'}><ToolbarIcon name={sound?'volume':'mute'}/></button>
    {notif!=='unsupported'&&<button type="button" className="icon-control" onClick={enableNotifications} disabled={notif==='denied'||notif==='granted'} aria-label={notif==='granted'?'Desktop alerts enabled':notif==='denied'?'Desktop alerts blocked in browser settings':'Enable desktop alerts'} title={notif==='granted'?'Desktop alerts enabled':notif==='denied'?'Desktop alerts blocked in browser settings':'Enable desktop alerts'} data-active={notif==='granted'}><ToolbarIcon name={notif==='granted'?'bell':'bell-off'}/></button>}
    <button type="button" className="icon-control" onClick={()=>{void refresh();void refreshTech();}} disabled={busy} aria-busy={busy} aria-label={busy?'Refreshing data':'Refresh data'} title={busy?'Refreshing data':'Refresh data'}><ToolbarIcon name="refresh"/></button></div></header>
  <StatusPill data={data} lastRefresh={lastRefresh} error={error}/>
  {error&&<p className="warning">Connection failed · Cached data only.</p>}


  {tab==='overview'&&<>
   <div className="start-grid" aria-label="Explore market intelligence"><Link className="start-tile" href="/gold-outlook"><strong>Gold outlook <span aria-hidden>↗</span></strong><small>Direction · Confirmation · Accuracy</small></Link><Link className="start-tile" href="/calendar"><strong>Next economic news <span aria-hidden>↗</span></strong><small>Countdown · Release values</small></Link><Link className="start-tile" href="/sessions/asian"><strong>Asian session <span aria-hidden>↗</span></strong><small>Opening range · Key levels</small></Link><Link className="start-tile" href="/sessions/new-york"><strong>New York session <span aria-hidden>↗</span></strong><small>US news · Session levels</small></Link></div>
   <section className="two">{(['BTC','GOLD'] as const).map(asset=>{
    const q=data?.quotes.find(q=>q.asset===asset),s=data?.signals.find(s=>s.asset===asset);
    return <article key={asset} className="mini">
     <small>{asset==='BTC'?'₿ BITCOIN / USD':'◆ GOLD / USD'}</small>
     <PriceTag live={live?.prices[asset]} fallback={q} failed={!!live?.errors[asset]}/>
     <div className="matrix" aria-label="Technical signal by timeframe (click for details)" title="Click a timeframe for full analysis">{TIMEFRAMES.map(t=>{const i=techFor(asset,t);const ok=i&&isOk(i);return <button key={t} className={'chip '+(ok?cls(i.direction):'')} onClick={()=>{setTf(t);setTab('markets');}}><small>{TF_LABEL[t]}</small>{ok?i.direction:'—'}</button>;})}</div>
     <p className={cls(s?.direction)}>Headline signal: {s?.direction??'WAITING'} · {s?.strength??0}/100 <span className="muted">({s?.itemsUsed??0} stories)</span></p>
    </article>;})}</section>
   <Glance data={data} tech={tech} now={now}/>
   <CalendarTable compact events={data?.events??[]} onMore={()=>setTab('calendar')}/>
   {topLatest(3)}
   <details className="fold-card"><summary>Recent alerts ({alerts.length})</summary><AlertsTable compact alerts={alerts} onClear={()=>setAlerts([])} now={now} onMore={()=>setTab('alerts')}/></details>
  </>}

  {tab==='markets'&&<>
  <div className="tfbar" role="tablist" aria-label="Timeframe"><small>TIMEFRAME</small>{TIMEFRAMES.map(t=><button key={t} role="tab" aria-selected={tf===t} className={tf===t?'active':''} onClick={()=>setTf(t)}>{TF_LABEL[t]}</button>)}</div>

  <section className="two" id="signals">{(['BTC','GOLD'] as const).map(asset=>{
   const q=data?.quotes.find(q=>q.asset===asset),s=data?.signals.find(s=>s.asset===asset),cur=techFor(asset,tf);
   const all=TIMEFRAMES.map(t=>techFor(asset,t)).filter((i):i is TechSignal=>!!i&&isOk(i));
   const bull=all.filter(i=>i.direction==='BULLISH').length,bear=all.filter(i=>i.direction==='BEARISH').length;
   return <article key={asset}>
    <small>{asset==='BTC'?'₿ BITCOIN / USD':'◆ GOLD / USD'}</small>
    <PriceTag live={live?.prices[asset]} fallback={q} failed={!!live?.errors[asset]}/>
    <small>Reference price · Not broker quotes</small>

    <div className="techhead"><strong>Technical · {TF_LABEL[tf]}</strong>
     {cur&&isOk(cur)?<div className={'signal '+cls(cur.direction)}>{cur.direction} <span>{cur.score>0?'+':''}{cur.score}/3 · RSI {cur.rsi?.toFixed(0)??'–'}</span></div>:<div className="signal">{cur?'UNAVAILABLE':'LOADING'}</div>}
    </div>
    {cur&&isOk(cur)&&<><Sparkline values={cur.closes}/><p className="plain">{explainTech(cur)}</p><details><summary>Technical reasoning ({cur.provider}{asset==='GOLD'?' · PAXG gold proxy':''})</summary>{cur.notes.map((n,i)=><p key={i+n}>{n}</p>)}</details></>}

    <div className="matrix" aria-label="All timeframes">{TIMEFRAMES.map(t=>{const i=techFor(asset,t);const ok=i&&isOk(i);return <button key={t} className={'chip '+(ok?cls(i.direction):'')+(tf===t?' active':'')} onClick={()=>setTf(t)}><small>{TF_LABEL[t]}</small>{ok?i.direction:'—'}</button>;})}</div>
    {all.length>0&&<><ConfluenceBar bull={bull} bear={bear} total={all.length}/><p title="Confluence = how many timeframes agree. More agreement means a clearer picture.">Timeframes agreeing: {bull} bullish · {bear} bearish · {all.length-bull-bear} neutral of {all.length}</p></>}

    <div className={'signal '+cls(s?.direction)}>News: {s?.direction??'WAITING'} <span>{s?.strength??0}/100 headline score</span></div>
    <meter min="0" max="100" value={s?.strength??0}/>
    <details><summary>News reasoning</summary>{s?.reasons.length?s.reasons.map((r,i)=><p key={i+r}>{r}</p>):<p>No qualifying headline evidence.</p>}</details>
   </article>;})}</section>
  <details className="help"><summary>How to read the indicators</summary>
   <dl><dt>Timeframe (5m … 1D)</dt><dd>The length of each chart candle. Short ones (5m–30m) show quick moves; longer ones (1H–1D) show the bigger trend. When they disagree, the picture is mixed.</dd>
    <dt>Bullish / Bearish / Neutral</dt><dd>Which way the rules lean: up, down, or no clear direction. It describes recent movement. It does not predict what happens next.</dd>
    <dt>EMA (moving average)</dt><dd>The average price over recent candles. A short average above a longer one is an uptrend; below is a downtrend.</dd>
    <dt>RSI</dt><dd>A 0–100 momentum gauge. Above 55 buyers are stronger, below 45 sellers are stronger. Above 70 or below 30 the move may be stretched.</dd>
    <dt>MACD</dt><dd>Compares two averages to show whether momentum is building up or fading.</dd>
    <dt>Timeframes agreeing</dt><dd>The coloured bar shows how many of the six timeframes are bullish (green), neutral (grey) or bearish (red).</dd>
    <dt>Headline score (0–100)</dt><dd>How strongly the last 24 hours of news lean one way. Repeats of the same story count once. It is not a probability.</dd></dl>
   <p>Unvalidated signals · Reference prices only.</p></details>

  </>}

  {tab==='news'&&<>
   {topArticle(5)}
  <article id="news">
   <div className="sectionhead"><div><h2>All headlines <small className="live"><span className="livedot"/>LIVE · <Countdown last={lastRefresh} every={NEWS_MS}/></small></h2><p>{data?`${filtered.length} headline${filtered.length===1?'':'s'}`:'Loading…'}{filtered.length!==(data?.news.length??0)?` of ${data?.news.length}`:''} · Impact tags are estimates</p></div>
    <div className="filters">
     <input type="search" placeholder="Search headlines…" aria-label="Search headlines" value={query} onChange={e=>{setQuery(e.target.value);setLimit(PAGE);}}/>
     <select aria-label="Asset" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(PAGE);}}><option value="ALL">All assets</option><option value="BTC">BTC</option><option value="GOLD">Gold</option></select>
     <label className="check"><input type="checkbox" checked={important} onChange={e=>{setImportant(e.target.checked);setLimit(PAGE);}}/> Important only</label>
     <select aria-label="Source" value={source} onChange={e=>{setSource(e.target.value);setLimit(PAGE);}}><option value="ALL">All sources</option>{sources.map(x=><option key={x}>{x}</option>)}</select>
    </div></div>
   <div className="tablewrap"><table className="newstable stack"><thead><tr><th>Time</th><th>Asset</th><th>Headline</th><th>Source</th><th title="How likely the headline is to matter to the market">Impact</th><th title="▲ bullish / ▼ bearish effect on that asset, from the rule engine">Signal</th></tr></thead>
    <tbody>{news.map(n=>{const t=tags(n),fresh=now-Date.parse(n.publishedAt)<3600000;return <tr key={n.id}>
     <td className="nowrap" data-label="Time" title={fmt(n.publishedAt)}>{fresh&&<span className="newdot" title="Published in the last hour"/>}{ago(n.publishedAt,now)}<small>{fmt(n.publishedAt)}</small></td>
     <td data-label="Asset"><span className={'badge '+n.asset.toLowerCase()}>{n.asset==='BOTH'?'BTC · GOLD':n.asset}</span></td>
     <td className="headline" data-label=""><a href={n.url} target="_blank" rel="noreferrer">{n.title} ↗</a>{n.alsoReportedBy.length>0&&<small>Also reported by {n.alsoReportedBy.slice(0,3).join(', ')}{n.alsoReportedBy.length>3?` +${n.alsoReportedBy.length-3}`:''}</small>}<details><summary>Why this signal? · {n.category}</summary>{n.summary&&<p>{n.summary}</p>}<p>{n.explanation}</p></details></td>
     <td className="nowrap" data-label="Source">{n.source}</td>
     <td className="nowrap" data-label="Impact"><span className={'imp '+n.impact}>{n.impact}</span></td>
     <td className="nowrap" data-label="Signal">{t.length?t.map(x=><span key={x.a} className={'tag '+(x.d==='BULLISH'?'up':'down')}>{x.a} {x.d==='BULLISH'?'▲':'▼'}</span>):<span className="muted">—</span>}</td></tr>;})}
     {!news.length&&<tr><td colSpan={6}>{data?<>No headlines match your filters. <button onClick={()=>{setQuery('');setFilter('ALL');setSource('ALL');setImportant(false);}}>Clear filters</button></>:<Skeleton lines={4}/>}</td></tr>}</tbody></table></div>
   {filtered.length>limit&&<div className="more"><button onClick={()=>setLimit(l=>l+PAGE)}>Show {Math.min(PAGE,filtered.length-limit)} more</button><small>Showing {limit} of {filtered.length}</small></div>}
  </article>
  </>}

  {tab==='calendar'&&<><CalendarTable events={data?.events??[]}/><ReleaseMonitor tech={tech}/></>}
  {tab==='alerts'&&<><AlertsTable alerts={alerts} onClear={()=>{if(window.confirm('Clear alert history on this device?'))setAlerts([]);}} now={now}/><NotifPanel sound={sound} onSound={toggleSound} onTest={testSound} notif={notif} onNotif={enableNotifications}/></>}

  <footer>Research only · BTC/USDT and PAXG proxy candles · Not broker quotes · Unvalidated signals.</footer>
 </main></div>;
}
