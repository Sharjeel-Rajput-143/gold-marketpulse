'use client';
import {useEffect,useRef} from 'react';
import {CandlestickSeries,ColorType,LineSeries,LineStyle,createChart,createSeriesMarkers,type IChartApi,type ISeriesApi,type SeriesMarker,type Time,type UTCTimestamp} from 'lightweight-charts';
import {viewportAfterRefresh,type Range} from '../../lib/chart-viewport';
import type {Levels,Overlay} from '../../lib/strategies/types';

export type Bar={t:number;o:number;h:number;l:number;c:number};
export type Toggles={indicators:boolean;zones:boolean;levels:boolean;markers:boolean};
type Zone={from:number;top:number;bottom:number;fill:string};
const ts=(ms:number)=>Math.floor(ms/1000) as UTCTimestamp;
const pkt=(sec:number,withDate:boolean)=>new Date(sec*1000).toLocaleString('en-GB',{timeZone:'Asia/Karachi',...(withDate?{day:'2-digit',month:'short'}:{}),hour:'2-digit',minute:'2-digit',hour12:false});

/** Custom primitive: paints translucent rectangles in price/time space (take-profit green, stop-loss red, ranges blue). */
class ZonePrimitive{
 zones:Zone[]=[];private chart:IChartApi|null=null;private series:ISeriesApi<'Candlestick'>|null=null;
 attached(p:{chart:IChartApi;series:ISeriesApi<'Candlestick'>}){this.chart=p.chart;this.series=p.series;}
 detached(){this.chart=null;this.series=null;}
 updateAllViews(){}
 paneViews(){
  return [{zOrder:()=>'bottom' as const,renderer:()=>({draw:(target:{useMediaCoordinateSpace:(f:(s:{context:CanvasRenderingContext2D;mediaSize:{width:number}})=>void)=>void})=>{
   target.useMediaCoordinateSpace(({context,mediaSize})=>{
    if(!this.chart||!this.series)return;
    for(const z of this.zones){
     const y1=this.series.priceToCoordinate(z.top),y2=this.series.priceToCoordinate(z.bottom);if(y1===null||y2===null)continue;
     const x=this.chart.timeScale().timeToCoordinate(z.from as UTCTimestamp),left=x===null?0:Math.max(0,x);
     context.fillStyle=z.fill;context.fillRect(left,Math.min(y1,y2),mediaSize.width-left,Math.max(1,Math.abs(y2-y1)));
    }
   });
  }})}];
 }
}
const css=(n:string,fallback:string)=>typeof document==='undefined'?fallback:(getComputedStyle(document.documentElement).getPropertyValue(n).trim()||fallback);

export default function StrategyChart({bars,overlays,levels,toggles,height=380}:{bars:Bar[];overlays:Overlay[];levels:Levels|null;toggles:Toggles;height?:number}){
 const ref=useRef<HTMLDivElement>(null),saved=useRef<{bars:Bar[];range:Range|null}|null>(null);
 useEffect(()=>{
  const el=ref.current;if(!el||!bars.length)return;
  const text=css('--muted','#91a1b8'),grid=css('--border','#253247'),up=css('--green','#45d6a1'),down=css('--red','#ff7888');
  const chart=createChart(el,{height,autoSize:true,layout:{background:{type:ColorType.Solid,color:'transparent'},textColor:text,attributionLogo:true},grid:{vertLines:{color:grid},horzLines:{color:grid}},
   rightPriceScale:{borderColor:grid},handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:true,axisDoubleClickReset:true},handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},kineticScroll:{mouse:true,touch:true},timeScale:{borderColor:grid,timeVisible:true,secondsVisible:false,minBarSpacing:2,lockVisibleTimeRangeOnResize:true,tickMarkFormatter:(t:Time)=>pkt(t as number,false)},localization:{timeFormatter:(t:Time)=>pkt(t as number,true)+' PKT'}});
  const candles=chart.addSeries(CandlestickSeries,{upColor:up,downColor:down,borderUpColor:up,borderDownColor:down,wickUpColor:up,wickDownColor:down});
  candles.setData(bars.map(b=>({time:ts(b.t),open:b.o,high:b.h,low:b.l,close:b.c})));
  if(toggles.indicators)for(const o of overlays)if(o.kind==='line')chart.addSeries(LineSeries,{color:o.color,lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:o.label}).setData(o.points.map(p=>({time:ts(p.time),value:p.value})));
  if(toggles.markers){
   const m:SeriesMarker<Time>[]=overlays.filter((o):o is Extract<Overlay,{kind:'marker'}>=>o.kind==='marker').filter(o=>o.time>=bars[0].t).sort((a,b)=>a.time-b.time)
    .map(o=>({time:ts(o.time),position:o.position==='below'?'belowBar':'aboveBar',shape:o.position==='below'?'arrowUp':'arrowDown',color:o.tone==='up'?up:o.tone==='down'?down:text,text:o.text}));
   createSeriesMarkers(candles,m);
  }
  if(toggles.zones){
   const zp=new ZonePrimitive();
   zp.zones=overlays.filter((o):o is Extract<Overlay,{kind:'zone'}>=>o.kind==='zone').map(z=>({from:ts(z.fromTime),top:z.top,bottom:z.bottom,fill:z.tone==='tp'?'rgba(69,214,161,.22)':z.tone==='sl'?'rgba(255,120,136,.22)':'rgba(124,183,255,.16)'}));
   candles.attachPrimitive(zp as never);
  }
  if(toggles.levels){
   for(const o of overlays)if(o.kind==='level')candles.createPriceLine({price:o.price,color:o.color,lineWidth:1,lineStyle:LineStyle.Dashed,title:o.label});
   if(levels){
    candles.createPriceLine({price:levels.entry,color:css('--accent','#62bbff'),lineWidth:2,lineStyle:LineStyle.Solid,title:'Entry'});
    candles.createPriceLine({price:levels.stopLoss,color:down,lineWidth:1,lineStyle:LineStyle.Dashed,title:'SL'});
    candles.createPriceLine({price:levels.takeProfit1,color:up,lineWidth:1,lineStyle:LineStyle.Dashed,title:'TP1'});
    if(levels.takeProfit2!==null)candles.createPriceLine({price:levels.takeProfit2,color:up,lineWidth:1,lineStyle:LineStyle.Dotted,title:'TP2'});
    if(levels.takeProfit3!==null)candles.createPriceLine({price:levels.takeProfit3,color:up,lineWidth:1,lineStyle:LineStyle.Dotted,title:'TP3'});
   }
  }
  const prior=saved.current,range=prior?viewportAfterRefresh(prior.bars,bars,prior.range):null;
  chart.timeScale().setVisibleLogicalRange(range??{from:Math.max(0,bars.length-120),to:bars.length+6});
  const theme=new MutationObserver(()=>{const border=css('--border','#1c405c'),up=css('--green','#45d6a1'),down=css('--red','#ff7888');chart.applyOptions({layout:{textColor:css('--muted','#a0b9cf')},grid:{vertLines:{color:border},horzLines:{color:border}},rightPriceScale:{borderColor:border},timeScale:{borderColor:border}});candles.applyOptions({upColor:up,downColor:down,borderUpColor:up,borderDownColor:down,wickUpColor:up,wickDownColor:down});});theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  return()=>{saved.current={bars,range:chart.timeScale().getVisibleLogicalRange()};theme.disconnect();chart.remove();};
 },[bars,overlays,levels,toggles,height]);
 return <div ref={ref} className="stratchart" style={{height}} role="img" aria-label="Candlestick chart with strategy overlays"/>;
}
