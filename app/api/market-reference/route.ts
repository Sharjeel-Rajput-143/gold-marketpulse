import {nqSignal} from '../../../lib/nq-signal';
import {NextResponse} from 'next/server';
import {getExnessBars} from '../../../lib/exness/market';
import {exnessQuote} from '../../../lib/exness/quotes';
export const dynamic='force-dynamic';
type Bar={t:number;o:number;h:number;l:number;c:number};
const ema=(a:number[],n:number)=>a.reduce((v,x,i)=>i?v+(x-v)*2/(n+1):x,0);
function local(t:number,zone:string){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};}
export async function GET(req:Request){
 const asset=new URL(req.url).searchParams.get('asset');
 if(asset!=='NASDAQ'&&asset!=='XAG')return NextResponse.json({error:'Unsupported asset'},{status:400});
 const nas=asset==='NASDAQ',symbol=nas?'NQ=F':'SI=F',base=nas?'USTEC':'XAGUSD';
 let source=nas?'CME Nasdaq-100 futures (NQ=F)':'COMEX silver futures (SI=F)';
 try{
 let running:Bar|null=null;let bars:Bar[]=[];let exness=false;let quote:{price:number;at:number}|null=null;
 const now=Date.now();
 try{const e=await getExnessBars(base,'M5');const forming=e.bars.find(b=>!b.closed&&b.timestamp<=Date.now()&&b.timestamp+300000>Date.now());if(forming)running={t:forming.timestamp,o:forming.open,h:forming.high,l:forming.low,c:forming.close};bars=e.bars.filter(b=>b.closed).map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close}));if(bars.length<60)throw Error();source='Exness '+e.instrument+' (bid)';exness=true;try{const q=await exnessQuote(base);if(!q.stale&&q.at<=Date.now()+5000&&Date.now()-q.at<15000&&q.via!=='1-minute candle')quote={price:q.bid,at:q.at};}catch{}}catch{bars=[];}
 if(!exness&&nas)return NextResponse.json({error:'Exness USTEC candles unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
 if(!exness){const res=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=5m&range=5d',{next:{revalidate:60},signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error();
 const j=await res.json(),v=j.chart.result[0],q=v.indicators.quote[0];
 bars=v.timestamp.map((t:number,i:number)=>({t:t*1000,o:q.open[i],h:q.high[i],l:q.low[i],c:q.close[i]})).filter((b:Bar)=>[b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&b.t+300000<=now).sort((a:Bar,b:Bar)=>a.t-b.t);
 }
 if(bars.length<60)throw Error();
 const last=bars[bars.length-1],prev=bars[bars.length-2],fresh=now-last.t<900000,closes=bars.map(b=>b.c),fast=ema(closes,20),slow=ema(closes,50);
 const zone=nas?'America/New_York':'Asia/Tokyo',start=nas?570:540,end=nas?585:900,count=(end-start)/5;
 const groups=new Map<string,Bar[]>();
 for(const b of bars){const p=local(b.t,zone);if(p.minute>=start&&p.minute<end){const g=groups.get(p.day)??[];g.push(b);groups.set(p.day,g);}}
 const range=[...groups.values()].reverse().find(g=>g.length===count&&local(g[0].t,zone).minute===start&&g.every((b,i)=>b.t===g[0].t+i*300000));
 const high=range?Math.max(...range.map(b=>b.h)):null,low=range?Math.min(...range.map(b=>b.l)):null;
 const ny=local(now,'America/New_York'),active=nas?ny.minute>=585&&ny.minute<690:ny.minute>=480&&ny.minute<1020;
 const rangeValid=!!range&&now-range[0].t<24*3600000&&(!nas||local(range[0].t,zone).day===ny.day);
 const tr=bars.slice(-14).map((b,i)=>{const p=bars[bars.length-15+i].c;return Math.max(b.h-b.l,Math.abs(b.h-p),Math.abs(b.l-p));}),atr=tr.reduce((a,b)=>a+b,0)/14;
 const setup=fresh&&active&&rangeValid&&high!==null&&low!==null&&atr>0?(last.c>high+atr*.1&&prev.c>high&&fast>slow?'BULLISH':last.c<low-atr*.1&&prev.c<low&&fast<slow?'BEARISH':'WAIT'):'WAIT';
 const master=nas?(()=>{const wait={direction:'WAIT',strategy:'None',reason:'No confirmed setup'};if(!exness||!fresh||!quote||Date.now()-quote.at>15000)return {...wait,reason:'Fresh Exness candles and quote required'};if(ny.minute<585||ny.minute>=750)return {...wait,reason:'Outside New York strategy window'};if(!bars.slice(-60).every((b,i,a)=>i===0||b.t-a[i-1].t===300000))return {...wait,reason:'Candle history gap'};const e9=ema(closes,9),e20=fast,e50=slow;let gain=0,loss=0;for(let i=1;i<closes.length;i++){const d=closes[i]-closes[i-1];gain=i<=14?gain+Math.max(d,0)/14:(gain*13+Math.max(d,0))/14;loss=i<=14?loss+Math.max(-d,0)/14:(loss*13+Math.max(-d,0))/14;}const rsi=loss===0?(gain===0?50:100):100-100/(1+gain/loss);const bull=e9>e20&&e20>e50&&rsi>55,bear=e9<e20&&e20<e50&&rsi<45;const up=last.c>last.o,down=last.c<last.o;const ib=bars.filter(b=>{const p=local(b.t,'America/New_York');return p.day===ny.day&&p.minute>=570&&p.minute<630;});if(ib.length===12&&ib.every((b,i)=>b.t===ib[0].t+i*300000)&&prev.t>=ib[11].t+300000){const h=Math.max(...ib.map(b=>b.h)),l=Math.min(...ib.map(b=>b.l));if(prev.l<l-atr*.1&&prev.c>l&&last.c>prev.h&&last.c<h&&e9>e20&&rsi>50&&up)return {direction:'BUY',strategy:'IB failure',reason:'Confirmed failed breakdown'};if(prev.h>h+atr*.1&&prev.c<h&&last.c<prev.l&&last.c>l&&e9<e20&&rsi<50&&down)return {direction:'SELL',strategy:'IB failure',reason:'Confirmed failed breakout'};}if(rangeValid&&high!==null&&low!==null&&range&&prev.t>=range[range.length-1].t+300000){if(bull&&up&&prev.c>high&&last.l<=high+atr*.15&&last.c>high)return {direction:'BUY',strategy:'ORB retest',reason:'Trend aligned retest'};if(bear&&down&&prev.c<low&&last.h>=low-atr*.15&&last.c<low)return {direction:'SELL',strategy:'ORB retest',reason:'Trend aligned retest'};}if(bull&&up&&prev.c<=ema(closes.slice(0,-1),20)&&last.l<=e20+atr*.15&&last.l>e50&&last.c>e20)return {direction:'BUY',strategy:'EMA pullback',reason:'Trend continuation'};if(bear&&down&&prev.c>=ema(closes.slice(0,-1),20)&&last.h>=e20-atr*.15&&last.h<e50&&last.c<e20)return {direction:'SELL',strategy:'EMA pullback',reason:'Trend continuation'};return wait;})():null;
 return NextResponse.json({emaSignal:nas&&exness&&quote?nqSignal(bars,process.env.NQ_MIN_EMA_GAP?Number(process.env.NQ_MIN_EMA_GAP):null):null,master,source,exness,quote,price:last.c,at:last.t,fresh,fast,slow,atr,high,low,active,rangeValid,setup,running:exness?running:null,bars:bars.slice(-96)},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'Reference feed unavailable',source},{status:503});}
}