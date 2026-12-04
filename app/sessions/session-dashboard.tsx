'use client';
import SiteSidebar from '../site-sidebar';
import ThemeToggle from '../theme-toggle';
import {useEffect,useState} from 'react';
import type {goldSession} from '../../lib/gold-session-provider';
import './sessions.css';
type Data=Awaited<ReturnType<typeof goldSession>>;
const fmt=(n:number|string)=>new Date(n).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const money=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const word=(s:string)=>s.replaceAll('_',' ');
const dir=(s:string)=>s==='BULLISH'?'gs-up':s==='BEARISH'?'gs-down':'';
export default function SessionDashboard({id}:{id:'asian'|'new-york'}){
 const [data,setData]=useState<Data|null>(null),[now,setNow]=useState(0),[error,setError]=useState('');
 useEffect(()=>{
  let alive=true,pending=false;const ctrl=new AbortController();
  async function refresh(){
   if(pending||document.hidden)return;pending=true;
   try{const r=await fetch('/api/gold-sessions?session='+id,{cache:'no-store',signal:ctrl.signal});if(!r.ok)throw Error('Unavailable');const d:Data=await r.json();if(alive){setData(d);setError('');}}
   catch{if(alive)setError('Refresh failed · Cached data only.');}finally{pending=false;}
  }
  const tick=()=>setNow(Date.now());tick();void refresh();const poll=setInterval(refresh,30000),timer=setInterval(tick,1000);document.addEventListener('visibilitychange',refresh);
  return()=>{alive=false;ctrl.abort();clearInterval(poll);clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
 },[id]);
 const asian=id==='asian',name=asian?'Asian':'New York',stale=!!data&&(!!error||now-Date.parse(data.at)>90000);
 const countdown=(n:number)=>{const s=Math.max(0,Math.floor((n-now)/1000));return Math.floor(s/3600)+'h '+String(Math.floor(s%3600/60)).padStart(2,'0')+'m '+String(s%60).padStart(2,'0')+'s';};
 const rangeTile=(name:string,r:Data['range'])=><div className="gs-tile" key={name}><strong>{name}</strong>{r?<><div className="gs-grid"><div><small>High</small><b>{money(r.high)}</b></div><div><small>Low</small><b>{money(r.low)}</b></div><div><small>Range</small><b>${money(r.size)}</b></div></div><small>{fmt(r.start)} – {fmt(r.end)} PKT · {r.bars} completed bars</small></>:<p>Unavailable / incomplete candles</p>}</div>;
 return <div className="shell"><SiteSidebar/><main className="gs-page">
 <header><div><small>GOLD SESSION · PKT</small><h1>{name} session</h1></div><ThemeToggle/></header>
 {error&&<p role="alert">{error}</p>}{!data&&<p>{error?'Data unavailable':'Loading session market data…'}</p>}
 {data&&<>
 <section className="gs-card gs-hero"><div className="gs-row"><div><small>SESSION WINDOW</small><h2>{stale?'STALE':data.clock.active?'ACTIVE WINDOW':'OUTSIDE WINDOW'}</h2></div><div><small>{data.clock.active?'Time until window ends':'Next weekday window'}</small><h3>{stale?'Refresh required':data.clock.active&&data.clock.current?countdown(data.clock.current.end):data.clock.next?countdown(data.clock.next.start):'Unavailable'}</h3></div></div><p>{data.clock.current?fmt(data.clock.current.start)+' – '+fmt(data.clock.current.end):data.clock.next?fmt(data.clock.next.start)+' – '+fmt(data.clock.next.end):'Unavailable'} PKT · weekday analytical hours, not broker status</p><div className="gs-grid"><div><small>M15/H1 technical context</small><h2 className={stale?'':dir(data.bias.bias)}>{stale?'UNKNOWN':word(data.bias.bias)}</h2></div><div><small>Session condition</small><h3>{stale?'STALE':word(data.bias.status)}</h3></div><div><small>XAU/USD spot reference</small><h3>{data.spotFresh&&!stale&&data.spot?money(data.spot.price):'Unavailable / stale'}</h3></div><div><small>News risk</small><h3>{stale?'UNKNOWN':word(data.news.risk)}</h3></div></div><small>Updated {fmt(data.at)} · technical context, not a forecast or execution signal</small></section>
 <section className="gs-card"><h2>Session range & key levels</h2><p>PAXG proxy levels · Not broker prices. {stale?'Snapshot is stale.':''}</p><div className="gs-grid gs-ranges">{rangeTile(data.clock.active?'Current session':'Last completed weekday session',data.range)}{rangeTile('Opening range · first 30 min',data.opening)}{rangeTile('Previous same session',data.previous)}{data.references.map(r=>rangeTile(r.name,r.range))}</div><p>Opening-range observation: <strong>{stale?'STALE':word(data.openingAction)}</strong> · Earlier-session observation: <strong>{stale?'STALE':word(data.referenceAction)}</strong></p><p>{data.source??'Candle source unavailable'}</p></section>
 <section className="gs-card"><h2>Session interpretation</h2><div className="gs-grid">{data.frames.map(f=><div className="gs-tile" key={f.tf}><small>{f.tf}</small><h3 className={stale||f.stale?'':dir(f.analysis?.overall??'')}>{stale||f.stale?'STALE':f.analysis?.overall??'Unavailable'}</h3><p>{f.analysis?.structure??'—'} · {f.analysis?.regime??'—'}</p></div>)}</div><p>Close outside = breakout. Wick outside, close inside = rejection. Neither guarantees direction.</p><p>{asian?'Compare with previous New York levels.':'Compare Asian and pre-NY London ranges; wait for closed candles.'}</p></section>
 <section className="gs-card"><h2>Next economic news</h2><p>International calendar: {data.calendarStatus} · {data.news.complete?'Feed available · Coverage may vary.':'Partial coverage · News may be missing.'}</p>{data.news.near&&<p role="status">High-impact window: {data.news.near.title}</p>}{data.news.upcoming.length===0&&<p>No matching upcoming events returned.</p>}{data.news.upcoming.map(e=><article className="gs-tile" key={e.id}><div className="gs-row"><strong>{e.title}</strong><small>{e.country} · {e.impact} {e.stale?'· STALE':''}</small></div><p>{e.exact?fmt(e.time)+' PKT · '+(stale||e.stale?'Refresh required':countdown(Date.parse(e.time))):e.time.slice(0,10)+' · estimated timing; no exact countdown'}</p><div className="gs-grid">{([['Previous',e.previous],['Forecast',e.forecast],['Actual',e.actual]] as const).map(([k,v])=><div key={k}><small>{k}</small><b>{v??'Unavailable'}</b></div>)}</div><small>{e.source} {e.url.startsWith('https://')&&<a href={e.url} target="_blank" rel="noreferrer">Source ↗</a>}</small></article>)}
 <p>{asian?<><a href="https://www.boj.or.jp/en/about/calendar/" target="_blank" rel="noreferrer">Bank of Japan releases ↗</a> · <a href="https://www.stats.gov.cn/english/PressRelease/ReleaseCalendar/" target="_blank" rel="noreferrer">China NBS calendar ↗</a> · Watch policy surprises, activity data and USD reaction; their gold effect is conditional.</>:<><a href="https://www.bls.gov/schedule/news_release/" target="_blank" rel="noreferrer">BLS calendar ↗</a> · <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noreferrer">Fed calendar ↗</a> · US CPI/jobs often at 08:30 ET; FOMC statements typically 14:00 ET. Check exact release schedules.</>}</p></section>
 <section className="gs-card"><h2>Recent session range statistics</h2><p>Median completed range: {data.history.median===null?'Insufficient sample':money(data.history.median)} · {data.history.count} sessions. Descriptive sample, not a probability or price target.</p>{data.history.rows.map(r=><div key={r.day} className="gs-row gs-history"><span>{r.day}</span><span>Range {money(r.size)}</span><span className={r.move>=0?'gs-up':'gs-down'}>{r.move>=0?'+':''}{money(r.move)}</span></div>)}</section>
 <footer>PAXG proxy · Weekday windows only · Research signals. Verify holidays via <a href="https://www.cmegroup.com/trading-hours" target="_blank" rel="noreferrer">CME trading hours</a>. Not financial advice.</footer></>}
 </main></div>;
}
