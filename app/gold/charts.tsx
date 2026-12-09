'use client';
import {useEffect,useRef,useState} from 'react';
import type {EChartsOption} from 'echarts';
type Bar={timestamp:number;open:number;high:number;low:number;close:number;closed:boolean};
export type GoldFrame={tf:string;status:string;reason:string;bias:string;closedAt:number|null;agreement:number|null;votes:{name:string;direction:string}[];indicators:Record<string,number>|null;bars?:Bar[]};
const avg=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
const clamp=(x:number)=>Math.max(0,Math.min(100,x));
function Graph({title,option}:{title:string;option:EChartsOption|null}){
 const ref=useRef<HTMLDivElement>(null),[error,setError]=useState(false);
 useEffect(()=>{const el=ref.current;if(!el||!option)return;let dead=false,cleanup=()=>{};void import('echarts').then(e=>{if(dead)return;const chart=e.init(el);chart.setOption(option);const ro=new ResizeObserver(()=>chart.resize());ro.observe(el);cleanup=()=>{ro.disconnect();chart.dispose();};}).catch(()=>{if(!dead)setError(true);});return()=>{dead=true;cleanup();};},[option]);
 return <section className="market-mini" style={{minWidth:0}}><h3>{title}</h3>{option?<div ref={ref} style={{height:240,width:'100%'}}/>:<p>Unavailable — insufficient data</p>}{error&&<p>Chart library unavailable</p>}</section>;
}
const axes={axisLabel:{color:'#94a3b8'},splitLine:{lineStyle:{color:'#334155'}}};
function structure(b:Bar[]){
 const marks:{name:string;timestamp:number;value:number;end?:number;other?:number}[]=[];let hi:number|null=null,lo:number|null=null,dir=0;
 for(let i=4;i<b.length;i++){const p=b[i-2],w=b.slice(i-4,i+1);if(w.every(x=>x===p||x.high<p.high))hi=p.high;if(w.every(x=>x===p||x.low>p.low))lo=p.low;
 const x=b[i],prev=b[i-1];if(hi!==null&&x.close>hi&&prev.close<=hi){marks.push({name:dir<0?'CHoCH ↑':'BOS ↑',timestamp:x.timestamp,value:hi});dir=1;hi=null;}if(lo!==null&&x.close<lo&&prev.close>=lo){marks.push({name:dir>0?'CHoCH ↓':'BOS ↓',timestamp:x.timestamp,value:lo});dir=-1;lo=null;}
 if(x.low>b[i-2].high)marks.push({name:'FVG ↑',timestamp:b[i-2].timestamp,end:x.timestamp,value:x.low,other:b[i-2].high});
 if(x.high<b[i-2].low)marks.push({name:'FVG ↓',timestamp:b[i-2].timestamp,end:x.timestamp,value:x.high,other:b[i-2].low});
 }return marks.slice(-12);
}
function Terminal({bars,tf}:{bars:Bar[];tf:string}){
 const ref=useRef<HTMLDivElement>(null),[error,setError]=useState(false);
 useEffect(()=>{const el=ref.current;if(!el||!bars.length)return;let dead=false,cleanup=()=>{};void import('klinecharts').then(k=>{if(dead)return;const c=k.init(el,{styles:'dark'});if(!c)return;c.applyNewData(bars.map(({timestamp,open,high,low,close})=>({timestamp,open,high,low,close})),false);c.createIndicator({name:'EMA',calcParams:[9,20,50]},true,{id:'candle_pane'});
 const closed=bars.filter(x=>x.closed);
 for(const m of structure(closed)){if(m.end!==undefined&&m.other!==undefined){for(const value of [m.value,m.other])c.createOverlay({name:'segment',lock:true,points:[{timestamp:m.timestamp,value},{timestamp:m.end,value}]});}else c.createOverlay({name:'simpleAnnotation',lock:true,points:[{timestamp:m.timestamp,value:m.value}],extendData:m.name});}
 const sessions=[{zone:'Asia/Tokyo',start:9,end:15},{zone:'Europe/London',start:8,end:16},{zone:'America/New_York',start:8,end:17}];
 for(const s of sessions){const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:s.zone,hour:'2-digit',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit'});const groups=new Map<string,Bar[]>();for(const x of closed){const parts=fmt.formatToParts(x.timestamp),get=(t:string)=>parts.find(p=>p.type===t)?.value??'',h=Number(get('hour'));if(h>=s.start&&h<s.end){const day=get('year')+get('month')+get('day');groups.set(day,[...(groups.get(day)??[]),x]);}}const a=[...groups.values()].at(-1);if(a?.length){for(const value of [Math.max(...a.map(x=>x.high)),Math.min(...a.map(x=>x.low))])c.createOverlay({name:'horizontalStraightLine',lock:true,points:[{timestamp:a[0].timestamp,value}]});}}
 const ro=new ResizeObserver(()=>c.resize());ro.observe(el);cleanup=()=>{ro.disconnect();k.dispose(el);};}).catch(()=>{if(!dead)setError(true);});return()=>{dead=true;cleanup();};},[bars,tf]);
 return <section className="market-mini"><h3>XAU/USD · {tf} · Exness candles</h3>{bars.length?<div ref={ref} style={{width:'100%',height:420}}/>:<p>Exness candles unavailable</p>}{error&&<p>Chart unavailable</p>}<small>EMA 9/20/50 · confirmed swing BOS/CHoCH · FVG boundaries · observed Tokyo/London/New York session extremes (partial history possible)</small></section>;
}
export default function GoldCharts({frames}:{frames:GoldFrame[]}){
 const [tf,setTf]=useState('M1'),[macro,setMacro]=useState<{source:string;pairs:{asset:string;r:number|null;stale:boolean}[]}|null>(null);
 useEffect(()=>{let active=true;async function load(){try{const r=await fetch('/api/market-cards?asset=GOLD',{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const d=await r.json();if(active)setMacro(d);}catch{if(active)setMacro(null);}}void load();const t=setInterval(load,120000);return()=>{active=false;clearInterval(t);};},[]);
 const f=frames.find(x=>x.tf===tf),bars=f?.bars??[],b=bars.filter(x=>x.closed),v=f?.status==='RECENT'?f.indicators:null;
 const radar:EChartsOption|null=v?{radar:{indicator:['ADX','Efficiency','RSI displacement','Vote agreement'].map(name=>({name,max:100}))},series:[{type:'radar',data:[{value:[clamp(v.adx),clamp(v.efficiency*100),clamp(Math.abs(v.rsi-50)*2),clamp((f?.agreement??0)*100)]}]}]}:null;
 const momentum:EChartsOption={tooltip:{},xAxis:{type:'value',min:-100,max:100,...axes},yAxis:{type:'category',data:frames.map(x=>x.tf),...axes},series:[{type:'bar',data:frames.map(x=>x.status==='RECENT'&&x.votes.length?100*x.votes.reduce((s,y)=>s+(y.direction==='BUY'?1:y.direction==='SELL'?-1:0),0)/x.votes.length:null),itemStyle:{color:'#c5a34e'}}]};
 const regime=b.slice(14).map((x,i)=>{const a=b.slice(i,i+15),travel=a.slice(1).reduce((s,y,j)=>s+Math.abs(y.close-a[j].close),0),eff=travel?Math.abs(x.close-a[0].close)/travel:0;return [x.timestamp,eff<.35?0:x.close>a[0].close?1:-1];});
 const squeeze=b.slice(19).map((x,i)=>{const a=b.slice(i,i+20),mid=avg(a.map(y=>y.close)),sd=Math.sqrt(avg(a.map(y=>(y.close-mid)**2))),atr=avg(a.slice(1).map((y,j)=>Math.max(y.high-y.low,Math.abs(y.high-a[j].close),Math.abs(y.low-a[j].close))));return [x.timestamp,2*sd-1.5*atr];});
 const timeline=(data:number[][]):EChartsOption|null=>data.length?{tooltip:{trigger:'axis'},xAxis:{type:'time',...axes},yAxis:{type:'value',...axes},series:[{type:'bar',data,itemStyle:{color:'#c5a34e'}}]}:null;
 const low=b.length?Math.min(...b.map(x=>x.low)):0,high=b.length?Math.max(...b.map(x=>x.high)):0,step=(high-low)/24;
 const heat=step>0?Array.from({length:24},(_,i)=>b.reduce((n,x)=>n+(x.low<=low+(i+1)*step&&x.high>=low+i*step?1:0),0)):[];
 const profile:EChartsOption|null=heat.length?{tooltip:{},xAxis:{type:'value',...axes},yAxis:{type:'category',data:heat.map((_,i)=>(low+(i+.5)*step).toFixed(2)),axisLabel:{color:'#94a3b8',interval:3}},series:[{type:'bar',data:heat,itemStyle:{color:'#c5a34e'}}]}:null;
 const pairs=macro?.pairs??[];
 const correlation:EChartsOption|null=pairs.some(p=>!p.stale&&p.r!==null)?{tooltip:{},xAxis:{type:'category',data:pairs.map(p=>p.asset),...axes},yAxis:{type:'category',data:['Gold futures'],...axes},visualMap:{min:-1,max:1,orient:'horizontal',left:'center',bottom:0,inRange:{color:['#dc2626','#64748b','#16a34a']}},series:[{type:'heatmap',data:pairs.flatMap((p,i)=>p.stale||p.r===null?[]:[[i,0,p.r]]),label:{show:true}}]}:null;
 return <article className="compact-market"><h2>Gold · Visual intelligence</h2><div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{['M1','M5','M15','M30','H1','H4'].map(t=><button key={t} aria-pressed={tf===t} onClick={()=>setTf(t)}>{t}</button>)}</div><Terminal bars={bars} tf={tf}/><p>{f?.status==='RECENT'?'Recent closed-candle analysis': 'Analysis unavailable or stale — WAIT'}</p><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,300px),1fr))',gap:12}}><Graph title="Market intelligence radar" option={radar}/><Graph title="Multi-timeframe net indicator votes (%)" option={momentum}/><Graph title="Price activity profile · candle range counts, not orders" option={profile}/><Graph title="Regime timeline · efficiency proxy (−1 down, 0 chop, +1 up)" option={timeline(regime)}/><Graph title="Volatility squeeze · negative = compression" option={timeline(squeeze)}/><Graph title="Reference correlation heatmap" option={correlation}/><section className="market-mini"><h3>Prediction accuracy</h3><p>Unavailable — persistent forward prediction tracking is not connected.</p></section></div><small>{macro?.source??'Reference correlations unavailable'} · DXY and yields not connected. All chart values are derived from observed data, not simulated.</small></article>;
}
