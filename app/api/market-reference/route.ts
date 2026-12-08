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
 let bars:Bar[]=[];let exness=false;let quote:{price:number;at:number}|null=null;
 const now=Date.now();
 try{const e=await getExnessBars(base,'M5');bars=e.bars.filter(b=>b.closed).map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close}));if(bars.length<60)throw Error();source='Exness '+e.instrument+' (bid)';exness=true;try{const q=await exnessQuote(base);if(!q.stale&&q.at<=Date.now()+5000&&Date.now()-q.at<15000&&q.via!=='1-minute candle')quote={price:q.bid,at:q.at};}catch{}}catch{bars=[];}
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
 return NextResponse.json({source,exness,quote,price:last.c,at:last.t,fresh,fast,slow,atr,high,low,active,rangeValid,setup,bars:bars.slice(-48)});
 }catch{return NextResponse.json({error:'Reference feed unavailable',source},{status:503});}
}