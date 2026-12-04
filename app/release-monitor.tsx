'use client';
import {useEffect,useState} from 'react';
import type {ReleaseSnapshot} from '../lib/release-feed';
import type {TechSnapshot,TechSignal} from '../lib/types';
const fmt=(s:string)=>new Date(s).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const direction=(s:string)=>s==='BULLISH'?'up':s==='BEARISH'?'down':'muted';
const display=(v:string|null|undefined)=>v??'—';
const delta=(v:number)=>`${v>=0?'+':''}${v.toLocaleString('en-US',{maximumFractionDigits:4})}`;
export default function ReleaseMonitor({tech}:{tech:TechSnapshot|null}){
 const [snapshot,setSnapshot]=useState<ReleaseSnapshot|null>(null),[error,setError]=useState(false),[selected,setSelected]=useState(''),[now,setNow]=useState(Date.now());
 useEffect(()=>{
  let active=true,running=false;const controller=new AbortController();
  const refresh=async()=>{if(!active||running||document.hidden)return;running=true;try{
   const res=await fetch('/api/release-intelligence',{cache:'no-store',signal:controller.signal});if(!res.ok)throw Error('Unavailable');
   const value:ReleaseSnapshot=await res.json();if(active){setSnapshot(value);setError(false);}
  }catch{if(active)setError(true);}finally{running=false;}};
  void refresh();const poll=setInterval(refresh,15000),clock=setInterval(()=>setNow(Date.now()),1000);
  const visible=()=>{void refresh();};document.addEventListener('visibilitychange',visible);
  return()=>{active=false;controller.abort();clearInterval(poll);clearInterval(clock);document.removeEventListener('visibilitychange',visible);};
 },[]);
 const rows=snapshot?.recent??[],released=rows.filter(r=>r.actual!==null&&r.exact),event=rows.find(r=>r.id===selected)??released[0]??rows[0],next=snapshot?.upcoming[0];
 const old=!!snapshot&&(error||now-Date.parse(snapshot.at)>45000);
 const trends=(tech?.items??[]).filter((t):t is TechSignal=>!('error' in t)&&t.asset==='GOLD'&&!t.notes.some(n=>n.includes('stale:'))&&now-Date.parse(t.at)<15*60000);
 return <article className="release-monitor" aria-label="Economic release intelligence">
  <div className="sectionhead"><div><h2>Live news intelligence</h2><p>US economic releases · theoretical gold bias and measured spot reactions · PKT</p></div><small className={old?'down':'muted'}>{old?'STALE · last response':snapshot?`Checked ${fmt(snapshot.at)}`:'Connecting…'}</small></div>
  {error&&<p className="warning">Release data connection failed. Last response is not current.</p>}
  {snapshot?.feed==='needs-key'&&<p className="muted">Consensus feed not configured. Showing official and manual calendar records; unavailable figures remain blank.</p>}
  {(snapshot?.feed==='stale'||snapshot?.feed==='unavailable')&&<p className="warning">Economic data provider unavailable. No fresh release bias is inferred.</p>}
  <div className="release-next"><div><small>NEXT EVENT</small><strong>{next?.title??'No upcoming event available'}</strong>{next&&<small>{next.exact?fmt(next.time):'Estimated time — countdown unavailable'}</small>}</div>{next?.exact&&<b className="countdown">{Math.max(0,Math.ceil((Date.parse(next.time)-now)/60000))} min</b>}</div>
  {event?<>
   <div className="sectionhead"><div><small>{event.actual!==null?'REPORTED RELEASE':'SCHEDULED TIME PASSED · AWAITING DATA'} · {event.impact} IMPACT</small><h2>{event.title}</h2><small>{event.exact?fmt(event.time):'Estimated date/time'} · {event.source}{event.stale?' · STALE':''}</small></div><select aria-label="Select recent economic event" value={event.id} onChange={e=>setSelected(e.target.value)}>{rows.map(r=><option key={r.id} value={r.id}>{r.title} · {fmt(r.time)}</option>)}</select></div>
   <div className="release-values">{[['Forecast',event.forecast],['Previous',event.previous],['Actual',event.actual],['Prior before revision',event.priorBeforeRevision]].map(([label,value])=><div key={label}><small>{label}</small><strong>{display(value)}</strong></div>)}</div>
   <div className="release-bias"><small>THEORETICAL GOLD BIAS</small><h2 className={direction(old||event.mixed?'UNKNOWN':event.analysis.bias)}>{old?'UNKNOWN':event.mixed?'MIXED':event.analysis.bias}</h2><p>{old?'Last response is stale.':event.mixed?'Simultaneous releases imply opposing directions.':event.analysis.reason}</p><small>Surprise: {event.analysis.surprise===null||old?'—':`${delta(event.analysis.surprise)} (${event.analysis.unit})`} · conditional macro interpretation, not a trade signal.</small></div>
   <h3>Spot gold reaction since scheduled release</h3><p className="muted">Last pre-release quote compared with the first quote at/after each window (90-second tolerance). No baseline or missed window means unavailable. This does not establish causality.</p>
   <div className="release-values release-reactions">{event.reactions.map(r=><div key={r.minutes}><small>+{r.minutes}m</small><strong className={r.change===null?'muted':r.change>0?'up':r.change<0?'down':'muted'}>{r.change===null?'—':`${delta(r.change)} USD`}</strong><small>{r.status==='observed'?(old?'historical observation':r.match):r.status}{r.observedAt?` · ${fmt(r.observedAt)}`:''}</small></div>)}</div>
   {event.url.startsWith('https://')&&<a href={event.url} target="_blank" rel="noreferrer">Release source ↗</a>}
  </>:<p className="muted">No recent release available. Upcoming events will appear as the feed updates.</p>}
  <h3>Technical context (existing gold-token proxy candles)</h3><div className="matrix">{trends.length?trends.map(t=><span className={'chip '+direction(t.direction)} key={t.tf} title={t.provider}><small>{t.tf}</small>{t.direction}</span>):<small>No fresh technical signals.</small>}</div>
  <small className="muted">{snapshot?.spot?`Spot sample: ${snapshot.spot.price.toFixed(2)} USD · ${fmt(snapshot.spot.at)} · `:'No fresh timestamped spot sample · '}{snapshot?.storage==='memory'?'History is volatile in this deployment.':'Local JSON history.'} Sampling runs while this panel is requested; no background monitoring or historical backfill.</small>
 </article>;
}
