export const dynamic='force-dynamic';
type Bar={t:number;o:number;h:number;l:number;c:number};
const local=(t:number,zone:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t);
function parts(t:number,zone:string){const p=Object.fromEntries(local(t,zone).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};}
const ema=(a:number[],n:number)=>a.reduce((v,x,i)=>i? v+(x-v)*2/(n+1):x,0);
async function load(){
 const r=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI%3DF?interval=5m&range=5d',{cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Reference unavailable');
 const j=await r.json(),v=j.chart.result[0],q=v.indicators.quote[0];
 const bars:Bar[]=v.timestamp.map((t:number,i:number)=>({t:t*1000,o:q.open[i],h:q.high[i],l:q.low[i],c:q.close[i]})).filter((b:Bar)=>[b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&b.t+300000<=Date.now()).sort((a:Bar,b:Bar)=>a.t-b.t);
 if(bars.length<60)throw Error('Insufficient history');
 return bars;
}
export default async function Silver(){
 let bars:Bar[]=[];try{bars=await load();}catch{}
 const last=bars.at(-1),now=Date.now(),fresh=!!last&&now-last.t<900000;
 const closes=bars.map(b=>b.c),fast=ema(closes,20),slow=ema(closes,50);
 const tr=bars.slice(-14).map((b,i)=>{const prev=bars[bars.length-15+i].c;return Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev));});
 const atr=tr.reduce((a,b)=>a+b,0)/14;
 const day=parts(now,'Asia/Tokyo').day;
 const asia=bars.filter(b=>{const p=parts(b.t,'Asia/Tokyo');return p.day===day&&p.minute>=540&&p.minute<900;});
 const high=asia.length?Math.max(...asia.map(b=>b.h)):null,low=asia.length?Math.min(...asia.map(b=>b.l)):null;
 const complete=asia.length===72&&parts(now,'Asia/Tokyo').minute>=900;
 const ny=parts(now,'America/New_York').minute,nyActive=ny>=480&&ny<1020;
 const prior=bars.at(-2);
 const bias=!fresh?'Unavailable':fast>slow?'Bullish':fast<slow?'Bearish':'Neutral';
 const setup=fresh&&complete&&nyActive&&last&&prior&&high!==null&&low!==null&&atr>0?(last.c>high+atr*.1&&prior.c>high&&fast>slow?'Bullish breakout':last.c<low-atr*.1&&prior.c<low&&fast<slow?'Bearish breakout':'WAIT'):'WAIT';
 const fmt=(v:number|null|undefined)=>v==null||!Number.isFinite(v)?'—':v.toFixed(3);
 const cards=[['Reference close',fmt(last?.c)],['EMA 20 / 50',last?fmt(fast)+' / '+fmt(slow):'—'],['ATR (14), simple',last?fmt(atr):'—'],['Tokyo range high',fmt(high)],['Tokyo range low',fmt(low)],['Range status',complete?'Complete':'Incomplete'],['New York window',nyActive?'Active':'Inactive'],['Trend bias',bias],['Session setup',setup]];
 return <main style={{maxWidth:1100,margin:'auto',padding:'24px 16px',minHeight:'100vh'}}><a href="/#markets">← Markets</a><h1>🥈 Silver · XAG/USD reference</h1><p>COMEX silver futures (SI=F), Yahoo Finance reference, not Exness spot. Five-minute closed candles; feed may be delayed.</p><p>{last?'Last candle: '+new Date(last.t).toISOString():'Reference data unavailable'} · {fresh?'Recent timestamp':'Stale or unavailable — no setup'}</p><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:12}}>{cards.map(([label,value])=><article key={label} style={{border:'1px solid #64748b',borderRadius:12,padding:16}}><small>{label}</small><h2 style={{fontSize:20}}>{value}</h2></article>)}</div><p>Tokyo 09:00–15:00 local; New York 08:00–17:00 local, daylight saving handled automatically. Breakout requires two closed candles outside the completed Tokyo range, EMA alignment and an ATR buffer. Experimental rules, not validated predictions.</p><a href="/silver">Refresh reference</a></main>;
}
