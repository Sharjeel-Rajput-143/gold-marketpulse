import {useId} from 'react';

export function HealthRing({value,label}:{value:number|null;label:string}){
 const valid=value!==null&&Number.isFinite(value)&&value>=0&&value<=100;
 return <svg className="terminal-ring" viewBox="0 0 40 40" role="img" aria-label={valid?label+': '+value+'%':label+': unavailable'}>
  <circle className="terminal-track" cx="20" cy="20" r="16" fill="none" strokeWidth="4"/>
  {valid&&<circle className="terminal-ring-value" cx="20" cy="20" r="16" fill="none" strokeWidth="4" pathLength="100" strokeDasharray={value+' 100'} strokeLinecap="round" transform="rotate(-90 20 20)"/>}
 </svg>;
}
export function PriceChart({values,label}:{values:number[];label:string}){
 const id=useId().replace(/[^a-zA-Z0-9_-]/g,'');
 // Do not silently bridge missing observations or invent points.
 const valid=values.length>=2&&values.every(v=>Number.isFinite(v)&&v>0);
 if(!valid)return <div className="terminal-chart-empty">Chart unavailable</div>;
 const data=values.slice(-48),min=Math.min(...data),max=Math.max(...data),span=max-min;
 const point=(v:number,i:number)=>[8+i/(data.length-1)*304,span?78-(v-min)/span*64:46];
 const points=data.map(point),line=points.map(p=>p.join(',')).join(' '),last=points.at(-1)!;
 const change=(data.at(-1)!/data[0]-1)*100;
 const tone=change>0?'up':change<0?'down':'muted';
 return <figure className={'terminal-price '+tone} aria-label={label}>
  <figcaption><span>{label}</span><strong>{change>=0?'+':''}{change.toFixed(2)}%</strong></figcaption>
  <svg viewBox="0 0 320 90" preserveAspectRatio="none" role="img" aria-label={label+', '+data.length+' closing prices, change '+change.toFixed(2)+'%'}>
   <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".22"/><stop offset="100%" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
   {[14,46,78].map(y=><line key={y} className="terminal-gridline" x1="8" x2="312" y1={y} y2={y}/>)}
   <polygon points={'8,90 '+line+' 312,90'} fill={'url(#'+id+')'}/>
   <polyline className="terminal-line" points={line} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
   <circle cx={last[0]} cy={last[1]} r="3" fill="currentColor"/>
  </svg>
 </figure>;
}
export function RangeHistory({rows}:{rows:{day:string;size:number;move:number}[]}){
 const values=rows.filter(r=>Number.isFinite(r.size)&&r.size>=0&&Number.isFinite(r.move)).slice().sort((a,b)=>a.day.localeCompare(b.day)).slice(-10);
 if(!values.length)return <p className="muted">No completed session ranges.</p>;
 const max=Math.max(0,...values.map(r=>r.size));
 return <figure className="terminal-range" aria-label="Completed session ranges">
  <figcaption><span>Recent session ranges</span><small>USD · PAXG proxy</small></figcaption>
  <div className="terminal-bars">{values.map((r,i)=><div key={r.day} className="terminal-barcol"><div className="terminal-bartrack"><span className={'terminal-bar '+(r.move>0?'up':r.move<0?'down':'muted')} style={{height:(max?r.size/max*100:0)+'%',animationDelay:(i*35)+'ms'}} title={r.day+': range $'+r.size.toFixed(2)+', net '+r.move.toFixed(2)}/></div><small>{r.day.slice(5)}</small></div>)}</div>
  <small>Bar height = range · Green/red = net session move</small>
 </figure>;
}
export function OutcomeBar({correct,wrong,flat,missed}:{correct:number;wrong:number;flat:number;missed:number}){
 const segments=[{name:'Correct',n:correct,tone:'correct'},{name:'Wrong',n:wrong,tone:'wrong'},{name:'Flat',n:flat,tone:'flat'},{name:'Missed',n:missed,tone:'missed'}],total=segments.reduce((s,x)=>s+x.n,0);
 if(!total)return <p className="muted">Awaiting evaluated calls.</p>;
 return <figure className="terminal-outcomes"><figcaption><span>Recorded outcomes</span><small>{total} settled or missed</small></figcaption><div className="terminal-segments" role="img" aria-label={segments.map(x=>x.name+' '+x.n).join(', ')}>{segments.map(x=>x.n>0&&<span key={x.name} className={x.tone} style={{width:(x.n/total*100)+'%'}}/>)}</div><div className="terminal-legend">{segments.map(x=><span key={x.name}><i className={x.tone}/>{x.name} {x.n}</span>)}</div></figure>;
}

/** Actual OHLC, never a candlestick reconstructed from close-only points. */
export function CandleChart({candles,label}:{candles:{t:number;o:number;h:number;l:number;c:number}[];label:string}){
 const rows=candles.slice(-48);
 if(rows.length<2||rows.some(b=>![b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)||b.l<=0||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)))return <div className="terminal-chart-empty">Candles unavailable</div>;
 const lo=Math.min(...rows.map(b=>b.l)),hi=Math.max(...rows.map(b=>b.h)),span=hi-lo||1,step=304/rows.length;
 const y=(v:number)=>hi===lo?65:10+(hi-v)/span*110;
 return <figure className="terminal-candles"><figcaption>{label}</figcaption><svg viewBox="0 0 320 132" preserveAspectRatio="none" role="img" aria-label={label+', '+rows.length+' bars'}>
 {[10,65,120].map(v=><line key={v} className="terminal-gridline" x1="8" x2="312" y1={v} y2={v}/>)}
 {rows.map((b,i)=>{const x=8+(i+.5)*step,color=b.c>=b.o?'var(--green)':'var(--red)';return <g key={b.t}><title>{new Date(b.t).toISOString()} · O {b.o.toFixed(2)} H {b.h.toFixed(2)} L {b.l.toFixed(2)} C {b.c.toFixed(2)}</title><line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} stroke={color}/><rect x={x-step*.32} y={Math.min(y(b.o),y(b.c))} width={step*.64} height={Math.max(1,Math.abs(y(b.o)-y(b.c)))} fill={color}/></g>})}
 </svg><div className="terminal-candle-axis"><small>{new Date(rows[0].t).toLocaleTimeString('en-PK',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit'})}</small><small>{lo.toFixed(2)} – {hi.toFixed(2)}</small><small>{new Date(rows.at(-1)!.t).toLocaleTimeString('en-PK',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit'})} PKT</small></div></figure>;
}
