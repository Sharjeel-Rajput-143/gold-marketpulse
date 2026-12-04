'use client';
import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {DEMO_SCENARIOS,demoFrame,DEMO_TICK_MS,type DemoScenario} from '../lib/pricing-demo';
type Frame=ReturnType<typeof demoFrame>;
function CandleScene({frame,background=false}:{frame:Frame;background?:boolean}){
 const {candles,progress}=frame,last=candles.at(-1)!;
 const low=Math.min(...candles.map(c=>c.low)),high=Math.max(...candles.map(c=>c.high)),pad=Math.max((high-low)*.12,last.close*.0005);
 const min=low-pad,max=high+pad,y=(p:number)=>170-(p-min)/(max-min)*152;
 const price=last.close.toFixed(2),tone=last.close>=last.open?'var(--green)':'var(--red)';
 return <svg className={background?'bs-demo-background':'bs-demo-chart bs-running-chart'} viewBox="0 0 620 205" preserveAspectRatio={background?'xMidYMid slice':'xMidYMid meet'} aria-hidden="true">
 {[22,58,94,130,166].map(v=><line key={v} x1="0" y1={v} x2="620" y2={v} stroke="currentColor" strokeOpacity=".19" strokeDasharray="4 6"/>)}
 {[0,1,2,3,4,5,6,7].map(i=><line key={i} x1={i*76-progress*28} y1="8" x2={i*76-progress*28} y2="181" stroke="currentColor" strokeOpacity=".10"/>)}
 <g>{candles.map((c,i)=>{const x=22+i*28-progress*28,color=c.close>=c.open?'var(--green)':'var(--red)';return <g key={c.index}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1.8"/><rect x={x-7} y={Math.min(y(c.open),y(c.close))} width="14" height={Math.max(1.8,Math.abs(y(c.open)-y(c.close)))} rx="1.3" fill={color}/></g>})}</g>
 <line x1="0" x2="550" y1={y(last.close)} y2={y(last.close)} stroke={tone} strokeDasharray="4 4" strokeOpacity=".85"/>
 {!background&&<><rect x="550" y={y(last.close)-11} width="67" height="22" rx="4" fill="var(--panel)" stroke={tone}/><text x="583.5" y={y(last.close)+4} textAnchor="middle" fontSize="12" fontWeight="600" fill={tone}>{price}</text><line x1="0" y1="181" x2="620" y2="181" stroke="var(--border)"/><text x="10" y="197" fill="var(--muted)" fontSize="10">Earlier candles</text><text x="520" y="197" textAnchor="end" fill="var(--muted)" fontSize="10">Forming candle</text><circle cx={22+17*28-progress*28} cy={y(last.close)} r="2.4" fill={tone}/></>}
 </svg>;
}
export default function PricingExperience({children}:{children:ReactNode}){
 const [id,setId]=useState<DemoScenario['id']>('gold-up'),[tick,setTick]=useState(0),[paused,setPaused]=useState(false),[reduced,setReduced]=useState(false);
 const scenario=DEMO_SCENARIOS.find(s=>s.id===id)??DEMO_SCENARIOS[0],frame=useMemo(()=>demoFrame(scenario,tick),[scenario,tick]);
 useEffect(()=>{const m=matchMedia('(prefers-reduced-motion: reduce)'),sync=()=>setReduced(m.matches);sync();m.addEventListener('change',sync);return()=>m.removeEventListener('change',sync)},[]);
 useEffect(()=>{if(paused||reduced)return;const timer=setInterval(()=>{if(!document.hidden)setTick(t=>t+1)},DEMO_TICK_MS);return()=>clearInterval(timer)},[paused,reduced]);
 const color=scenario.step>0?'up':scenario.step<0?'down':'muted';
 return <section className="smp-hero bs-pricing-hero"><CandleScene frame={frame} background/>{children}
 <div className="bs-demo">
 <div className="bs-demo-heading"><div className="bs-demo-brand"><div><small>BLUESHARK TRADING ASSISTANT</small><h2>From market data to a clearer decision</h2></div></div><span className="bs-demo-label">Illustrative demo · Not live data</span></div>
 <div className="bs-demo-tabs" role="group" aria-label="Example market scenario">{DEMO_SCENARIOS.map(s=><button key={s.id} type="button" aria-pressed={id===s.id} onClick={()=>{setId(s.id);setTick(0)}}>{s.asset} · {s.direction}</button>)}<button type="button" onClick={()=>setTick(0)} aria-label="Replay illustrative analysis">Replay ↻</button>{!reduced&&<button type="button" aria-pressed={paused} onClick={()=>setPaused(p=>!p)}>{paused?'Resume chart':'Pause chart'}</button>}</div>
 <div className="bs-demo-flow"><div><small>01 · SCAN</small><strong>{scenario.asset} market</strong><span>Price · News · Trend</span></div><div><small>02 · CHECK</small><strong>Confirm setup</strong><span>Completed candles · Risk</span></div><div className="bs-demo-decision"><small>03 · DIRECTION EXAMPLE</small><strong className={color}>{scenario.step>0?'↑ Bullish':scenario.step<0?'↓ Bearish':'↔ Wait'}</strong><span>{scenario.step===0?'No clear direction':'Conditional bias'}</span></div></div>
 <p className="bs-demo-note">{scenario.note}</p>
 <div className="bs-demo-screen"><div className="bs-demo-charthead"><strong>{scenario.asset} · Simulated market</strong><span className="bs-demo-running"><i className={paused||reduced?'paused':''}/>{paused||reduced?'Paused':'Running demo'}</span><span className={color}>{scenario.direction}</span></div><CandleScene frame={frame}/><div className="bs-demo-clock"><small>{paused||reduced?'Simulation paused':'Next simulated candle in '+frame.seconds+'s'}</small><span className="bs-demo-progress" aria-hidden="true"><i style={{width:frame.progress*100+'%'}}/></span></div><small>Synthetic price index · Loops every 12 minutes · No actual prediction or market prices.</small></div>
 <p className="bs-demo-disclaimer">BlueShark helps traders research opportunities, compare directional evidence and review risk. It does not execute trades or guarantee profit.</p>
 </div></section>;
}
