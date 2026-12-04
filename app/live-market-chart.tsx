'use client';
import LoadingSkeleton from './loading-skeleton';
import CandleProbability from './candle-probability';
import {candleProbability} from '../lib/candle-probability';
import {viewportAfterRefresh,zoomRange} from '../lib/chart-viewport';
import {useEffect,useRef,useState} from 'react';
import {CandlestickSeries,ColorType,createChart,type IChartApi,type ISeriesApi,type UTCTimestamp} from 'lightweight-charts';
import {CHART_SYMBOL,chartBars,nativeInterval,streamBar,validBar,type ChartInterval,type LiveBar} from '../lib/live-chart';
import type {Asset} from '../lib/types';
type State='Connecting'|'Streaming'|'Polling'|'Reconnecting'|'Unavailable';
const css=(n:string,f:string)=>getComputedStyle(document.documentElement).getPropertyValue(n).trim()||f;
const asChart=(b:LiveBar)=>({time:Math.floor(b.t/1000) as UTCTimestamp,open:b.o,high:b.h,low:b.l,close:b.c});
const same=(a:LiveBar,b:LiveBar)=>a.t===b.t&&a.o===b.o&&a.h===b.h&&a.l===b.l&&a.c===b.c;
export default function LiveMarketChart({asset,tf,height=330}:{asset:Asset;tf:ChartInterval;height?:number}){
 const el=useRef<HTMLDivElement>(null),chartRef=useRef<IChartApi|null>(null);
 const [expanded,setExpanded]=useState(false),[now,setNow]=useState(0),[prob,setProb]=useState<ReturnType<typeof candleProbability>|null>(null);
 const zoomFrame=useRef(0);
 const [state,setState]=useState<State>('Connecting'),[last,setLast]=useState<LiveBar|null>(null),[updated,setUpdated]=useState<number|null>(null);
 const symbol=CHART_SYMBOL[asset],interval=nativeInterval(tf);
 useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[]);
 const cancelZoom=()=>{if(zoomFrame.current)cancelAnimationFrame(zoomFrame.current);zoomFrame.current=0;};
 const zoom=(factor:number)=>{
  const scale=chartRef.current?.timeScale(),range=scale?.getVisibleLogicalRange();if(!scale||!range)return;cancelZoom();
  const target=zoomRange(range,factor,550),start=performance.now();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){scale.setVisibleLogicalRange(target);return;}
  const animate=(t:number)=>{const x=Math.min(1,(t-start)/160),ease=1-(1-x)**3;scale.setVisibleLogicalRange({from:range.from+(target.from-range.from)*ease,to:range.to+(target.to-range.to)*ease});zoomFrame.current=x<1?requestAnimationFrame(animate):0;};
  zoomFrame.current=requestAnimationFrame(animate);
 };
 useEffect(()=>{
  if(!el.current)return;
  setState('Connecting');setLast(null);setUpdated(null);setProb(null);
  const up=css('--green','#45d6a1'),down=css('--red','#ff7888'),grid=css('--border','#253247');
  const chart=createChart(el.current,{height,autoSize:true,layout:{background:{type:ColorType.Solid,color:'transparent'},textColor:css('--muted','#91a1b8'),attributionLogo:true},grid:{vertLines:{color:grid},horzLines:{color:grid}},rightPriceScale:{borderColor:grid},handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:true,axisDoubleClickReset:true},handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},kineticScroll:{mouse:true,touch:true},timeScale:{borderColor:grid,timeVisible:true,secondsVisible:false,rightOffset:4,minBarSpacing:2,lockVisibleTimeRangeOnResize:true,shiftVisibleRangeOnNewBar:true}});
  chartRef.current=chart;
  const series:ISeriesApi<'Candlestick'>=chart.addSeries(CandlestickSeries,{upColor:up,downColor:down,borderUpColor:up,borderDownColor:down,wickUpColor:up,wickDownColor:down,priceLineVisible:true,lastValueVisible:true});
  const theme=new MutationObserver(()=>{const border=css('--border','#1c405c'),up=css('--green','#45d6a1'),down=css('--red','#ff7888');chart.applyOptions({layout:{textColor:css('--muted','#a0b9cf')},grid:{vertLines:{color:border},horzLines:{color:border}},rightPriceScale:{borderColor:border},timeScale:{borderColor:border}});series.applyOptions({upColor:up,downColor:down,borderUpColor:up,borderDownColor:down,wickUpColor:up,wickDownColor:down});});
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  let paintFrame=0,historyReady=false,initialHistory=false,modelKey='',active=true,ws:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|undefined,delay=1000,lastMessage=0,lastEvent=0,lastHistory=0,busy=false,painted:LiveBar[]=[],raw=new Map<number,LiveBar>();
  const controller=new AbortController();
  const draw=()=>{
   const all=chartBars([...raw.values()],tf,Date.now(),1000),bars=all.slice(-500);
   if(!bars.length)return;
   const prior=painted.at(-1),latest=bars.at(-1)!;
   const common=painted.length>0&&bars.length===painted.length&&painted.slice(0,-1).every((b,i)=>same(b,bars[i]));
   const append=painted.length>0&&bars.length===painted.length+1&&painted.every((b,i)=>same(b,bars[i]));
   if((common&&prior?.t===latest.t)||append)series.update(asChart(latest));
   else {
    const range=viewportAfterRefresh(painted,bars,chart.timeScale().getVisibleLogicalRange());
    series.setData(bars.map(asChart));if(range&&initialHistory)chart.timeScale().setVisibleLogicalRange(range);
   }
   if(!initialHistory&&historyReady){chart.timeScale().setVisibleLogicalRange({from:Math.max(0,bars.length-100),to:bars.length+4});initialHistory=true;}
   painted=bars;setLast(latest);
   // Re-evaluate only when completed history changes, not on forming candle ticks.
   const key=all.filter(b=>b.closed).map(b=>[b.t,b.o,b.h,b.l,b.c].join(':')).join('|');
   if(key!==modelKey){modelKey=key;setProb(candleProbability(all,tf,Date.now()));}
  };
  const scheduleDraw=()=>{if(!paintFrame)paintFrame=requestAnimationFrame(()=>{paintFrame=0;if(active)draw();});};
  const refresh=async()=>{
   if(!active||busy||document.hidden)return;busy=true;
   try{
    const res=await fetch('/api/live-chart?asset='+asset+'&tf='+tf,{signal:controller.signal,cache:'no-store'});
    if(!res.ok)throw Error('Feed unavailable');
    const d=await res.json() as {symbol:string;interval:string;at:number;bars:LiveBar[]};
    if(!active||d.symbol!==symbol||d.interval!==interval||!Array.isArray(d.bars)||!Number.isFinite(d.at)||Date.now()-d.at>30_000)throw Error('Stale chart history');
    const next=new Map(d.bars.filter(validBar).map(b=>[b.t,b]));
    // Preserve a newer live forming candle while resynchronizing history.
    for(const [t,b] of raw)if(t>(d.bars.at(-1)?.t??0)||lastEvent>d.at&&t===(d.bars.at(-1)?.t??0))next.set(t,b);
    raw=next;lastHistory=Date.now();historyReady=true;scheduleDraw();
    if(Date.now()-lastMessage>8000){setState('Polling');setUpdated(d.at);}
   }catch{if(active&&Date.now()-lastMessage>8000)setState(painted.length?'Reconnecting':'Unavailable');}
   finally{busy=false;}
  };
  const connect=()=>{
   if(!active||document.hidden)return;
   try{ws=new WebSocket('wss://data-stream.binance.vision/ws/'+symbol.toLowerCase()+'@kline_'+interval);}catch{retry=setTimeout(connect,delay);delay=Math.min(delay*2,30000);return;}
   const socket=ws;
   socket.onopen=()=>{if(active&&socket===ws)void refresh();};
   socket.onmessage=e=>{
    if(!active||socket!==ws)return;
    try{
     const packet=streamBar(JSON.parse(String(e.data)),symbol,interval,Date.now());if(!packet||packet.at<lastEvent)return;
     lastEvent=packet.at;lastMessage=Date.now();delay=1000;
     raw.set(packet.bar.t,packet.bar);
     if(raw.size>1050){const keys=[...raw.keys()].sort((a,b)=>a-b);for(const k of keys.slice(0,raw.size-1000))raw.delete(k);}
     scheduleDraw();setState('Streaming');setUpdated(packet.at);
    }catch{/* Ignore malformed provider events. */}
   };
   socket.onerror=()=>socket.close();
   socket.onclose=()=>{if(!active||socket!==ws)return;ws=null;setState('Reconnecting');void refresh();retry=setTimeout(connect,delay+Math.random()*500);delay=Math.min(delay*2,30000);};
  };
  void refresh();connect();
  const timer=setInterval(()=>{
   if(document.hidden)return;
   if(Date.now()-lastMessage>8000){if(ws&&ws.readyState===WebSocket.OPEN&&lastMessage&&Date.now()-lastMessage>20000)ws.close();void refresh();}
   else if(Date.now()-lastHistory>60000)void refresh();
  },5000);
  const visible=()=>{if(document.hidden){if(retry)clearTimeout(retry);const s=ws;ws=null;s?.close();}else{setState('Reconnecting');void refresh();if(!ws)connect();}};
  document.addEventListener('visibilitychange',visible);
  return()=>{active=false;cancelZoom();if(paintFrame)cancelAnimationFrame(paintFrame);theme.disconnect();controller.abort();clearInterval(timer);if(retry)clearTimeout(retry);document.removeEventListener('visibilitychange',visible);const s=ws;ws=null;s?.close();chartRef.current=null;chart.remove();};
 },[asset,tf,symbol,interval]);
 return <div className="live-market-chart">
  <div className="live-chart-head"><div><strong>{symbol} · {tf}</strong><small>{asset==='GOLD'?'Gold token proxy · Binance':'Bitcoin · Binance USDT'}</small></div><span className={'live-chart-state '+(state==='Streaming'?'up':state==='Polling'?'warn':'muted')}><i/>{state}</span></div>
  {last&&<div className="live-chart-ohlc"><strong className={last.c>=last.o?'up':'down'}>{last.c.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong><small>O {last.o.toFixed(2)} · H {last.h.toFixed(2)} · L {last.l.toFixed(2)} · C {last.c.toFixed(2)}</small><small>{last.closed?'Closed':'Forming'}{updated?' · '+new Date(updated).toLocaleTimeString('en-PK',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' PKT':''}</small></div>}
  <CandleProbability result={prob} now={now} tf={tf} available={state==='Streaming'||state==='Polling'}/>
  <div className="lc-controls" role="group" aria-label="Chart controls"><button type="button" aria-label="Zoom in" title="Zoom in" onClick={()=>zoom(.8)}>+</button><button type="button" aria-label="Zoom out" title="Zoom out" onClick={()=>zoom(1.25)}>−</button><button type="button" onClick={()=>{cancelZoom();chartRef.current?.timeScale().fitContent();}} title="Fit loaded history">Fit</button><button type="button" aria-pressed={expanded} onClick={()=>{cancelZoom();setExpanded(v=>!v)}}>{expanded?'Collapse':'Expand'}</button><button type="button" onClick={()=>{cancelZoom();chartRef.current?.timeScale().scrollToRealTime();}}>Latest ↦</button></div>
  <div className={'live-chart-stage'+(expanded?' lc-expanded':'')} style={{height:expanded?'min(72vh,720px)':height}} onPointerDown={cancelZoom} onWheel={cancelZoom}><div ref={el} style={{height:'100%',width:'100%'}} className="live-chart-canvas" aria-label={symbol+' '+tf+' live candlestick chart'}/>{!last&&<div className="live-chart-placeholder">{state==='Unavailable'?<div role="status" className="terminal-chart-empty">Chart feed unavailable · Retrying</div>:<LoadingSkeleton kind="chart" label="Loading live candles"/>}</div>}</div>
  <div className="live-chart-foot"><small>Exchange candles · USDT · Scroll, drag or pinch to explore · Double-click price scale to reset</small></div>
 </div>;
}
export function LiveGoldChart(){
 const [tf,setTf]=useState<ChartInterval>('1m');
 return <section className="go-card"><div className="go-row"><h2>Live gold chart</h2><select aria-label="Live gold chart timeframe" value={tf} onChange={e=>setTf(e.target.value as ChartInterval)}>{(['1m','2m','5m','15m','30m','1h','4h','1d'] as const).map(t=><option key={t}>{t}</option>)}</select></div><LiveMarketChart key={tf} asset="GOLD" tf={tf}/></section>;
}
