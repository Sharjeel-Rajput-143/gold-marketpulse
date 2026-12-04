'use client';
import LoadingSkeleton from '../loading-skeleton';
import SiteSidebar from '../site-sidebar';
import {LiveGoldChart} from '../live-market-chart';
import ResearchContext from '../research-context';
import {HealthRing,OutcomeBar} from '../terminal-charts';
import ThemeToggle from '../theme-toggle';
import {useEffect,useState} from 'react';
import type {goldOutlook} from '../../lib/gold-outlook-provider';
import './outlook.css';
type Data=Awaited<ReturnType<typeof goldOutlook>>;
const fmt=(d:number|string)=>new Date(d).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const money=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const cls=(s:string|null|undefined)=>s==='BULLISH'?'go-up':s==='BEARISH'?'go-down':'';
const label=(s:string)=>s.replaceAll('_',' ');
export default function GoldOutlookPage(){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[now,setNow]=useState(0);
 const [showAllNews,setShowAllNews]=useState(false);
 useEffect(()=>{
  let active=true,pending=false;const controller=new AbortController();
  async function refresh(){
   if(pending||document.hidden)return;pending=true;
   try{const r=await fetch('/api/gold-outlook',{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error('Unavailable');const d:Data=await r.json();if(active){setData(d);setError('');}}
   catch{if(active)setError('Refresh failed · Cached data only.');}
   finally{pending=false;}
  }
  const tick=()=>setNow(Date.now());tick();void refresh();
  const poll=setInterval(refresh,30000),clock=setInterval(tick,1000);
  document.addEventListener('visibilitychange',refresh);
  return()=>{active=false;controller.abort();clearInterval(poll);clearInterval(clock);document.removeEventListener('visibilitychange',refresh);};
 },[]);
 const expired=!!data&&(!!error||now-Date.parse(data.at)>90_000);
 const countdown=(time:string)=>{const s=Math.max(0,Math.floor((Date.parse(time)-now)/1000));return s===0?'Due / check release':Math.floor(s/3600)+'h '+String(Math.floor(s%3600/60)).padStart(2,'0')+'m '+String(s%60).padStart(2,'0')+'s';};
 return <div className="shell"><SiteSidebar/><main className="go-page">
 <header><div><small>GOLD · PKT</small><h1>Gold outlook</h1><p>30-minute direction, confirmation and upcoming risks.</p></div><ThemeToggle/></header>
 {error&&<p role="alert">{error}</p>}{!data&&!error&&<LoadingSkeleton kind="outlook" label="Loading gold outlook"/>}
 {data&&<>
 <section className="go-card go-hero"><small>30-MIN DIRECTION · EXPERIMENTAL</small><h2 className={expired?'':cls(data.decision.direction)}>{expired?'STALE SNAPSHOT':data.decision.direction??'WAIT'}</h2><p>{expired?'Wait for a fresh snapshot.':data.decision.reason}</p><div className="go-grid"><div><small>XAU/USD spot</small><h3>{data.spotFresh&&!expired&&data.spot?money(data.spot.price):'Unavailable / stale'}</h3><small>{data.spot?.providerAt?fmt(data.spot.providerAt):'Time unknown'}</small></div><div><small>News risk</small><h3>{expired?'UNKNOWN':data.news.risk}</h3><small>{data.news.near?.title??'See upcoming events'}</small></div><div><small>News bias</small><h3 className={expired?'':cls(data.outlook.headline)}>{expired?'UNKNOWN':data.outlook.headline??'Unknown'}</h3></div></div>{data.outlook.reasons.length>0&&<details className="brief-details"><summary>Why this outlook?</summary>{data.outlook.reasons.map(r=><p key={r}>{r}</p>)}</details>}<small>Snapshot: {fmt(data.at)} · heuristic, not a calibrated probability</small></section>
 <LiveGoldChart/>
 <ResearchContext/>
 <section className="go-card"><div className="go-row"><h2>Next news</h2><a className="text-link" href="/calendar">Full calendar ↗</a></div><p>{data.news.incomplete?'Partial calendar · Events may be missing.':'US economic releases.'} Times shown in PKT.</p>{data.news.next.length===0&&<p>No verified events.</p>}{data.news.next.slice(0,showAllNews?data.news.next.length:3).map(e=><article key={e.id} className="go-event"><div className="go-row"><strong>{e.title}</strong><span>{e.impact} · {e.stale?'STALE':e.verification}</span></div><p>{e.timePrecision==='date'?e.time.slice(0,10)+' · time not published':fmt(e.time)+' PKT'} · {e.timePrecision==='date'?'No exact countdown':expired?'Refresh required':countdown(e.time)}</p><div className="go-grid">{([['Previous',e.previous],['Forecast',e.forecast],['Actual',e.actual]] as const).map(([k,v])=><div key={k}><small>{k}</small><strong>{v??(k==='Actual'?'Pending release':k==='Forecast'?'No consensus feed':'Not supplied')}</strong></div>)}</div>{e.priorContext&&<p className="muted"><a href={e.priorContext.url} target="_blank" rel="noreferrer">{e.priorContext.label}</a> · <strong>{e.priorContext.value}</strong> · {e.priorContext.date}</p>}{e.scenario&&<details className="brief-details"><summary>Release scenarios</summary><div className="go-grid"><p>Above forecast: {e.scenario.above}</p><p>Below forecast: {e.scenario.below}</p></div></details>}{!e.scenario&&<p>Impact depends on actual release and reaction.</p>}{e.url.startsWith('https://')&&<a href={e.url} target="_blank" rel="noreferrer">Release source ↗</a>}</article>)}{data.news.next.length>3&&<button type="button" className="text-toggle" aria-expanded={showAllNews} onClick={()=>setShowAllNews(v=>!v)}>{showAllNews?'Show fewer events':'Show all '+data.news.next.length+' events'}</button>}</section>
 <section className="go-card"><h2>Trend confirmation</h2><div className="go-grid">{data.frames.map(f=><div key={f.tf} className="go-tile"><small>{f.tf}</small><h3 className={f.stale||expired?'':cls(f.analysis?.overall)}>{f.stale||expired?'STALE':f.analysis?.overall??'Unavailable'}</h3><p>{f.analysis?.structure??'—'} · {f.analysis?.regime??'—'}</p><small>{f.source??'No source'} · {f.closedAt?fmt(f.closedAt):'—'}</small></div>)}</div>{data.range&&!expired?<><h3>M15 reference range · 20 candles</h3><div className="go-grid"><div><small>Upper reference</small><h3>{money(data.range.high)}</h3></div><div><small>Last close</small><h3>{money(data.range.lastClose)}</h3></div><div><small>Lower reference</small><h3>{money(data.range.low)}</h3></div></div><p>Outside range = breakout; return inside = weaker confirmation.</p><small>{data.range.source} · {fmt(data.range.closedAt)}</small></>:<p>Continuous reference range unavailable.</p>}</section>
 <section className="go-card"><h2>Dollar and real yields</h2><p>Daily data · Not live DXY or yields.</p><div className="go-grid">{(['DTWEXBGS','DFII10'] as const).map(id=>{const m=data.macro.find(x=>x.id===id);return <div key={id} className="go-tile"><a href={'https://fred.stlouisfed.org/series/'+id} target="_blank" rel="noreferrer">{id==='DTWEXBGS'?'Broad US dollar index':'10-year US real yield'} ↗</a>{m?<><h3>{m.value}{id==='DFII10'?'%':''}</h3><p>{m.change>0?'+':''}{m.change} {m.unit} since {m.previousDate}</p><small>{m.date} · {m.stale||expired?'STALE':label(m.direction)+' gold context'}</small></>:<p>Public data temporarily unavailable</p>}</div>;})}</div></section>
 <section className="go-card"><div className="go-row"><h2>Direction accuracy</h2><small>30 min · XAU/USD</small></div><div className="go-grid"><div><small>Measured accuracy</small><div className="terminal-accuracy"><HealthRing value={data.accuracy.accuracy} label="Measured directional accuracy"/><h3>{data.accuracy.accuracy===null?'Collecting data':data.accuracy.accuracy+'%'}</h3></div></div><div><small>Resolved calls</small><h3>{data.accuracy.resolved}/{data.accuracy.minSample}</h3></div><div><small>Call coverage</small><h3>{data.accuracy.coverage===null?'—':data.accuracy.coverage+'%'}</h3></div><div><small>Missed outcomes</small><h3>{data.accuracy.missed}</h3></div></div><OutcomeBar correct={data.accuracy.correct} wrong={data.accuracy.wrong} flat={data.accuracy.flat} missed={data.accuracy.missed}/><small>{data.accuracy.pending} pending · {data.accuracy.wait} wait</small><details className="brief-details"><summary>Measurement details</summary><p>Engine {data.accuracy.version} · Same-sample baseline: always up {data.accuracy.alwaysUp===null?'—':data.accuracy.alwaysUp+'%'} · always down {data.accuracy.alwaysDown===null?'—':data.accuracy.alwaysDown+'%'}.</p><p>First observed decision near each 30-minute slot; spot quote at or within 2 min after the 30-minute horizon. Flat counts as incorrect. Missed outcomes are reported separately; conservative accuracy counts them as incorrect. Coverage uses observed slots only.</p><p>Outcome coverage: {data.accuracy.outcomeCoverage??'—'}% · Conservative accuracy: {data.accuracy.conservativeAccuracy??'—'}%</p>{data.accuracy.sides.map(s=><p key={s.direction}>{s.direction}: {s.count} resolved · {s.accuracy===null?'Insufficient sample':s.accuracy+'%'}</p>)}</details><p className="muted">{data.accuracyStorage==='unavailable'?'History unavailable.':data.accuracyStorage==='memory'?'Temporary instance history.':'Local history.'} Open page required · Accuracy is not guaranteed.</p></section>
 <footer>PAXG proxy candles · Daily macro data · Research only · Open page required.</footer>
 </>}
 </main></div>;
}
