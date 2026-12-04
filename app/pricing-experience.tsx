'use client';
import {useState,type ReactNode,type CSSProperties} from 'react';
import {DEMO_SCENARIOS,demoCandles,type DemoScenario} from '../lib/pricing-demo';
function CandleScene({scenario,background=false,run}:{scenario:DemoScenario;background?:boolean;run:number}){
 const candles=demoCandles(scenario),min=Math.min(...candles.map(c=>c.low))-2,max=Math.max(...candles.map(c=>c.high))+2;
 const y=(p:number)=>164-(p-min)/(max-min)*145;
 return <svg key={scenario.id+'-'+run} className={background?'bs-demo-background':'bs-demo-chart'} viewBox="0 0 620 185" preserveAspectRatio={background?'xMidYMid slice':'xMidYMid meet'} aria-hidden="true">
 {[22,58,94,130,166].map(v=><line key={v} x1="0" y1={v} x2="620" y2={v} stroke="currentColor" strokeOpacity=".19" strokeDasharray="4 6"/>)}
 {candles.map((c,i)=>{const x=16+i*32,color=c.close>c.open?'var(--green)':'var(--red)';return <g className="bs-demo-candle" key={i} style={{'--candle-delay':(i*90)+'ms'} as CSSProperties}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="2"/><rect x={x-8} y={Math.min(y(c.open),y(c.close))} width="16" height={Math.max(2,Math.abs(y(c.open)-y(c.close)))} rx="2" fill={color}/></g>})}
 <line x1="8" x2="612" y1={y(candles.at(-1)!.close)} y2={y(candles.at(-1)!.close)} stroke="var(--accent)" strokeDasharray="3 5" strokeOpacity=".6"/>
 </svg>;
}
export default function PricingExperience({children}:{children:ReactNode}){
 const [id,setId]=useState<DemoScenario['id']>('gold-up'),[run,setRun]=useState(0);
 const scenario=DEMO_SCENARIOS.find(s=>s.id===id)??DEMO_SCENARIOS[0];
 const color=scenario.step>0?'up':scenario.step<0?'down':'muted';
 return <section className="smp-hero bs-pricing-hero"><CandleScene scenario={scenario} background run={run}/>{children}
 <div className="bs-demo">
 <div className="bs-demo-heading"><div className="bs-demo-brand"><img src="/blueshark-swim.svg" width="64" height="38" alt=""/><div><small>BLUESHARK TRADING ASSISTANT</small><h2>From market data to a clearer decision</h2></div></div><span className="bs-demo-label">Illustrative demo · Not live data</span></div>
 <div className="bs-demo-tabs" role="group" aria-label="Example market scenario">{DEMO_SCENARIOS.map(s=><button key={s.id} type="button" aria-pressed={id===s.id} onClick={()=>{setId(s.id);setRun(r=>r+1)}}>{s.asset} · {s.direction}</button>)}<button type="button" onClick={()=>setRun(r=>r+1)} aria-label="Replay illustrative analysis">Replay ↻</button></div>
 <div className="bs-demo-flow"><div><small>01 · SCAN</small><strong>{scenario.asset} market</strong><span>Price · News · Trend</span></div><div><small>02 · CHECK</small><strong>Confirm setup</strong><span>Completed candles · Risk</span></div><div className="bs-demo-decision"><small>03 · DIRECTION EXAMPLE</small><strong className={color}>{scenario.step>0?'↑ Bullish':scenario.step<0?'↓ Bearish':'↔ Wait'}</strong><span>{scenario.step===0?'No clear direction':'Conditional bias'}</span></div></div>
 <p className="bs-demo-note">{scenario.note}</p>
 <div className="bs-demo-screen"><div className="bs-demo-charthead"><strong>{scenario.asset} · Synthetic candle sequence</strong><span className={color}>{scenario.direction}</span></div><CandleScene scenario={scenario} run={run}/><small>Constructed candles illustrate the chosen scenario. They are not an actual predicted or verified price path.</small></div>
 <p className="bs-demo-disclaimer">BlueShark helps traders research opportunities, compare directional evidence and review risk. It does not execute trades or guarantee profit.</p>
 </div></section>;
}
