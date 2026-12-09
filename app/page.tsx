'use client';
import NqDesk from './nq/desk';
import GoldAnalysisPanel from './gold/analysis-panel';
import MarketCards from './market-cards';
import MarketReference from './market-reference';
import PolymarketIntelligence from './polymarket-intelligence';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {topNews} from '../lib/analysis';
import {eventBrief,newsBrief,type Brief,type LiveMap} from '../lib/brief';
import {DIR_LABEL,KIND_OPTIONS,describeAlert,eventTitle,newsOutlookTitle,outlookTitle,type AlertDir} from '../lib/alertinfo';
import {EVENT_WHY,explainTech,glance,nextImportant} from '../lib/summary';
import ThemeToggle from './theme-toggle';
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
function BriefBox({brief}:{brief:Brief}){
 return <details className="brief"><summary>📊 {brief.title}</summary><dl>{brief.rows.map(r=><div key={r.label}><dt>{r.label}</dt><dd>{r.text}</dd></div>)}</dl></details>;
}
function Headlines({items,now,empty,techs,liveMap}:{items:News[];now:number;empty:string;techs:TechSignal[];liveMap:LiveMap}){
 if(!items.length)return empty==='Loading…'?<Skeleton lines={3}/>:<p>{empty}</p>;
 return <>{items.map(n=><div className="item" key={n.id}><small>{now-Date.parse(n.publishedAt)<3600000&&<span className="newdot" title="Published in the last hour"/>}{n.asset==='BOTH'?'BTC · GOLD':n.asset} · {n.source} · {ago(n.publishedAt,now)} · <span className={'imp '+n.impact}>{n.impact}</span></small><a href={n.url} target="_blank" rel="noreferrer">{n.title} ↗</a><BriefBox brief={newsBrief(n,techs,liveMap)}/></div>)}</>;
}
function EventCountdown({e,t}:{e:Event;t:number}){
 if(e.status==='postponed'||e.status==='cancelled')return <span className="down">{e.status.toUpperCase()}</span>;
 if(e.status==='released'||(e.timePrecision==='datetime'&&Date.parse(e.time)<=t))return <span className="muted">Released</span>;
 if(e.timePrecision==='date'){const d=Math.ceil((Date.parse(e.time)-t)/86400000);return <span className="muted">{d<=0?'Today':`In ${d} day${d===1?'':'s'}`}<small>time not published</small></span>;}
 return <strong className="countdown">{dhms(Date.parse(e.time)-t)}</strong>;
}
function shortMacroName(e:Event){
 const title=e.title, s=title.toLowerCase(), core=/\bcore\b/.test(s)?'Core ':'';
 const period=/\b(yoy|y\/y|year.over.year)\b/i.test(title)?' YoY':/\b(mom|m\/m|month.over.month)\b/i.test(title)?' MoM':'';
 if(/fomc|federal open market committee|fed rate decision|federal reserve interest rate|fed interest rate|federal funds rate/i.test(title)){
  return /economic projections/i.test(title)?'FOMC Projections':/statement/i.test(title)?'FOMC Statement':/minutes/i.test(title)?'FOMC Minutes':/press conference/i.test(title)?'FOMC Press Conference':'FOMC';
 }
 if(/consumer price|\bcpi\b/i.test(title))return core+'CPI'+period;
 if(/producer price|\bppi\b/i.test(title))return core+'PPI'+period;
 if(/non.?farm|nonfarm|\bnfp\b/i.test(title))return 'NFP';
 if(/personal consumption expenditures|\bpce\b/i.test(title))return core+'PCE'+period;
 if(/gross domestic product|\bgdp\b/i.test(title))return 'GDP';
 if(/jobless claims|unemployment insurance claims/i.test(title))return /continuing/i.test(title)?'Continuing Claims':'Jobless Claims';
 if(/unemployment rate/i.test(title))return 'Unemployment Rate';
 if(/retail sales/i.test(title))return 'Retail Sales';
 return title;
}
function UpcomingMacroNews({events,loading,techs,liveMap}:{events:Event[];loading:boolean;techs:TechSignal[];liveMap:LiveMap}){
 const [t,setT]=useState(Date.now());
 useEffect(()=>{const timer=setInterval(()=>setT(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const [ff,setFF]=useState<Event[]>([]),[ffError,setFFError]=useState(false);
 useEffect(()=>{let active=true;async function load(){try{const r=await fetch('/api/forexfactory');if(!r.ok)throw new Error('Calendar unavailable');const j=await r.json();if(!Array.isArray(j.events))throw new Error('Invalid calendar');if(active){setFF(j.events);setFFError(false);}}catch{if(active)setFFError(true);}}void load();const timer=setInterval(()=>void load(),900000);return()=>{active=false;clearInterval(timer);};},[]);
 const [currency,setCurrency]=useState('ALL'),[impactFilter,setImpactFilter]=useState('HIGH');
 const forexPairs=['EUR/USD','GBP/USD','USD/JPY','USD/CAD','AUD/USD','NZD/USD','USD/CHF','EUR/GBP','EUR/JPY','EUR/CAD','EUR/AUD','EUR/NZD','EUR/CHF','GBP/JPY','GBP/CAD','GBP/AUD','GBP/NZD','GBP/CHF','AUD/JPY','AUD/CAD','AUD/NZD','AUD/CHF','NZD/JPY','NZD/CAD','NZD/CHF','CAD/JPY','CAD/CHF','CHF/JPY','USD/CNH'];
 const pairs:Record<string,string[]>=Object.fromEntries(['USD','EUR','GBP','JPY','CAD','AUD','NZD','CHF','CNY'].map(c=>[c,[...forexPairs.filter(p=>p.split('/').includes(c==='CNY'?'CNH':c)),...(c==='USD'?['XAU/USD','BTC/USD']:[])]]));
 const [pairFilter,setPairFilter]=useState('ALL');
 const currencies:Record<string,string>={USD:'🇺🇸 $',EUR:'🇪🇺 €',GBP:'🇬🇧 £',JPY:'🇯🇵 ¥',CAD:'🇨🇦 C$',AUD:'🇦🇺 A$',NZD:'🇳🇿 NZ$',CHF:'🇨🇭 Fr',CNY:'🇨🇳 ¥'};
 const scheduled=(e:Event)=>e.status==='upcoming'&&e.timePrecision==='datetime'&&Number.isFinite(Date.parse(e.time))&&Date.parse(e.time)>t;
 const combined=[...ff.filter(scheduled),...events.filter(scheduled).filter(e=>!ff.some(f=>scheduled(f)&&f.currency===e.currency&&shortMacroName(f)===shortMacroName(e)&&Math.abs(Date.parse(f.time)-Date.parse(e.time))<60000))];
 const visible=combined.filter(e=>(currency==='ALL'||e.currency===currency)&&(impactFilter==='ALL'||e.impact===impactFilter)&&(pairFilter==='ALL'||(pairs[e.currency]??[]).includes(pairFilter))).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
 const currentYear=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Karachi',year:'numeric'}).format(t));
 const yearOf=(e:Event)=>Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Karachi',year:'numeric'}).format(Date.parse(e.time)));
 const yearRows=visible.filter(e=>yearOf(e)===currentYear);
 const next=yearRows[0];
 return <article className="topcard" id="upcoming-macro-news">
 <div className="sectionhead"><div><h2>🌐 Upcoming economic events</h2><p>Forex Factory + existing calendar · PKT · live countdowns</p></div><span className="badge">{yearRows.length} scheduled</span></div>
 <div className="currency-picker">{['ALL',...Object.keys(currencies)].map(c=><button key={c} aria-pressed={currency===c} onClick={()=>setCurrency(c)} style={{border:currency===c?'2px solid #b58b38':'1px solid rgba(128,128,128,.4)',borderRadius:8,padding:'8px 12px',fontWeight:currency===c?700:400}}>{c==='ALL'?'🌐 All':currencies[c]+' '+c}</button>)}</div>
 <div className="filters"><select aria-label="Currency pair" value={pairFilter} onChange={e=>setPairFilter(e.target.value)}><option value="ALL">All currency pairs</option>{[...forexPairs,'XAU/USD','BTC/USD'].map(p=><option key={p} value={p}>{p}</option>)}</select><select aria-label="Impact" value={impactFilter} onChange={e=>setImpactFilter(e.target.value)}><option value="HIGH">🔴 High impact</option><option value="ALL">All available impacts</option></select><small>Earliest first · Pakistan time</small></div>
 {ffError&&<p role="status">Forex Factory unavailable; showing available calendar data.</p>}
 <div className="macro-grid">
 {yearRows.map(e=><section className="macro-card" key={e.id} style={{border:e.id===next?.id?'2px solid #b58b38':'1px solid rgba(128,128,128,.35)',borderRadius:12,padding:16,minWidth:0,display:'flex',flexDirection:'column',gap:10}}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:6}}><strong style={{fontSize:16}}>{currencies[e.currency]??'🌐'} {e.currency}</strong><span className={'imp '+e.impact}>{e.impact==='HIGH'?'🔴':e.impact==='MEDIUM'?'🟠':'⚪'} {e.impact}</span></div>
 <h3 style={{margin:0,fontSize:20,overflowWrap:'anywhere'}} title={e.title}>{e.url?<a href={e.url} target="_blank" rel="noreferrer">{shortMacroName(e)} ↗</a>:shortMacroName(e)}</h3>
 <div style={{fontSize:14}}>{dayBadge(e,t)} {e.id===next?.id&&<span className="badge next">NEXT</span>} 🗓 {fmt(e.time)} PKT</div>
 <div style={{fontSize:23,fontWeight:700,fontVariantNumeric:'tabular-nums'}}>⏱ <EventCountdown e={e} t={t}/></div>
 <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,borderTop:'1px solid rgba(128,128,128,.25)',paddingTop:10}}><div><small>Previous</small><div><strong>{na(e.previous)}</strong></div></div><div><small>Forecast</small><div><strong>{na(e.forecast)}</strong></div></div></div>
 <div className="badges">{(pairs[e.currency]??[]).map(pair=><span className="badge" key={pair}>{pair==='XAU/USD'?'🥇 ':pair==='BTC/USD'?'₿ ':''}{pair}</span>)}</div>
 <small>{e.sourceIds.includes('forexfactory')?'Forex Factory':'Calendar'}{e.stale?' · STALE':''}</small>
 <BriefBox brief={eventBrief(e,techs,liveMap,t)}/>
 </section>)}
 </div>
 {!yearRows.length&&<p role="status">{loading?'Loading scheduled events…':'No upcoming timed releases match these filters.'}</p>}
 <p className="muted">Only upcoming events with a published release time are shown. Related pairs indicate exposure, not direction.</p><a href="#calendar">View full economic calendar →</a>
 </article>;
}
type Tab='overview'|'markets'|'news'|'calendar'|'settings'|'nq'|'gold';
const TABS:[Tab,string,string][]=[['overview','Overview','Market overview'],['markets','Markets & signals','Markets & signals'],['news','News','News intelligence'],['calendar','Calendar','Economic calendar'],['nq','NQ Trading Desk','NQ Trading Desk'],['gold','Gold Trading Desk','Gold Trading Desk'],['settings','Settings','Settings']];
const EVENT_LIMIT=8;
/** One shared 1-second timer drives every countdown in the table, so only this component re-renders each second. */
function CalendarTable({events,compact=false,onMore}:{events:Event[];compact?:boolean;onMore?:()=>void}){
 const [t,setT]=useState(Date.now()),[impact,setImpact]=useState('ALL'),[past,setPast]=useState(false),[limit,setLimit]=useState(compact?4:EVENT_LIMIT);
 useEffect(()=>{const i=setInterval(()=>setT(Date.now()),1000);return()=>clearInterval(i);},[]);
 const rows=useMemo(()=>events.filter(e=>Number.isFinite(Date.parse(e.time))&&new Intl.DateTimeFormat('en',{timeZone:'Asia/Karachi',year:'numeric'}).format(Date.parse(e.time))===new Intl.DateTimeFormat('en',{timeZone:'Asia/Karachi',year:'numeric'}).format(t)&&(past||e.status==='postponed'||e.status==='cancelled'||(e.timePrecision==='date'?Date.parse(e.time)+86400000>t:Date.parse(e.time)>t))&&(impact==='ALL'||e.impact===impact)),[events,impact,past,t>>>12]);
 const nextId=rows.find(e=>e.status==='upcoming')?.id;
 return <article id="calendar">
  <div className="sectionhead"><div><h2>{compact?'Next events':'Economic calendar'}</h2>{!compact&&<p>Official Fed, BEA and FRED sources plus verified manual records · all times PKT · unknown values are never estimated</p>}</div>
   {!compact&&<div className="filters"><select aria-label="Impact" value={impact} onChange={e=>{setImpact(e.target.value);setLimit(EVENT_LIMIT);}}><option value="ALL">All impact</option><option value="HIGH">High impact</option><option value="MEDIUM">Medium</option></select>
    <label className="check"><input type="checkbox" checked={past} onChange={e=>setPast(e.target.checked)}/> Show released</label></div>}</div>
  <div className="tablewrap"><table className="caltable stack"><thead><tr><th>Date &amp; time (PKT)</th><th>Countdown</th><th>Event</th><th>Impact</th>{!compact&&<><th>Previous</th><th>Forecast</th><th>Actual</th></>}</tr></thead>
   <tbody>{rows.slice(0,limit).map(e=><tr key={e.id} className={e.id===nextId?'next':e.status==='released'?'done':''}>
    <td className="nowrap" data-label="When (PKT)">{dayBadge(e,t)}{e.timePrecision==='date'?<>{new Date(e.time).toLocaleDateString('en-PK',{timeZone:'UTC',dateStyle:'medium'})}<small>time not published</small></>:<>{new Date(e.time).toLocaleDateString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium'})}<small>{new Date(e.time).toLocaleTimeString('en-PK',{timeZone:'Asia/Karachi',timeStyle:'short'})}</small></>}</td>
    <td className="nowrap" data-label="Countdown">{e.id===nextId&&<span className="badge next">NEXT</span>}<EventCountdown e={e} t={t}/></td>
    <td className="headline" data-label=""><a href={e.url||'#'} target="_blank" rel="noreferrer">{e.title}{e.url?' ↗':''}</a>{!compact&&EVENT_WHY[e.type]&&<small className="why">{EVENT_WHY[e.type]}</small>}
     <div className="badges"><span className="muted">{e.type.replace('_',' ')}</span><span className={'badge '+(e.verification==='unverified'?'':'both')}>{e.verification.replace('-',' ')}</span>{e.stale&&<span className="badge stale" title="Provider failed or has not refreshed recently; showing the last collected data.">STALE</span>}</div></td>
    <td data-label="Impact"><span className={'imp '+e.impact}>{e.impact}</span></td>
    {!compact&&<><td className="num" data-label="Previous">{na(e.previous)}</td><td className="num" data-label="Forecast" title={e.forecast===null?'Consensus forecast not available from free sources':undefined}>{na(e.forecast)}</td><td className="num" data-label="Actual">{na(e.actual)}</td></>}</tr>)}
    {!rows.length&&<tr><td colSpan={compact?4:7}>No events match. Providers may be unavailable; see Operations → Sources.</td></tr>}</tbody></table></div>
  {compact&&<div className="more"><button onClick={onMore}>View full calendar →</button></div>}
  {!compact&&rows.length>limit&&<div className="more"><button onClick={()=>setLimit(l=>l+EVENT_LIMIT)}>Show {Math.min(EVENT_LIMIT,rows.length-limit)} more</button><small>Showing {limit} of {rows.length}</small></div>}
  {!compact&&<p className="muted">Forecast and actual values appear only when a verified source provides them (add them in Admin → Calendar events).</p>}
 </article>;
}
const ALERT_LIMIT=8;
function AlertsTable({alerts,onClear,now,compact=false,onMore}:{alerts:Alert[];onClear:()=>void;now:number;compact?:boolean;onMore?:()=>void}){
 const [kind,setKind]=useState('ALL'),[limit,setLimit]=useState(compact?4:ALERT_LIMIT);
 const rows=useMemo(()=>alerts.map(a=>({a,i:describeAlert(a)})).filter(r=>kind==='ALL'||r.i.kind===kind),[alerts,kind]);
 return <article id="alerts">
  <div className="sectionhead"><div><h2>{compact?'Recent alerts':'Alerts'} ({alerts.length})</h2>{!compact&&<p>What the market is likely to do next, and over what window. These are rule-based leans from charts and headlines, not guarantees. Stored in this browser only.</p>}</div>
   {!compact&&<div className="filters"><select aria-label="Alert type" value={kind} onChange={e=>{setKind(e.target.value);setLimit(ALERT_LIMIT);}}><option value="ALL">All alerts</option>{KIND_OPTIONS.map(k=><option key={k[0]} value={k[0]}>{k[1]}</option>)}</select><button onClick={onClear} disabled={!alerts.length}>Clear all</button></div>}</div>
  <div className="tablewrap"><table className="alerttable stack"><thead><tr><th>When</th><th>Alert</th><th>Likely move</th><th>Expected window</th><th>What it means</th></tr></thead>
   <tbody>{rows.slice(0,limit).map(({a,i})=><tr key={a.id}>
    <td className="nowrap" data-label="When" title={fmt(a.at)}>{ago(a.at,now)}<small>{fmt(a.at)}</small></td>
    <td className="nowrap" data-label="Alert"><span className={'badge kind-'+i.kind}>{i.kindLabel}</span>{i.asset&&<span className="badge asset">{i.asset==='BTC'?'Bitcoin':i.asset==='GOLD'?'Gold':i.asset}</span>}</td>
    <td className="nowrap" data-label="Likely move">{i.direction?<strong className={'move '+(i.direction==='UP'?'up':i.direction==='DOWN'?'down':'amber')}>{DIR_LABEL[i.direction]}</strong>:<span className="muted">—</span>}</td>
    <td className="nowrap" data-label="Expected window">{i.window?<span className="badge tf">{i.window[0].toUpperCase()+i.window.slice(1)}</span>:<span className="muted">—</span>}</td>
    <td className="headline" data-label="">{i.text}</td></tr>)}
    {!rows.length&&<tr><td colSpan={5}>{alerts.length?'No alerts of this type.':'No alerts yet. When a chart or the news starts leaning one way, or a big event is close, it appears here with the likely move and the window.'}</td></tr>}</tbody></table></div>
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
  <small className={live?'live':''} title={live?.note}>{live?<><span className="livedot"/>LIVE · {live.source}{live.ask!==undefined&&live.spread!==undefined&&<> · ask {money(live.ask)} · spread {+live.spread.toFixed(3)}</>} · updated <LiveAge at={live.providerAt??live.at}/>{live.fallbackFrom&&<> · ⚠ not Exness</>}{live.stale&&<> · ⏸ no new quote (market closed?)</>}</>:failed?'Live price temporarily unavailable':'Waiting for live price…'}</small>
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
 return <article className="glance"><div className="sectionhead"><h2>At a glance</h2><small>PLAIN-ENGLISH SUMMARY · NOT ADVICE</small></div>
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
  <div className="grid"><div><strong>Sound</strong><p>{sound?'On: you will hear a beep for each new alert.':'Off: turn it on to hear a beep for each new alert.'}</p><div className="rowbtns"><button onClick={onSound}>{sound?'Turn off':'Turn on'}</button><button onClick={onTest}>Test sound</button></div></div>
   <div><strong>Desktop notifications</strong><p>{notif==='granted'?'On: pop-ups appear even when this tab is in the background.':notif==='denied'?'Blocked: allow notifications for this site in your browser settings, then reload.':notif==='unsupported'?'Not supported in this browser.':'Off: allow them to get pop-ups when this tab is in the background.'}</p>{notif==='default'&&<button onClick={onNotif}>Enable</button>}</div></div>
  <p className="muted">Alerts only run while this page is open. Background tabs may be delayed by your browser, and nothing runs once the page is closed.</p></article>;
}
function CandleChart({signal,live}:{signal:TechSignal;live?:LivePrice}){
 const rows=(signal.candles??[]).filter(c=>[c.t,c.o,c.h,c.l,c.c].every(Number.isFinite)&&c.h>=Math.max(c.o,c.c)&&c.l<=Math.min(c.o,c.c)).slice(-32);
 const [last]=rows.slice(-1);
 const duration:Record<Timeframe,number>={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000};
 const [clock,setClock]=useState(Date.now());
 useEffect(()=>{const id=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(id);},[]);
 if(!rows.length)return <p className="muted">Candlestick data loading…</p>;
 const tick=live?Date.parse(live.providerAt??live.at):NaN;
 const running=!!last&&clock<last.t+duration[signal.tf]&&clock>=last.t;
 const compatible=!!live&&((signal.provider.startsWith('Exness')&&live.source.startsWith('Exness'))||(signal.provider.includes('adjusted to Exness')&&live.source.startsWith('Exness'))||(signal.asset==='BTC'&&signal.provider.includes('Kraken')&&live.source.includes('Kraken'))||(signal.asset==='BTC'&&signal.provider.includes('adjusted to Kraken')&&live.source.includes('Kraken'))||(signal.asset==='GOLD'&&signal.provider.includes('adjusted to gold')&&live.source.includes('XAU/USD'))||(signal.provider==='Binance'&&live.source.includes('Binance')));
 if(last&&live&&compatible&&running&&tick>=last.t&&tick<last.t+duration[signal.tf]&&tick>=Date.parse(signal.at)&&clock-tick<90000&&Number.isFinite(live.price)){rows[rows.length-1]={...last,c:live.price,h:Math.max(last.h,live.price),l:Math.min(last.l,live.price)};}
 const high=Math.max(...rows.map(c=>c.h)),low=Math.min(...rows.map(c=>c.l)),span=high-low||Math.max(high*.001,1),pad=span*.08;
 const y=(v:number)=>10+(high+pad-v)/(span+2*pad)*120;
 const step=290/rows.length;
 return <figure className="candle-chart" style={{margin:0,minWidth:0}}><div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:6}}><span>{running?"● Running candle":"Awaiting next candle"}</span><span>{running?Math.ceil((last.t+duration[signal.tf]-clock)/1000)+"s to close":""}</span></div><svg viewBox="0 0 360 158" width="100%" role="img" aria-label={signal.asset+' '+signal.tf+' OHLC candlestick chart'}>
 {[0,.5,1].map(f=>{const v=high-span*f;return <g key={f}><line x1="4" x2="294" y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".15" strokeDasharray="3 4"/><text x="300" y={y(v)+3} fill="currentColor" fontSize="9">{v.toLocaleString('en-US',{maximumFractionDigits:2})}</text></g>})}
 {rows.map((c,i)=>{const x=4+step*(i+.5),color=c.c>=c.o?'#16a879':'#e05260';return <g key={c.t}><title>{new Date(c.t).toISOString()} · O {c.o.toFixed(2)} H {c.h.toFixed(2)} L {c.l.toFixed(2)} C {c.c.toFixed(2)}</title><line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1.2"/><rect x={x-step*.31} y={Math.min(y(c.o),y(c.c))} width={step*.62} height={Math.max(1,Math.abs(y(c.o)-y(c.c)))} fill={color}/></g>})}
 <text x="4" y="151" fontSize="9" fill="currentColor">{new Date(rows[0].t).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Karachi'})}</text><text x="294" y="151" textAnchor="end" fontSize="9" fill="currentColor">{new Date(rows[rows.length-1].t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'})}</text></svg><figcaption className="muted" style={{fontSize:11}}>{signal.tf.toUpperCase()} · {signal.asset==='GOLD'?'PAXG gold proxy':'BTC reference candles'} · PKT</figcaption></figure>;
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
 const [tab,setTabState]=useState<Tab>('overview');
 const [marketAsset,setMarketAsset]=useState<'GOLD'|'BTC'|'XAG'>('GOLD');
 const [mobileMore,setMobileMore]=useState(false);
 useEffect(()=>{if(!mobileMore)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setMobileMore(false);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[mobileMore]);
 const setTab=useCallback((t:Tab)=>{setTabState(t);history.replaceState(null,'','#'+t);window.scrollTo({top:0});},[]);
 useEffect(()=>{
  const read=()=>{const h=location.hash.slice(1);if(TABS.some(x=>x[0]===h))setTabState(h as Tab);};
  read();window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read);
 },[]);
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
  if('Notification'in window&&Notification.permission==='granted')new Notification('Blue Shark Market Pulse',{body:title});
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
   const min=(Date.parse(e.time)-now)/60000;
   if(e.impact==='HIGH'&&min>0)for(const threshold of [5,15,30])if(min<=threshold&&min>threshold-2){notify(`event:${e.id}:${threshold}`,eventTitle(e.title,Math.ceil(min)),{dir:'MIXED'});break;}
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
 const liveMap=useMemo<LiveMap>(()=>({GOLD:live?.prices.GOLD?.price,BTC:live?.prices.BTC?.price}),[live]);
 const techList=useMemo(()=>(tech?.items??[]).filter(isOk),[tech]);
 const techFor=(asset:Asset,t:Timeframe)=>tech?.items.find(i=>i.asset===asset&&i.tf===t);

const topArticle=(n:number)=><article className="topcard"><div className="sectionhead"><h2>🔥 Top news</h2><small>RANKED BY RECENCY + MARKET IMPACT</small></div>
    <Headlines items={top.slice(0,n)} now={now} empty={data?'No standout headlines in the last 24h.':'Loading…'} techs={techList} liveMap={liveMap}/></article>;
 // "Latest" excludes whatever is already shown under "Top news", so no headline is listed twice.
 const topLatest=(n:number)=>{const shown=new Set(top.slice(0,n).map(x=>x.id)),fresh=(data?.news??[]).filter(x=>!shown.has(x.id)).slice(0,n);
  return <section className="two topnews" id="topnews">{topArticle(n)}
   <article><div className="sectionhead"><h2>🕒 Latest news</h2><small className="live"><span className="livedot"/>LIVE · <Countdown last={lastRefresh} every={NEWS_MS}/></small></div>
    <Headlines items={fresh} now={now} empty={data?'No news yet.':'Loading…'} techs={techList} liveMap={liveMap}/><div className="more"><button onClick={()=>setTab('news')}>View all news →</button></div></article></section>;};
 return <div className="shell"><aside><div className="brand shark-brand"><img src="/brand-icon/64" alt="" width={44} height={44}/><div>Blue Shark<span>MARKET PULSE</span></div></div>
  <nav>{TABS.map(([id,label])=><a key={id} href={'#'+id} className={tab===id?'active':''} onClick={e=>{e.preventDefault();setTab(id);}}>{label}</a>)}<a href="/strategies">Strategies</a><a href="/orderflow">Order flow</a><a href="/scripts">Chart scripts</a><a href="/admin">Operations ↗</a></nav>
  <div className="sidefoot">PUBLIC DATA / EXPERIMENTAL<br/>Admin-controlled trading desk</div></aside>
 <main id="overview" className={tab==='news'?'news-view':tab==='markets'?'markets-view':(tab==='nq'||tab==='gold')?'nq-view':undefined}>
  <header><div><small>MARKET INTELLIGENCE / LIVE MONITOR</small><h1>{TABS.find(t=>t[0]===tab)![2]}</h1><p>Gold · Bitcoin · NASDAQ · Silver · Pakistan time (PKT)</p></div>
   </header>
  
  {error&&<p className="warning">Could not reach the server ({error}). Showing the last saved data.</p>}


{tab==='nq'&&<NqDesk/>}
{tab==='gold'&&<><article className="compact-market"><h2>Gold · XAU/USD</h2><p>Live reference quote · source shown below</p><PriceTag live={live?.prices.GOLD} fallback={undefined} failed={!!live?.errors.GOLD}/></article><GoldAnalysisPanel/><MarketCards asset="GOLD"/></>}
{tab==='settings'&&<article className="settings-panel"><h2>Preferences</h2><p>Manage your Blue Shark experience.</p><div className="settings-row"><div><strong>Appearance</strong><p>Switch between light and dark themes.</p></div><ThemeToggle/></div><div className="settings-row"><div><strong>Sound</strong><p>Play a sound when a new alert arrives.</p></div><button onClick={toggleSound} title="Beep when a new alert arrives">{sound?'🔊 Sound: on':'🔇 Sound: off'}</button></div><div className="settings-row"><div><strong>Desktop notifications</strong><p>Receive browser notifications when supported.</p></div><button onClick={enableNotifications} disabled={notif==='denied'||notif==='unsupported'} title={notif==='denied'?'Blocked: allow notifications for this site in your browser settings':'Pop-up alerts when this tab is in the background'}>{notif==='granted'?'🔔 Desktop alerts: on':notif==='denied'?'🚫 Desktop alerts blocked':notif==='unsupported'?'Alerts unsupported':'🔔 Enable desktop alerts'}</button></div></article>}
  {tab==='overview'&&<>
  <div className="overview-intro"><h2>Market snapshot</h2><p>Gold and Bitcoin at a glance · automatically updated</p></div>
  <section className="overview-assets" aria-label="Market snapshots">{(['GOLD','BTC'] as const).map(asset=>{
   const q=data?.quotes.find(q=>q.asset===asset),signal=data?.signals.find(s=>s.asset===asset),cur=techFor(asset,'1h');
   const available=TIMEFRAMES.map(t=>techFor(asset,t)).filter((i):i is TechSignal=>!!i&&isOk(i));
   const bull=available.filter(i=>i.direction==='BULLISH').length,bear=available.filter(i=>i.direction==='BEARISH').length;
   return <article key={asset} className="overview-asset"><div className="overview-asset-head"><span className="market-symbol">{asset==='GOLD'?'🥇':'₿'}</span><div><h3>{asset==='GOLD'?'Gold':'Bitcoin'}</h3><small>{asset==='GOLD'?'XAU/USD':'BTC/USD'}</small></div></div>
   <PriceTag live={live?.prices[asset]} fallback={q} failed={!!live?.errors[asset]}/>
   {cur&&isOk(cur)&&<CandleChart key={cur.asset+cur.tf} signal={cur} live={live?.prices[asset]}/>}
   <div className="overview-metrics"><div><small>Technical trend · 1H</small><strong className={cls(cur&&isOk(cur)?cur.direction:undefined)}>{cur&&isOk(cur)?cur.direction:'Unavailable'}</strong></div><div><small>News sentiment</small><strong className={cls(signal?.direction)}>{signal?.direction??'Waiting'}</strong></div></div>
   {available.length>0&&<><ConfluenceBar bull={bull} bear={bear} total={available.length}/><small>{bull} bullish · {bear} bearish · {available.length-bull-bear} neutral</small></>}
   <button className="overview-open" onClick={()=>{setMarketAsset(asset);setTf('1h');setTab('markets');}}>View {asset==='GOLD'?'Gold':'Bitcoin'} analysis →</button></article>;
  })}</section>
  <div className="overview-quick" aria-label="Quick navigation"><button onClick={()=>setTab('news')}>📰 Economic news <span>→</span></button><button onClick={()=>setTab('calendar')}>📅 Calendar <span>→</span></button></div>
  <CalendarTable compact events={data?.events??[]} onMore={()=>setTab('calendar')}/>
  {topLatest(3)}

  </>}

  {tab==='markets'&&<>
  <section className="market-switch" aria-label="Choose market" style={{gridTemplateColumns:'repeat(3,minmax(0,1fr))'}}>{([['GOLD','🥇','Gold','XAU/USD'],['BTC','₿','Bitcoin','BTC/USD'],['XAG','🥈','Silver','XAG/USD']] as const).map(([asset,icon,name,symbol])=><button key={asset} aria-pressed={marketAsset===asset} className={marketAsset===asset?'selected':''} onClick={()=>setMarketAsset(asset)}><span className="market-symbol" aria-hidden="true">{icon}</span><span><strong>{name}</strong><small>{symbol}</small></span></button>)}</section>
  {marketAsset==='XAG'?<MarketReference key={marketAsset} asset={marketAsset}/>:<>
  <div className="market-heading"><h2>{marketAsset==='GOLD'?'Gold market':'Bitcoin market'}</h2><p>Live reference price, technical trend and news sentiment for the selected asset.</p></div>
  <div className="tfbar" role="tablist" aria-label="Timeframe"><small>TIMEFRAME</small>{TIMEFRAMES.map(t=><button key={t} role="tab" aria-selected={tf===t} className={tf===t?'active':''} onClick={()=>setTf(t)}>{TF_LABEL[t]}</button>)}</div>

  <section className="market-detail" id="signals">{[marketAsset].map(asset=>{
   const q=data?.quotes.find(q=>q.asset===asset),s=data?.signals.find(s=>s.asset===asset),cur=techFor(asset,tf);
   const all=TIMEFRAMES.map(t=>techFor(asset,t)).filter((i):i is TechSignal=>!!i&&isOk(i));
   const bull=all.filter(i=>i.direction==='BULLISH').length,bear=all.filter(i=>i.direction==='BEARISH').length;
   return <article key={asset} className="compact-market"><div className="market-summary-grid"><section className="market-mini">
    <small>{asset==='BTC'?'₿ BITCOIN / USD':'◆ GOLD / USD'}</small>
    <PriceTag live={live?.prices[asset]} fallback={q} failed={!!live?.errors[asset]}/>
    <p>{asset==='BTC'?'BTC/USD':'XAU/USD'} · see source above</p></section><section className="market-mini">
    <div className="techhead"><strong>Technical trend · {TF_LABEL[tf]}</strong>
     {cur&&isOk(cur)?<div className={'signal '+cls(cur.direction)}>{cur.direction} <span>{cur.score>0?'+':''}{cur.score}/3 · RSI {cur.rsi?.toFixed(0)??'–'}</span></div>:<div className="signal">{cur?'UNAVAILABLE':'LOADING'}</div>}
    </div></section><section className="market-mini"><small>NEWS SENTIMENT</small><div className={'signal '+cls(s?.direction)}>{s?.direction??'WAITING'} <span>{s?.strength??0}/100</span></div></section></div>
    {cur&&isOk(cur)&&<><div className="market-chart-panel"><CandleChart key={cur.asset+cur.tf} signal={cur} live={live?.prices[asset]}/></div><p className="plain">{explainTech(cur)}</p><details><summary>Technical reasoning ({cur.provider}{asset==='GOLD'&&!cur.provider.startsWith('Exness')?' · PAXG gold proxy':''})</summary>{cur.notes.map((n,i)=><p key={i+n}>{n}</p>)}</details></>}

    <div className="matrix" aria-label="All timeframes">{TIMEFRAMES.map(t=>{const i=techFor(asset,t);const ok=i&&isOk(i);return <button key={t} className={'chip '+(ok?cls(i.direction):'')+(tf===t?' active':'')} onClick={()=>setTf(t)}><small>{TF_LABEL[t]}</small>{ok?i.direction:'—'}</button>;})}</div>
    {all.length>0&&<><ConfluenceBar bull={bull} bear={bear} total={all.length}/><p title="Confluence = how many timeframes agree. More agreement means a clearer picture.">Timeframes agreeing: {bull} bullish · {bear} bearish · {all.length-bull-bear} neutral of {all.length}</p></>}

    
    <details><summary>News reasoning</summary>{s?.reasons.length?s.reasons.map((r,i)=><p key={i+r}>{r}</p>):<p>No qualifying headline evidence.</p>}</details>
   </article>;})}</section>
  <details className="help"><summary>New to this? How to read the signals</summary>
   <dl><dt>Timeframe (5m … 1D)</dt><dd>The length of each chart candle. Short ones (5m–30m) show quick moves; longer ones (1H–1D) show the bigger trend. When they disagree, the picture is mixed.</dd>
    <dt>Bullish / Bearish / Neutral</dt><dd>Which way the rules lean: up, down, or no clear direction. It describes recent movement. It does not predict what happens next.</dd>
    <dt>EMA (moving average)</dt><dd>The average price over recent candles. A short average above a longer one is an uptrend; below is a downtrend.</dd>
    <dt>RSI</dt><dd>A 0–100 momentum gauge. Above 55 buyers are stronger, below 45 sellers are stronger. Above 70 or below 30 the move may be stretched.</dd>
    <dt>MACD</dt><dd>Compares two averages to show whether momentum is building up or fading.</dd>
    <dt>Timeframes agreeing</dt><dd>The coloured bar shows how many of the six timeframes are bullish (green), neutral (grey) or bearish (red).</dd>
    <dt>Headline score (0–100)</dt><dd>How strongly the last 24 hours of news lean one way. Repeats of the same story count once. It is not a probability.</dd></dl>
   <p>These are simple, untested rules for context only. Prices are public reference data and can differ from your Exness chart. Not investment advice.</p></details>

  </>}
  <MarketCards key={marketAsset} asset={marketAsset}/>
  </>}

  {tab==='news'&&<>
   <UpcomingMacroNews events={data?.events??[]} loading={!data} techs={techList} liveMap={liveMap}/>
   {topArticle(5)}
   <PolymarketIntelligence events={data?.events??[]}/>
  </>}

  {tab==='calendar'&&<CalendarTable events={data?.events??[]}/>}


  <footer>Experimental rule-based signals (EMA/RSI/MACD and headline phrases), not calibrated predictions. Prices and technical signals use Exness bid prices for BTCUSD and XAUUSD whenever the Exness connection is available, so charts match the Exness Terminal. If a card says FALLBACK or “not Exness”, it is a public source (Kraken, gold spot, Binance or the PAXG gold token) that can sit away from Exness levels: use it for direction, not entry prices. Exness volume is a tick count, so volume-based strategies are unavailable on Exness data. Not investment advice.</footer>
 </main>
 <nav className="mobile-tabs" aria-label="Mobile navigation">
 {([['overview','Home','M3 10l9-7 9 7v11h-6v-7H9v7H3z'],['markets','Markets','M3 20h18M5 15l5-5 4 3 6-8M16 5h4v4'],['news','News','M4 4h16v16H4zM8 8h8M8 12h8M8 16h5'],['calendar','Calendar','M4 6h16v15H4zM8 3v6M16 3v6M4 11h16']] as const).map(([id,label,path])=><a key={id} href={'#'+id} aria-current={tab===id?'page':undefined} className={tab===id?'active':''} onClick={e=>{e.preventDefault();setMobileMore(false);setTab(id);}}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg><span>{label}</span></a>)}
 <button className={mobileMore||tab==='settings'||tab==='nq'||tab==='gold'?'active':''} aria-expanded={mobileMore} aria-controls="mobile-more" onClick={()=>setMobileMore(v=>!v)}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>More</span></button>
 </nav>
 {mobileMore&&<><button className="mobile-menu-backdrop" aria-label="Close more menu" onClick={()=>setMobileMore(false)}/><section className="mobile-more" id="mobile-more" aria-label="More navigation"><div className="mobile-more-heading"><strong>More</strong><button onClick={()=>setMobileMore(false)} aria-label="Close menu">✕</button></div><a href="#settings" aria-current={tab==='settings'?'page':undefined} onClick={e=>{e.preventDefault();setMobileMore(false);setTab('settings');}}>⚙️ Settings</a><a href="#gold" aria-current={tab==='gold'?'page':undefined} onClick={e=>{e.preventDefault();setMobileMore(false);setTab('gold');}}>Gold Trading Desk</a><a href="/nq">NQ Trading Desk</a><a href="#nq" aria-current={tab==='nq'?'page':undefined} onClick={e=>{e.preventDefault();setMobileMore(false);setTab('nq');}}>NQ Trading Desk</a><a href="/strategies">Strategies</a><a href="/orderflow">Order flow</a><a href="/scripts">Chart scripts</a><a href="/admin">Operations ↗</a></section></>}
</div>;
}
