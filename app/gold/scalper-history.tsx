'use client';
import {useEffect,useState} from 'react';
import type {Basket,SignalTotals,Stats} from '../../lib/gold/store';
import type {Decision} from '../../lib/gold/decisions';
type Data={stats:Stats;equity:number[];trades:Basket[];decisions:{totals:SignalTotals;recent:Decision[]}};
const KIND:Record<Decision['kind'],string>={entry:'Entry',rejected:'Rejected','exit-target':'Profit booked','exit-loss':'Loss exit','exit-flip':'Flip exit','flip-rejected':'Flip rejected','no-data':'No data','data-pending':'Data pending','data-missed':'Data missed'};
const WHY:Record<string,string>={'not-aligned':'timeframes not aligned',pressure:'pressure too weak',news:'news protection',paused:'paused',cooldown:'cooldown',spread:'spread too wide'};
const money=(v:number|null)=>v===null?'—':(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(2);
const tone=(v:number|null)=>v===null||v===0?'':v>0?'sh-green':'sh-red';
const when=(t:number|null)=>t===null?'—':new Date(t).toLocaleString('en-PK',{timeZone:'Asia/Karachi',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const press=(b:number|null,s:number|null)=>b===null||s===null?'—':`${b.toFixed(0)} / ${s.toFixed(0)}`;

function Curve({points}:{points:number[]}){
 const v=[0,...points],lo=Math.min(...v),hi=Math.max(...v),span=hi-lo||1;
 const y=(n:number)=>56-(n-lo)/span*52;
 return <svg viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label={`Cumulative booked profit over ${points.length} baskets, now ${money(v[v.length-1])} USC`} style={{width:'100%',height:70}}>
  <line x1="0" x2="300" y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity=".25" strokeDasharray="4 4"/>
  <polyline fill="none" stroke={v[v.length-1]<0?'#d33d45':'#16834b'} strokeWidth="2" vectorEffect="non-scaling-stroke" points={v.map((n,i)=>`${i/(v.length-1||1)*300},${y(n)}`).join(' ')}/>
 </svg>;
}

/** All-time paper results read from the server's database. `version` changes whenever the session books or opens a basket. */
export default function ScalperHistory({version}:{version:string}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;async function load(){try{const r=await fetch('/api/gold/scalper/history?limit=50',{cache:'no-store'});const j=await r.json();if(!active)return;if(!r.ok){setError(j.error??'History unavailable');return;}setData(j);setError('');}catch{if(active)setError('History unavailable');}}void load();const t=setInterval(load,15000);return()=>{active=false;clearInterval(t);};},[version]);
 const s=data?.stats;
 return <section className="sh-tile">
  <div className="sh-head"><strong>Performance · all sessions</strong><small>{s?`${s.closed} closed · ${s.wins} won · ${s.losses} lost`:''}</small></div>
  {error&&<p role="status">{error}</p>}
  {s&&<div className="sh-grid">
   <div><small>Cumulative profit</small><strong className={tone(s.cumulative)}>{money(s.cumulative)} <small>USC</small></strong></div>
   <div><small>Win rate</small><strong>{s.winRate===null?'—':s.winRate.toFixed(0)+'%'}</strong></div>
   <div><small>Profit factor</small><strong>{s.profitFactor===null?'—':s.profitFactor.toFixed(2)}</strong>{s.profitFactor===null&&s.closed>0&&<small>no losses yet</small>}</div>
   <div><small>Max drawdown</small><strong className={s.maxDrawdown>0?'sh-red':''}>{s.maxDrawdown.toFixed(2)} <small>USC</small></strong><small>now {s.drawdown.toFixed(2)}</small></div>
  </div>}
  {data&&data.equity.length>0&&<Curve points={data.equity}/>}
  {data&&(data.trades.length?<div className="sh-scroll"><table><thead><tr><th>Opened (PKT)</th><th>Side</th><th>Entry</th><th>Exit</th><th>Closed</th><th title="Buyer / seller pressure %">Pressure in</th><th title="Buyer / seller pressure %">Pressure out</th><th>P/L USC</th><th>Exit reason</th></tr></thead><tbody>
   {data.trades.map(t=><tr key={t.id}><td>{when(t.entryAt)}</td><td className={t.direction==='BUY'?'sh-green':'sh-red'}>{t.direction} · {t.positions}×{t.lots}</td><td>{t.entryPrice.toFixed(2)}</td><td>{t.exitPrice===null?'—':t.exitPrice.toFixed(2)}</td><td>{when(t.exitAt)}</td><td>{press(t.entryBuyer,t.entrySeller)}</td><td>{press(t.exitBuyer,t.exitSeller)}</td><td className={tone(t.pnl)}>{t.status==='open'?'open':money(t.pnl)}</td><td>{t.exitReason??'—'}</td></tr>)}
  </tbody></table></div>:<p>No simulated baskets recorded yet.</p>)}
  {data&&<details><summary>Signal decisions · {data.decisions.totals.kinds.rejected??0} rejected · {data.decisions.totals.kinds.entry??0} entries · {data.decisions.totals.kinds['exit-target']??0} profit booked · {data.decisions.totals.kinds['exit-flip']??0} flips</summary>
   {Object.keys(data.decisions.totals.rejections).length>0&&<p>Why signals were rejected: {Object.entries(data.decisions.totals.rejections).sort((a,b)=>b[1]-a[1]).map(([k,n])=>`${WHY[k]??k} ${n}`).join(' · ')} (one signal can have several reasons).</p>}
   {data.decisions.recent.length?<div className="sh-scroll"><table><thead><tr><th>Time (PKT)</th><th>What</th><th>Signal</th><th>Buyers %</th><th>Reason</th></tr></thead><tbody>
    {data.decisions.recent.map((d,i)=><tr key={d.at+'-'+i}><td>{when(d.at)}</td><td>{KIND[d.kind]}{d.afterFlip?' (after flip)':''}</td><td>{d.signal}</td><td>{d.buyer===null?'—':d.buyer.toFixed(0)}</td><td className="sh-wrap">{d.reasons.join(' · ')}</td></tr>)}
   </tbody></table></div>:<p>No signals evaluated yet.</p>}
  </details>}
  <style jsx>{`
  .sh-tile{border:1px solid color-mix(in srgb,currentColor 14%,transparent);background:color-mix(in srgb,currentColor 4%,transparent);border-radius:20px;padding:18px;min-width:0}
  .sh-head{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}small{font-size:12px;opacity:.8}p{margin:8px 0;font-size:13px}
  .sh-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}.sh-grid>div{border:1px solid #8885;border-radius:12px;padding:12px;display:grid;gap:4px;align-content:start}.sh-grid strong{font-size:22px;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
  summary{cursor:pointer;padding:10px 0;font-size:13px}.sh-wrap{white-space:normal;min-width:260px}.sh-green{color:#16834b}.sh-red{color:#d33d45}.sh-scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:8px 10px 8px 0;border-top:1px solid #8883;white-space:nowrap}
  @media(max-width:560px){.sh-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sh-tile{padding:14px}}@media(prefers-color-scheme:dark){.sh-green{color:#48d597}.sh-red{color:#ff747c}}
  `}</style>
 </section>;
}
