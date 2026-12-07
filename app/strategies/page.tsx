'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import ThemeToggle from '../theme-toggle';
import StrategyChart,{type Toggles} from './chart';
import {alertsEnabled,inQuietHours,muted,process as processAlerts,quiet,setAlertsEnabled,setMuted,setQuiet,type Quiet} from './alerts';
import {setSoundEnabled,useSound} from '../sound';
import {ALL_TF,type StrategyResult,type TF} from '../../lib/strategies/types';
import type {runStrategies,StrategyCard} from '../../lib/strategies/orchestrator';
import type {LivePrices} from '../../lib/prices';

type Payload=Awaited<ReturnType<typeof runStrategies>>;
type Asset='BTC'|'GOLD';
const money=(v:number|null)=>v===null?'—':v.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:v<100?4:2});
const pkt=(ms:number|null)=>ms===null?'—':new Date(ms).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const cls=(d?:string)=>d==='BULLISH'||d==='STRONG_BULLISH'?'up':d==='BEARISH'||d==='STRONG_BEARISH'?'down':'';
const word=(s:string)=>s.replace(/_/g,' ').toLowerCase().replace(/^\w/,c=>c.toUpperCase());
const STATUS:Record<string,[string,string]>={
 confirmed:['Confirmed','ok'],'active-paper-signal':['Active paper signal','ok'],'tp-reached':['TP reached','ok'],'sl-reached':['SL reached','bad'],'potential-setup':['Potential setup','warn'],'awaiting-confirmation':['Awaiting confirmation','warn'],
 monitoring:['Monitoring','muted'],'warming-up':['Warming up','muted'],invalidated:['Invalidated','bad'],expired:['Expired','muted'],'market-closed':['Market closed','muted'],'insufficient-data':['Insufficient data','bad'],'data-stale':['Data stale','bad'],'blocked-by-risk-filter':['Blocked by risk filter','bad'],disabled:['Disabled','muted'],
};
const VERIF:Record<string,string>={'verified-port':'Verified port','needs-source':'Needs original source','not-implemented':'Not built yet',archived:'Archived'};
const AGE=(ms:number)=>{const s=Math.max(0,Math.round(ms/1000));return s<2?'just now':s<60?`${s}s ago`:`${Math.round(s/60)}m ago`;};
const DEFAULT_TF:Record<Asset,TF>={BTC:'M15',GOLD:'M15'};

const stagger=(i:number)=>({'--i':Math.min(i,14)} as CSSProperties);
/** Eases a number toward its target (cubic ease-out). Respects reduced-motion by jumping straight there. */
function useCount(target:number,ms=700,initial=0){
 const [v,setV]=useState(initial),from=useRef(initial);
 useEffect(()=>{
  if(typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches){setV(target);from.current=target;return;}
  const start=from.current,t0=performance.now();let raf=0;
  const step=(t:number)=>{const k=Math.min(1,(t-t0)/ms),e=1-Math.pow(1-k,3),val=start+(target-start)*e;from.current=val;setV(val);if(k<1)raf=requestAnimationFrame(step);};
  raf=requestAnimationFrame(step);return()=>cancelAnimationFrame(raf);
 },[target,ms]);
 return v;
}
const CountUp=({value}:{value:number})=><>{Math.round(useCount(value))}</>;
/** Briefly tints its content green or red when the value rises or falls. */
function Flash({value,children}:{value:number|null;children:React.ReactNode}){
 const prev=useRef<number|null>(null),[dir,setDir]=useState('');
 useEffect(()=>{if(value!==null&&prev.current!==null&&value!==prev.current)setDir(value>prev.current?'up':'down');prev.current=value;},[value]);
 return <span key={value??'none'} className={'px '+dir}>{children}</span>;
}

function Chips<T extends string>({value,options,onChange,label,fmt=(x:T)=>x}:{value:T;options:readonly T[];onChange:(v:T)=>void;label:string;fmt?:(x:T)=>string}){
 return <div className="chiprow" role="tablist" aria-label={label}>{options.map(o=><button key={o} role="tab" aria-selected={value===o} className={value===o?'active':''} onClick={()=>onChange(o)}>{fmt(o)}</button>)}</div>;
}

function Heatmap({d,onPick}:{d:Payload;onPick:(t:TF)=>void}){
 const dc=(x:string)=>x==='BULLISH'?'up':x==='BEARISH'?'down':'';
 const lab=(x:string)=>x==='BULLISH'?'Bullish':x==='BEARISH'?'Bearish':'Neutral';
 return <article><div className="sectionhead"><div><h2>Multi-timeframe trend heatmap</h2><p>One row per timeframe: trend, EMA order, momentum (RSI + MACD), structure (confirmed swings), volatility and how many strategy families agree. Click a row to analyse that timeframe.</p></div></div>
  <div className="tablewrap"><table className="heat stack"><thead><tr><th>Timeframe</th><th>Trend</th><th>EMA alignment</th><th>Momentum</th><th>Structure</th><th>Volatility</th><th>Families agree</th><th>Overall</th></tr></thead>
   <tbody>{d.heatmap.map((r,ri)=><tr key={r.tf} style={{...stagger(ri),cursor:'pointer'}} className={'rowin '+(r.tf===d.tf?'next':'')} onClick={()=>onPick(r.tf as TF)}>
    <td data-label="Timeframe"><strong>{r.tf}</strong>{r.stale&&<span className="badge stale" title={r.error??'Data stale'}>STALE</span>}<small>{r.regime}</small></td>
    {r.regime==='Insufficient data'?<td colSpan={7} data-label="Status" className="muted">Not enough completed candles{r.error?` (${r.error})`:''}. Missing data is never filled in.</td>:<>
    <td data-label="Trend" className={dc(r.trend)}>{lab(r.trend)}</td><td data-label="EMA alignment">{r.emaAlignment}</td><td data-label="Momentum" className={dc(r.momentum)}>{lab(r.momentum)}</td>
    <td data-label="Structure" className={dc(r.structureDir)}>{r.structure}</td><td data-label="Volatility">{r.volatility}</td>
    <td data-label="Family agreement">{r.familyAgreement.total?`${r.familyAgreement.agree} of ${r.familyAgreement.total}`:'—'}</td><td data-label="Overall" className={'bias '+dc(r.overall)}>{lab(r.overall)}</td></>}
   </tr>)}</tbody></table></div></article>;
}

function Consensus({d}:{d:Payload}){
 const c=d.consensus,pct=useCount(c.score===null?50:50+c.score/2,900,50);
 return <article><div className="sectionhead"><h2>Consensus</h2><small>EXPERIMENTAL · NOT A WIN PROBABILITY</small></div>
  <div key={c.label} className={'bigbias pop '+cls(c.label)}>{word(c.label)}{c.score!==null&&<span> {c.score>0?'+':''}{c.score}</span>}</div>
  <div className="scorebar" aria-hidden><span style={{left:`${pct}%`}}/></div>
  <div className="tablewrap"><table className="compact"><tbody>{c.breakdown.map(b=><tr key={b.name}><td>{b.name}</td><td className="num">{Math.round(b.weight*100)}%</td><td className={'num '+(b.value&&b.value>0?'up':b.value&&b.value<0?'down':'')}>{b.value===null?'n/a':b.value>0?'bullish':b.value<0?'bearish':'neutral'}</td><td className="muted">{b.detail}</td></tr>)}</tbody></table></div>
  {c.agreements.length>0&&<><strong>Agreeing</strong><ul className="list">{c.agreements.map(a=><li key={a}>{a}</li>)}</ul></>}
  {c.conflicts.length>0&&<><strong className="down">Conflicts / filters</strong><ul className="list">{c.conflicts.map(a=><li key={a}>{a}</li>)}</ul></>}
  <p className="muted">{c.note} Similar strategies are grouped into families and counted once. Weights are the specification's defaults and are unvalidated.</p></article>;
}


const pct=(x:number|null|undefined,d=1)=>x===null||x===undefined?'—':`${x>=0?'+':''}${(x*100).toFixed(d)}%`;
const price=(v:number|null|undefined)=>v===null||v===undefined?'—':v.toLocaleString('en-US',{maximumFractionDigits:v<100?4:2});
const dayPkt=(iso:string|null|undefined)=>iso?new Date(iso).toLocaleDateString('en-GB',{timeZone:'Asia/Karachi',day:'2-digit',month:'short',year:'numeric'}):'—';
const dcls=(x:string)=>x==='BULLISH'||x==='Bullish'?'up':x==='BEARISH'||x==='Bearish'?'down':'';

/** Separate bias scores for scalping / intraday / swing / strategic. They are deliberately NOT averaged into one number. */
function Layers({d}:{d:Payload}){
 const L=d.layers,n=d.layerNote;
 return <article><div className="sectionhead"><div><h2>Timeframe layers</h2><p>Each layer has its own bias, so a short-term move never silently overrides the major trend (and vice versa).</p></div><small>NOT AVERAGED</small></div>
  <p className={'layernote '+n.status}>{n.text}</p>
  <div className="tablewrap"><table className="heat stack"><thead><tr><th>Layer</th><th>Role</th><th>Timeframes</th><th>Bias</th><th>Score</th><th>Strategy families</th></tr></thead>
   <tbody>{L.map(l=><tr key={l.name}><td data-label="Layer"><strong>{l.name}</strong></td><td data-label="Role" className="muted">{l.role}</td>
    <td data-label="Timeframes">{l.parts.length?l.parts.map(p=><span key={p.tf} className={'tfchip '+dcls(p.overall)} onClick={()=>{}}>{p.tf}</span>):<span className="muted">no data</span>}</td>
    <td data-label="Bias" className={'bias '+dcls(l.label)}>{l.label}</td><td data-label="Score" className="num">{l.score===null?'—':`${l.score>0?'+':''}${l.score}`}</td>
    <td data-label="Families">{l.families.length?l.families.map(f=>`${f.family}: ${f.direction.toLowerCase()}`).join(' · '):<span className="muted">none directional</span>}</td></tr>)}</tbody></table></div>
  <p className="muted">Score = share of agreeing timeframe readings and strategy families (one vote per family), from −100 to +100. It is an evidence summary, not a probability.</p></article>;
}

type Weekly={at:string;assets:Record<'BTC'|'GOLD',{symbol:string;source:string;note:string;candles:number;stale:boolean;freshness:string;outlook:any}>};
/** Weekly market outlook for both assets: major trend, stage, EMA alignment, breakout levels, momentum and upcoming events. */
function WeeklyOverview(){
 const [w,setW]=useState<Weekly|null>(null),[err,setErr]=useState('');
 useEffect(()=>{let live=true;const f=async()=>{try{const r=await fetch('/api/strategies/weekly');if(!r.ok)throw Error(`HTTP ${r.status}`);const j=await r.json();if(live){setW(j);setErr('');}}catch(e){if(live)setErr(String((e as Error).message));}};void f();const i=setInterval(()=>{if(!document.hidden)void f();},120000);return()=>{live=false;clearInterval(i);};},[]);
 if(!w)return <article><div className="sectionhead"><h2>Weekly market outlook</h2></div>{err?<p className="warning">Weekly outlook unavailable ({err}).</p>:<div className="skel-wrap"><div className="skeleton" style={{width:'70%'}}/><div className="skeleton" style={{width:'50%'}}/></div>}</article>;
 return <article><div className="sectionhead"><div><h2>Weekly market outlook</h2><p>Major trend and structure from completed weekly candles only. The forming week is never used, and weekly context is kept apart from M1/M3 scalping signals.</p></div></div>
  <div className="weekgrid">{(['GOLD','BTC'] as const).map(a=>{const x=w.assets[a],o=x.outlook;
   return <div key={a} className="weekcol"><h3>{a==='BTC'?'Bitcoin · BTC/USD':'Gold · XAU/USD'}</h3><small className="muted">{x.source} · {x.candles} weekly candles · {x.freshness}</small>
    {!o.available?<p className="warning">{o.reason}</p>:<>
     <div className="stratstate"><span className={'bias '+dcls(o.weeklyTrend)}>{o.weeklyTrend==='BULLISH'?'Bullish':o.weeklyTrend==='BEARISH'?'Bearish':'Neutral'} weekly trend</span><span className="muted">last completed week {dayPkt(o.lastCompletedWeek)}</span></div>
     <table className="compact kv"><tbody>
      <tr><td>Stage Analysis</td><td>{o.stage?`${o.stage.name} · ${o.stage.weeks} wk (was ${o.stage.previous??'n/a'})`:'not resolved yet'}</td></tr>
      <tr><td>EMA 10/20/40 alignment</td><td className={dcls(o.emaAlignment.regime)}>{o.emaAlignment.regime}</td></tr>
      <tr><td>20-week breakout levels</td><td>above {price(o.breakout.resistance20)} ({o.breakout.distanceUpPct>0?'+':''}{o.breakout.distanceUpPct}%) · below {price(o.breakout.support20)} ({o.breakout.distanceDownPct}%)</td></tr>
      <tr><td>Channel status</td><td>{o.breakout.status}</td></tr>
      <tr><td>Momentum 13 / 26 / 52 weeks</td><td>{o.momentum?`${pct(o.momentum.m13)} · ${pct(o.momentum.m26)} · ${pct(o.momentum.m52)} → ${o.momentum.label} (${o.momentum.score})`:'needs 53 weekly closes'}</td></tr>
      <tr><td>Previous week high / low</td><td>{price(o.previousWeek.high)} / {price(o.previousWeek.low)}</td></tr>
      <tr><td>Major weekly resistance / support</td><td>{price(o.structure.resistance)} / {price(o.structure.support)}</td></tr>
     </tbody></table>
     {o.stage&&<p className="muted"><b>Next stage change:</b> {o.stage.next}</p>}
     <strong>Recent regime changes</strong>
     {o.regimeChanges.length?<ul className="list">{o.regimeChanges.slice(0,5).map((c:any,i:number)=><li key={i}>{c.date}: {c.what}</li>)}</ul>:<p className="muted">None in the loaded history.</p>}
     <strong>Upcoming high-impact events</strong>
     {o.upcomingEvents.length?<ul className="list">{o.upcomingEvents.map((e:any,i:number)=><li key={i}>{e.title} · {dayPkt(e.time)}{e.precision==='date'?' (time unknown)':''}</li>)}</ul>:<p className="muted">None listed in the calendar.</p>}
    </>}
    <p className="muted">{x.note}</p></div>;})}</div>
  <p className="muted">Experimental context, not investment advice. Contextual news does not automatically invalidate a weekly trend.</p></article>;
}

type BtStat={signals:number;closed:number;wins:number;losses:number;open:number;winRate:number|null;avgR:number|null;expectancy:number|null;netExpectancy:number|null;profitFactor:number|null;maxDrawdownR:number|null;avgHoldBars:number|null;sufficient:boolean};
type BtRes={strategyId:string;variant:string;period:{from:number|null;to:number|null;candles:number};costAtr:number;overall:BtStat;inSample:BtStat;outOfSample:BtStat;byDirection:Record<string,BtStat>;bySession:Record<string,BtStat>;byRegime:Record<string,BtStat>;notes:string[];validation:string;error?:string};
const f2=(x:number|null)=>x===null?'—':String(x);
function BtRow({label,s}:{label:string;s:BtStat}){return <tr><td>{label}</td><td className="num">{s.signals}</td><td className="num">{s.closed}</td><td className="num">{s.winRate===null?'withheld':`${s.winRate}%`}</td><td className="num">{f2(s.expectancy)}</td><td className="num">{f2(s.netExpectancy)}</td><td className="num">{f2(s.profitFactor)}</td><td className="num">{f2(s.maxDrawdownR)}</td><td className="num">{f2(s.avgHoldBars)}</td></tr>;}
/** On-demand historical replay of one strategy on the candles currently loaded, with a simulated (not real) cost. */
function Backtest({asset,tf,id}:{asset:string;tf:TF;id:string}){
 const [d,setD]=useState<{results:BtRes[];source:string}|null>(null),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 const run=async()=>{setBusy(true);try{const r=await fetch(`/api/strategies/backtest?asset=${asset}&tf=${tf}&id=${id}`);if(!r.ok)throw Error(`HTTP ${r.status}`);setD(await r.json());setErr('');}catch(e){setErr(String((e as Error).message));}finally{setBusy(false);}};
 return <div className="backtest"><h4>Backtest ({tf}, loaded candles)</h4>
  <button onClick={()=>void run()} disabled={busy}>{busy?'Replaying…':d?'Run again':'Run backtest'}</button>{err&&<p className="warning">{err}</p>}
  {d&&d.results.map(r=>r.error?<p key={r.variant} className="warning">{r.error}</p>:<div key={r.variant}>
   <p><b>{r.variant==='fixed-target'?'Fixed targets (TP1)':'Trailing exit (strategy exit rule)'}</b> · {r.period.candles} candles · validation <b>{r.validation}</b> · simulated cost {r.costAtr} ATR</p>
   <div className="tablewrap"><table className="compact"><thead><tr><th>Slice</th><th>Signals</th><th>Closed</th><th>Win rate</th><th>Expectancy R</th><th>Net of cost R</th><th>Profit factor</th><th>Max DD R</th><th>Avg hold</th></tr></thead><tbody>
    <BtRow label="All" s={r.overall}/><BtRow label="Earlier 70% (in-sample)" s={r.inSample}/><BtRow label="Latest 30% (out-of-sample)" s={r.outOfSample}/>
    {Object.entries(r.byDirection).map(([k,v])=><BtRow key={k} label={k} s={v}/>)}{Object.entries(r.bySession).map(([k,v])=><BtRow key={k} label={k} s={v}/>)}{Object.entries(r.byRegime).map(([k,v])=><BtRow key={k} label={`Regime: ${k}`} s={v}/>)}</tbody></table></div>
   <ul className="list">{r.notes.map((n,i)=><li key={i+n}>{n}</li>)}</ul></div>)}
  {!d&&<p className="muted">Replays the strategy on the candles loaded right now. A short window can say very little: win rates stay hidden below 30 closed trades.</p>}</div>;
}

function Card({c,d,i,open,onToggle,toggles,setToggles,onMute,isMuted}:{c:StrategyCard;i:number;d:Payload;open:boolean;onToggle:()=>void;toggles:Toggles;setToggles:(t:Toggles)=>void;onMute:()=>void;isMuted:boolean}){
 const r=c.result,[sl,tone]=r?STATUS[r.status]??[r.status,'muted']:['—','muted'],lv=r?.levels??null;
 const usable=c.runnable&&c.enabled;
 return <article className={'stratcard rise '+(usable?'':'dim')} style={stagger(i)}>
  <div className="sectionhead"><div><h3>{c.name}</h3><div className="badges"><span className="badge">{c.platform}</span><span className="badge both">{c.category}</span>{c.verification!=='proposed'&&<span className="badge" title={c.sourceNote}>{VERIF[c.verification]??c.verification}</span>}{!c.consensus&&<span className="badge" title="Does not contribute to the consensus score">Not in consensus</span>}<span className="badge" title="Execution timeframe and the higher timeframes it is confirmed on">Exec {d.tf}{c.htfNeeded.length?` · Confirm ${c.htfNeeded.join(', ')}`:''}</span>{c.needsVolume&&<span className="badge" title="Needs real traded volume">Volume-based</span>}</div></div>
   {usable&&<label className="check" title="Mute alerts for this strategy"><input type="checkbox" checked={!isMuted} onChange={onMute}/> Alerts</label>}</div>
  {!usable?<p className="muted">{!c.runnable?c.sourceNote:'Disabled by an administrator.'}</p>
   :!c.supportsSelectedTf?<p className="muted">Not available on {d.tf}. Supports: {c.supportedTfs.join(', ')} (default {c.defaultTf}).</p>
   :r&&<>
    <div className="stratstate"><span className={'bias '+cls(r.direction)}>{r.direction==='NEUTRAL'?'No direction':r.direction==='BULLISH'?'Bullish':'Bearish'}</span><span className={'statuspill '+tone+(r.status==='confirmed'||r.status==='active-paper-signal'?' pulse':'')}>{sl}</span>
     {r.strength!==null&&<span className="muted" title="Share of this strategy's own conditions currently met. Not a probability.">{r.strength}% of conditions met</span>}
     {r.falseBreakout&&r.falseBreakout!=='none'&&<span className="badge stale" title="Price broke the prior 20-candle range intrabar but closed back inside">⚠ Suspected false breakout ({r.falseBreakout==='bull-trap'?'upside':'downside'})</span>}</div>
    {r.status==='insufficient-data'||r.status==='data-stale'||r.status==='market-closed'||r.status==='expired'||r.status==='warming-up'?<p className="muted">{r.note}</p>:null}
    {c.news?.blocked&&<p className="warning">⚠ High news risk: {c.news.info}. Signals are blocked until fresh candles close after the release.</p>}
    {c.news&&!c.news.blocked&&c.news.info&&<p className="muted">{c.news.info}</p>}
    {c.dataNote&&<p className="muted datanote">ⓘ {c.dataNote}</p>}
    <ul className="checks">{r.checks.map((k,i)=><li key={i} style={stagger(i)} className={'chk '+(k.ok?'ok':'miss')}>{k.ok?'✓':'✗'} {k.label}{k.kind==='confirm'&&<small> · confirmation</small>}</li>)}</ul>
    {r.details&&r.details.length>0&&<dl className="kvlist">{r.details.map(x=><div key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl>}
    {lv&&<div className="levels"><span>Entry <b>{money(lv.entry)}</b></span><span className="down">SL <b>{money(lv.stopLoss)}</b></span><span className="up">TP1 <b>{money(lv.takeProfit1)}</b></span>{lv.takeProfit2!==null&&<span className="up">TP2 <b>{money(lv.takeProfit2)}</b></span>}{lv.takeProfit3!==null&&<span className="up">TP3 <b>{money(lv.takeProfit3)}</b></span>}<span>R:R <b>{lv.riskReward??'—'}</b></span></div>}
    <small className="muted">{lv?'Hypothetical analytical levels, not an order. ':''}Last signal: {pkt(r.signalTime)} PKT · {c.paper.closed} closed paper trade{c.paper.closed===1?'':'s'}{c.paper.winRate!==null?` · win rate ${c.paper.winRate}% (n=${c.paper.closed})`:' · win rate withheld (sample too small)'}</small>
    <small className="muted metaline">Last completed candle {pkt(c.lastCandle)} PKT · evaluated {pkt(Date.parse(d.at))} PKT · data: {d.instrument.label} · regime: {d.regime?.regime??'—'} · validation: {c.signal?.validationStatus??'UNTESTED'}</small>
    <div className="more"><button onClick={onToggle} aria-expanded={open}>{open?'Hide details & chart':'Details & chart'}</button></div>
    {open&&<div className="stratdetail">
     <StrategyChart bars={d.chart} overlays={r.overlays} levels={lv} toggles={toggles}/>
     <div className="chartctl">{(['indicators','zones','levels','markers'] as const).map(k=><label key={k} className="check"><input type="checkbox" checked={toggles[k]} onChange={e=>setToggles({...toggles,[k]:e.target.checked})}/> {k==='zones'?'TP / SL zones':k[0].toUpperCase()+k.slice(1)}</label>)}</div>
     <div className="two"><div><h4>Rules</h4><ol className="list">{c.rules.map((x,i)=><li key={i+x}>{x}</li>)}</ol><p className="muted">{r.note}</p>
       {r.invalidations.length>0&&<><h4>Invalidation</h4><ul className="list">{r.invalidations.map((x,i)=><li key={i+x}>{x}</li>)}</ul></>}
       {r.conflicts.length>0&&<><h4>Missing / conflicting</h4><ul className="list">{r.conflicts.map((x,i)=><li key={i+x}>{x}</li>)}</ul></>}</div>
      <div><h4>Current values</h4><table className="compact"><tbody>{Object.entries(r.indicators).map(([k,v])=><tr key={k}><td>{k.replace(/_/g,' ')}</td><td className="num">{v===null?'—':v}</td></tr>)}</tbody></table>
       <h4>Parameters (v{c.version})</h4><table className="compact"><tbody>{Object.entries(c.params).map(([k,v])=><tr key={k}><td>{k}</td><td className="num">{String(v)}</td></tr>)}{!Object.keys(c.params).length&&<tr><td colSpan={2} className="muted">None</td></tr>}</tbody></table></div></div>
     <h4>Paper-trading record ({d.tf}, this strategy)</h4><p className="muted">{c.paper.note}{c.paper.closed>0&&` Closed: ${c.paper.closed} (${c.paper.wins} TP / ${c.paper.losses} SL), avg ${c.paper.avgR??'—'}R, ${c.paper.open} open, ${c.paper.expired} expired.`} Simulated; TP and SL inside one candle counts as a loss.</p>
     {c.recentPaper.length>0&&<div className="tablewrap"><table className="compact"><thead><tr><th>Signal (PKT)</th><th>Dir</th><th>Entry</th><th>Outcome</th></tr></thead><tbody>{c.recentPaper.map(p=><tr key={p.key}><td>{pkt(p.signalTime)}</td><td className={cls(p.direction)}>{p.direction==='BULLISH'?'Buy':'Sell'}</td><td className="num">{money(p.entry)}</td><td>{p.outcome==='open'?'open':p.outcome==='tp'?`TP (+${p.r}R)`:p.outcome==='sl'?'SL (−1R)':'expired'}{p.observedLate&&<small> · recorded late</small>}</td></tr>)}</tbody></table></div>}
     {r.history.length>0&&<><h4>Historical signals (latest {Math.min(8,r.history.length)}, from the loaded candles)</h4><div className="tablewrap"><table className="compact"><thead><tr><th>Candle (PKT)</th><th>Dir</th><th>Entry</th><th>Stop</th><th>TP1</th></tr></thead><tbody>{r.history.slice(-8).reverse().map(h=><tr key={h.time}><td>{pkt(h.time)}</td><td className={cls(h.direction)}>{h.direction==='BULLISH'?'Buy':'Sell'}</td><td className="num">{money(h.entry)}</td><td className="num">{money(h.stopLoss)}</td><td className="num">{money(h.takeProfit1)}</td></tr>)}</tbody></table></div></>}
     {c.platform==='MarketPulse'&&<Backtest asset={d.asset} tf={d.tf} id={c.id}/>}
     {c.sources.length>0&&<><h4>Methodology references</h4><ul className="list">{c.sources.map(x=><li key={x.url}><a href={x.url} target="_blank" rel="noreferrer noopener">{x.label}</a></li>)}</ul><p className="muted">References explain the general method. Blue Shark Market Pulse does not copy their code, and their win-rate claims are not evidence for these parameters.</p></>}
     {c.sourceNote&&<p className="muted"><b>Source / verification:</b> {c.sourceNote}</p>}
    </div>}
   </>}
 </article>;
}

export default function Strategies(){
 const {enabled:sound}=useSound();
 const [asset,setAsset]=useState<Asset>('BTC'),[tf,setTf]=useState<TF>('M15'),[d,setD]=useState<Payload|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[live,setLive]=useState<LivePrices|null>(null);
 const [open,setOpen]=useState<string|null>(null),[toggles,setToggles]=useState<Toggles>({indicators:true,zones:true,levels:true,markers:true});
 const [fCat,setFCat]=useState('ALL'),[fDir,setFDir]=useState('ALL'),[fStatus,setFStatus]=useState('ALL'),[fVer,setFVer]=useState('ALL'),[fPlat,setFPlat]=useState('ALL'),[showOff,setShowOff]=useState(false);
 const [mute,setMute]=useState<Record<string,boolean>>({}),[alertsOn,setAlertsOn]=useState(true),[notif,setNotif]=useState('default'),[tick,setTick]=useState(0),[q,setQ]=useState<Quiet>({on:false,from:'22:00',to:'07:00'}),[showOther,setShowOther]=useState(false);
 useEffect(()=>{setMute(muted());setQ(quiet());setAlertsOn(alertsEnabled());setNotif('Notification' in window?Notification.permission:'unsupported');
  const qs=new URLSearchParams(location.search),h=(qs.get('asset')&&qs.get('tf')?`${qs.get('asset')}-${qs.get('tf')}`:location.hash.replace('#','')).split('-'),a=h[0]==='GOLD'?'GOLD':'BTC',t=ALL_TF.find(x=>x===h[1]);setAsset(a);setTf(t??DEFAULT_TF[a]);const o=new URLSearchParams(location.search).get('open');if(o)setOpen(o);},[]);
 useEffect(()=>{history.replaceState(null,'',`#${asset}-${tf}`);},[asset,tf]);
 const load=useCallback(async()=>{
  setBusy(true);
  try{const r=await fetch(`/api/strategies?asset=${asset}&tf=${tf}`);if(!r.ok)throw Error(`Server returned ${r.status}`);const j:Payload=await r.json();setD(j);setErr('');processAlerts(j as never);}
  catch(e){setErr(String((e as Error).message));}finally{setBusy(false);}
 },[asset,tf]);
 useEffect(()=>{setD(null);void load();const every=tf==='M1'||tf==='M3'?15000:30000,i=setInterval(()=>{if(!document.hidden)void load();},every);return()=>clearInterval(i);},[load,tf]);
 // the other asset is monitored in the background so alerts still fire for it
 useEffect(()=>{const other=asset==='BTC'?'GOLD':'BTC',f=async()=>{if(document.hidden||!alertsEnabled())return;try{const r=await fetch(`/api/strategies?asset=${other}&tf=M15`);if(r.ok)processAlerts((await r.json()) as never);}catch{/* next round */}};const t=setTimeout(()=>void f(),8000),i=setInterval(f,60000);return()=>{clearTimeout(t);clearInterval(i);};},[asset]);
 useEffect(()=>{const f=async()=>{if(document.hidden)return;try{const r=await fetch('/api/prices');if(r.ok)setLive(await r.json());}catch{/* keep last */}};void f();const i=setInterval(f,5000);return()=>clearInterval(i);},[]);
 useEffect(()=>{const i=setInterval(()=>setTick(x=>x+1),1000);return()=>clearInterval(i);},[]);
 void tick;

 const cats=useMemo(()=>[...new Set(d?.strategies.map(s=>s.category))].sort(),[d]);
 const shown=useMemo(()=>(d?.strategies??[]).filter(c=>{
  const usable=c.runnable&&c.enabled;if(!usable&&!showOff)return false;
  if(!showOther&&!c.supportedTfs.includes(d!.tf))return false;
  if(fCat!=='ALL'&&c.category!==fCat)return false;if(fVer!=='ALL'&&c.verification!==fVer)return false;
  if(fPlat==='custom'&&c.platform==='Research')return false;if(fPlat==='research'&&c.platform!=='Research')return false;
  if(fDir!=='ALL'&&c.result?.direction!==fDir)return false;
  if(fStatus==='setups'&&!(c.result&&['confirmed','active-paper-signal','potential-setup','awaiting-confirmation'].includes(c.result.status)))return false;
  if(fStatus==='confirmed'&&!(c.result&&['confirmed','active-paper-signal'].includes(c.result.status)))return false;
  return true;
 }).sort((a,b)=>+(!!b.result&&['confirmed','active-paper-signal'].includes(b.result.status))-+(!!a.result&&['confirmed','active-paper-signal'].includes(a.result.status))),[d,fCat,fDir,fStatus,fVer,fPlat,showOff,showOther]);
 const hidden=(d?.strategies??[]).filter(c=>!(c.runnable&&c.enabled)).length,otherTf=(d?.strategies??[]).filter(c=>c.runnable&&c.enabled&&!c.supportedTfs.includes(d!.tf)).length;
 const livePrice=live?.prices[asset]?.price??d?.price??null;
 const switchAsset=(a:Asset)=>{setAsset(a);setTf(DEFAULT_TF[a]);setOpen(null);};

 return <div className="shell"><aside><div className="brand shark-brand"><img src="/brand-icon/64" alt="" width={44} height={44}/><div>Blue Shark<span>MARKET PULSE</span></div></div>
  <nav>{[['Overview','overview'],['Markets & signals','markets'],['News','news'],['Calendar','calendar'],['Alerts','alerts']].map(([t,id])=><a key={id} href={'/#'+id}>{t}</a>)}<a href="/strategies" className="active">Strategies</a><a href="/orderflow">Order flow</a><a href="/scripts">Chart scripts</a><a href="/admin/strategies">Strategy admin ↗</a><a href="/admin">Operations ↗</a></nav>
  <div className="sidefoot">PUBLIC DATA / EXPERIMENTAL<br/>Hypothetical levels only<br/>No trading execution</div></aside>
 <main>
  {busy&&<div className="scanbar" aria-hidden/>}
  <header><div><small>MULTI-STRATEGY MARKET SCANNER</small><h1>Strategies</h1><p>Technical setups from completed candles · Pakistan time (PKT)</p></div>
   <div className="actions"><ThemeToggle/>
    <button onClick={()=>{setAlertsEnabled(!alertsOn);setAlertsOn(!alertsOn);}} title="Strategy alerts for new confirmed setups, TP/SL, regime changes and risk warnings">{alertsOn?'🔔 Strategy alerts: on':'🔕 Strategy alerts: off'}</button>
    <button onClick={()=>setSoundEnabled(!sound)} title="Alert sounds for the whole site">{sound?'🔊 Sound: on':'🔇 Sound: off'}</button>
    <button onClick={async()=>{if('Notification' in window)setNotif(await Notification.requestPermission());}} disabled={notif==='granted'||notif==='denied'||notif==='unsupported'}>{notif==='granted'?'🔔 Desktop: on':notif==='denied'?'🚫 Desktop blocked':'🔔 Enable desktop'}</button>
    <button onClick={()=>void load()} disabled={busy}>{busy?'Scanning…':'Rescan'}</button></div></header>

  <div className="selectors"><div><small>ASSET</small><Chips value={asset} options={['BTC','GOLD'] as const} onChange={switchAsset} label="Asset" fmt={x=>x==='BTC'?'Bitcoin · BTC/USD':'Gold · XAU/USD'}/></div>
   <div><small>TIMEFRAME</small><Chips value={tf} options={ALL_TF} onChange={t=>{setTf(t);setOpen(null);}} label="Timeframe"/></div></div>
  {err&&<p className="warning">Could not load strategies ({err}). Showing the last result if available.</p>}
  <p className="muted notice-line">Alerts only run while this page is open, and background tabs may be delayed. Nothing here places or modifies broker orders.</p>
  <div className="quiet"><label className="check"><input type="checkbox" checked={q.on} onChange={e=>{const n={...q,on:e.target.checked};setQ(n);setQuiet(n);}}/> Quiet hours (Pakistan time)</label>
   <input type="time" aria-label="Quiet hours start" value={q.from} onChange={e=>{const n={...q,from:e.target.value};setQ(n);setQuiet(n);}}/><span>to</span><input type="time" aria-label="Quiet hours end" value={q.to} onChange={e=>{const n={...q,to:e.target.value};setQ(n);setQuiet(n);}}/>
   <span className="muted">{q.on?(inQuietHours()?'Active now: alerts are still listed but make no sound or popup.':'Alerts are silent during this window.'):'Off'}</span></div>

  {!d?<article><div className="skel-wrap"><div className="skeleton" style={{width:'60%'}}/><div className="skeleton" style={{width:'80%'}}/><div className="skeleton" style={{width:'70%'}}/></div></article>:<div key={d.asset+d.tf} className="fadein">
   <article className="overview"><div className="kpis">
    <div><small>PRICE</small><strong><Flash value={livePrice}>{money(livePrice)}</Flash></strong><span className="muted">{live?.prices[asset]?'live':'last candle close'}</span></div>
    <div><small>MARKET BIAS</small><strong className={cls(d.consensus.label)}>{word(d.consensus.label)}</strong></div>
    <div><small>REGIME ({d.tf})</small><strong>{d.regime?.regime??'—'}</strong></div>
    <div><small>SIGNAL STRENGTH</small><strong>{d.consensus.score===null?'—':<CountUp value={Math.abs(d.consensus.score)}/>}<span className="muted">/100</span></strong><span className="muted">evidence, not probability</span></div>
    <div><small>NEWS RISK</small><strong className={d.newsRisk==='HIGH'?'down':d.newsRisk==='MEDIUM'?'warn':''}>{d.newsRisk}</strong></div>
    <div><small>ACTIVE STRATEGIES</small><strong><CountUp value={d.counts.active}/></strong></div>
    <div><small>VALID SETUPS</small><strong><CountUp value={d.counts.validSetups}/></strong></div>
    <div><small>LAST SYNC</small><strong>{AGE(Date.now()-Date.parse(d.at))}</strong><span className={d.freshness?.stale?'down':'muted'}>{d.freshness?.label??'no data'}</span></div></div>
    <p className="muted"><b>Data:</b> {d.instrument.label}. {d.instrument.note}{d.storage.mode==='memory'&&' Paper-trading history is kept in server memory only on this deployment (lost on restart).'}</p></article>
   <section className="two stretch"><Heatmap d={d} onPick={t=>{setTf(t);setOpen(null);}}/><Consensus d={d}/></section>
   <Layers d={d}/>
   {d.tf==='W1'&&<WeeklyOverview/>}

   <article><div className="sectionhead"><div><h2>Strategies on {d.tf} ({shown.length})</h2><p>Each strategy evaluates completed candles only and never repaints. Confirmed signals are recorded as paper trades.</p></div></div>
    <div className="filters wide">
     <select aria-label="Category" value={fCat} onChange={e=>setFCat(e.target.value)}><option value="ALL">All categories</option>{cats.map(c=><option key={c}>{c}</option>)}</select>
     <select aria-label="Direction" value={fDir} onChange={e=>setFDir(e.target.value)}><option value="ALL">Any direction</option><option value="BULLISH">Bullish</option><option value="BEARISH">Bearish</option></select>
     <select aria-label="Status" value={fStatus} onChange={e=>setFStatus(e.target.value)}><option value="ALL">Any status</option><option value="setups">Setups &amp; signals</option><option value="confirmed">Confirmed / active only</option></select>
     <select aria-label="Verification" value={fVer} onChange={e=>setFVer(e.target.value)}><option value="ALL">Any validation</option><option value="verified-port">Verified port</option></select>
     <select aria-label="Origin" value={fPlat} onChange={e=>setFPlat(e.target.value)}><option value="ALL">Custom + research</option><option value="custom">Custom (Exness / TradingView)</option><option value="research">Research-based</option></select>
     <label className="check"><input type="checkbox" checked={showOff} onChange={e=>setShowOff(e.target.checked)}/> Show {hidden} unavailable</label><label className="check"><input type="checkbox" checked={showOther} onChange={e=>setShowOther(e.target.checked)}/> Also show {otherTf} that run on other timeframes</label></div>
    {d.newsWindowRules[d.tf]&&<p className="muted"><b>News window on {d.tf}:</b> Blue Shark Market Pulse strategies keep monitoring but are blocked {d.newsWindowRules[d.tf]!.before} min before and {d.newsWindowRules[d.tf]!.after} min after a high-impact release, until fresh candles close. {d.newsWindows[d.tf]?.blocked?<b className="down">Active now: {d.newsWindows[d.tf].info}.</b>:null}</p>}
    <div className="stratgrid">{shown.map((c,ci)=><Card key={c.id} i={ci} c={c} d={d} open={open===c.id} onToggle={()=>setOpen(open===c.id?null:c.id)} toggles={toggles} setToggles={setToggles} isMuted={!!mute[c.id]} onMute={()=>{setMuted(c.id,!mute[c.id]);setMute(muted());}}/>)}
     {!shown.length&&<p>No strategies match these filters on {d.tf}.</p>}</div></article>
  </div>}
  <footer>Experimental technical analysis for decision support, not investment advice. No strategy here has been backtested or shown to be profitable; "UNTESTED" strategies are shown with their paper-trading sample size. Win rates appear only after 30 closed paper trades. Prices come from public markets, not the Exness feed, and can differ from your Exness chart.</footer>
 </main></div>;
}
void (null as unknown as StrategyResult);
