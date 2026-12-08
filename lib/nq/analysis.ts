import type {Bar,TF} from '../strategies/types';
import {TF_MS} from '../strategies/types';
type Vote='BUY'|'SELL'|'WAIT';
const vote=(x:number):Vote=>x>0?'BUY':x<0?'SELL':'WAIT';
const avg=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
const ema=(a:number[],n:number)=>{let v=a[0];return a.map(x=>v=v+(x-v)*2/(n+1));};
export function analyzeNq(input:Bar[],tf:TF,now=Date.now()){
 const ms=TF_MS[tf],b=input.filter(x=>x.closed&&x.timestamp+ms<=now).sort((a,b)=>a.timestamp-b.timestamp),last=b.at(-1);
 const unavailable=(reason:string)=>({tf,status:'UNAVAILABLE',reason,closedAt:last?last.timestamp+ms:null,bias:'WAIT',votes:[] as {name:string;direction:Vote}[],agreement:null,indicators:null});
 if(b.length<60||!last)return unavailable('Insufficient closed candles');
 if(now-last.timestamp-ms>=ms)return unavailable('Stale candles');
 if(!b.every((x,i,a)=>[x.open,x.high,x.low,x.close,x.timestamp].every(Number.isFinite)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)&&(i===0||x.timestamp>a[i-1].timestamp)))return unavailable('Invalid or missing recent candles');
 if(!b.slice(-3).every((x,i,a)=>i===0||x.timestamp-a[i-1].timestamp===ms))return unavailable('Missing recent candles');
 const c=b.map(x=>x.close),ha=b.map(x=>(x.open+x.high+x.low+x.close)/4),f=ema(ha,9),s=ema(ha,20),i=c.length-1;
 const m12=ema(c,12),m26=ema(c,26),macd=m12.map((x,j)=>x-m26[j]),hist=macd[i]-ema(macd,9)[i];
 let gain=0,loss=0;for(let j=1;j<c.length;j++){const d=c[j]-c[j-1];gain=j<=14?gain+Math.max(d,0)/14:(gain*13+Math.max(d,0))/14;loss=j<=14?loss+Math.max(-d,0)/14:(loss*13+Math.max(-d,0))/14;}
 const rsi=loss===0?(gain===0?50:100):100-100/(1+gain/loss);
 const tr=b.map((x,j)=>j?Math.max(x.high-x.low,Math.abs(x.high-c[j-1]),Math.abs(x.low-c[j-1])):x.high-x.low);
 const atr=avg(tr.slice(-14)),recent=b.slice(-21,-1),support=Math.min(...recent.map(x=>x.low)),resistance=Math.max(...recent.map(x=>x.high));
 const mid=avg(c.slice(-20)),sd=Math.sqrt(avg(c.slice(-20).map(x=>(x-mid)**2)));
 const prev=b[i-1],prior=b.slice(-22,-2),ph=Math.max(...prior.map(x=>x.high)),pl=Math.min(...prior.map(x=>x.low));
 let upper=0,lower=0,st=0;for(let j=13;j<b.length;j++){const a=avg(tr.slice(j-13,j+1)),m=(b[j].high+b[j].low)/2,u=m+3*a,l=m-3*a;const oldU=upper,oldL=lower;upper=j===13||u<oldU||c[j-1]>oldU?u:oldU;lower=j===13||l>oldL||c[j-1]<oldL?l:oldL;st=j===13?upper:st===oldU?(c[j]>upper?lower:upper):(c[j]<lower?upper:lower);}
 const ny=(t:number)=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t);const v=(k:string)=>p.find(x=>x.type===k)?.value??'';return {day:v('year')+v('month')+v('day'),minute:Number(v('hour'))*60+Number(v('minute'))};};
 const session=ny(last.timestamp),opening=b.filter(x=>{const t=ny(x.timestamp);return t.day===session.day&&t.minute>=570&&t.minute<585;});
 const openingValid=tf==='M5'&&opening.length===3&&opening.every((x,j)=>ny(x.timestamp).minute===570+j*5)&&session.minute>=585&&session.minute<690;
 const orb=openingValid?vote(last.close>Math.max(...opening.map(x=>x.high))?1:last.close<Math.min(...opening.map(x=>x.low))?-1:0):null;
 const votes=[{name:'HA EMA 9/20',direction:vote(f[i]>s[i]&&f[i-1]>s[i-1]?1:f[i]<s[i]&&f[i-1]<s[i-1]?-1:0)},{name:'MACD histogram',direction:vote(hist)},{name:'RSI 14',direction:vote(rsi>55?1:rsi<45?-1:0)},{name:'20-bar breakout',direction:vote(last.close>resistance?1:last.close<support?-1:0)},{name:'Liquidity sweep',direction:vote(prev.low<pl&&prev.close>pl&&last.close>prev.high?1:prev.high>ph&&prev.close<ph&&last.close<prev.low?-1:0)},{name:'Bollinger momentum (1σ)',direction:vote(last.close>mid+sd?1:last.close<mid-sd?-1:0)},{name:'Market structure',direction:vote(last.high>prev.high&&last.low>prev.low?1:last.high<prev.high&&last.low<prev.low?-1:0)},{name:'Supertrend (simple ATR)',direction:vote(last.close-st)}];
 if(orb!==null)votes.push({name:'NY opening range (15m)',direction:orb});
 const buy=votes.filter(v=>v.direction==='BUY').length,sell=votes.filter(v=>v.direction==='SELL').length;
 const bias=buy>=Math.ceil(votes.length*.6)&&buy-sell>=3?'BUY':sell>=Math.ceil(votes.length*.6)&&sell-buy>=3?'SELL':'WAIT';
 return {tf,status:'RECENT',reason:'Closed-candle heuristic; not a calibrated forecast',closedAt:last.timestamp+ms,bias,votes,agreement:Math.max(buy,sell)/votes.length,indicators:{price:last.close,ema9:f[i],ema20:s[i],rsi,macdHistogram:hist,atr,support,resistance}};
}