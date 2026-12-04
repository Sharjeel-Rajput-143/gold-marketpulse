import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const A=await load('strategies/aggregate'),IND=await load('strategies/indicators'),MP=await load('strategies/mp'),W=await load('strategies/weekly'),REG=await load('strategies/registry');
const MIN=60e3,DAY=86400e3,WEEK=7*DAY,MON=Date.UTC(1970,0,5);

const rng=(seed)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
/** Random-walk M1 candles with volume, starting at a UTC midnight so higher timeframes align. */
function m1(n,seed=5,start=Date.UTC(2026,10,2),vol=1,base=1000){
 const r=rng(seed);let p=base;const out=[];
 for(let i=0;i<n;i++){const o=p;p=o+Math.sin(i/90)*0.15+(r()-0.5)*vol*2;out.push({timestamp:start+i*MIN,open:o,high:Math.max(o,p)+r()*vol*0.6,low:Math.min(o,p)-r()*vol*0.6,close:p,volume:50+r()*40,closed:true});}
 return out;
}
const withHtf=(bars)=>({M5:A.aggregate(bars,'M1','M5'),M15:A.aggregate(bars,'M1','M15'),H1:A.aggregate(bars,'M1','H1')});
const bar=(t,o,h,l,c,v=10)=>({timestamp:t,open:o,high:h,low:l,close:c,volume:v,closed:true});

// ---------------------------------------------------------------- aggregation
test('aggregate: M3 candles are built from three completed M1 candles (open/high/low/close/volume)',()=>{
 const t0=Date.UTC(2026,10,2,10,0);
 const src=[bar(t0,10,12,9,11,1),bar(t0+MIN,11,15,10,14,2),bar(t0+2*MIN,14,14,8,9,3)];
 const out=A.aggregate(src,'M1','M3');
 assert.equal(out.length,1);assert.deepEqual(out[0],{timestamp:t0,open:10,high:15,low:8,close:9,volume:6,closed:true});
});
test('aggregate: an incomplete bucket is dropped, never shortened or rolled',()=>{
 const t0=Date.UTC(2026,10,2,10,0);
 const src=[bar(t0,1,2,0,1),bar(t0+MIN,1,2,0,1),/* 10:02 missing */bar(t0+3*MIN,1,2,0,1),bar(t0+4*MIN,1,2,0,1),bar(t0+5*MIN,1,2,0,1)];
 const out=A.aggregate(src,'M1','M3');
 assert.deepEqual(out.map(b=>b.timestamp),[t0+3*MIN]);
});
test('aggregate: a forming (not closed) component makes the bucket incomplete; buckets align to the clock, not to the data start',()=>{
 const t0=Date.UTC(2026,10,2,10,1);// starts at 10:01: the 10:00 bucket cannot be completed
 const src=[bar(t0,1,2,0,1),bar(t0+MIN,1,2,0,1),bar(t0+2*MIN,1,2,0,1),bar(t0+3*MIN,1,2,0,1),bar(t0+4*MIN,1,2,0,1),{...bar(t0+5*MIN,1,2,0,1),closed:false}];
 const out=A.aggregate(src,'M1','M3');
 assert.deepEqual(out.map(b=>b.timestamp),[Date.UTC(2026,10,2,10,3)]);
});
test('aggregate: volume is null when any component volume is missing',()=>{
 const t0=Date.UTC(2026,10,2,10,0);
 const out=A.aggregate([bar(t0,1,2,0,1),{...bar(t0+MIN,1,2,0,1),volume:null},bar(t0+2*MIN,1,2,0,1)],'M1','M3');
 assert.equal(out[0].volume,null);
});
test('aggregate: weekly candles from seven daily candles use Monday boundaries',()=>{
 const mon=Date.UTC(2026,10,2);// a Monday
 const days=Array.from({length:14},(_,i)=>bar(mon+i*DAY,100+i,110+i,90+i,105+i));
 const w=A.aggregate(days,'D1','W1',MON);
 assert.equal(w.length,2);assert.equal(w[0].timestamp,mon);assert.equal(new Date(w[0].timestamp).getUTCDay(),1);
 assert.equal(w[0].open,100);assert.equal(w[0].close,111);assert.equal(w[0].high,116);assert.equal(w[0].low,90);
 // starting mid-week: the partial first week is not emitted
 assert.equal(A.aggregate(days.slice(3),'D1','W1',MON).length,1);
});

// ---------------------------------------------------------------- new indicators
test('stochastic: %K is 100 at the top of the range and 0 at the bottom; flat ranges give 50 not NaN',()=>{
 const up=Array.from({length:30},(_,i)=>bar(i,i,i+1,i-1,i+0.9));
 const S=IND.stochastic(up,5,3,3);assert.ok(S.k[29]>85);
 const dn=Array.from({length:30},(_,i)=>bar(i,100-i,101-i,99-i,99.1-i));assert.ok(IND.stochastic(dn,5,3,3).k[29]<15);
 const flat=Array.from({length:30},(_,i)=>bar(i,5,5,5,5));assert.equal(IND.stochastic(flat,5,3,3).k[29],50);
 assert.equal(S.k.slice(0,6).filter(x=>x!==null).length,0,'K needs k + smoothK − 1 candles');assert.notEqual(S.k[6],null);
});
test('keltner: mid is the EMA and the bands sit ±1.5 ATR away; null during warm-up',()=>{
 const bars=m1(120,2);const K=IND.keltner(bars,20,20,1.5),a=IND.atr(bars,20);
 assert.equal(K.upper[10],null);const i=100;assert.ok(Math.abs(K.upper[i]-K.mid[i]-1.5*a[i])<1e-9);assert.ok(Math.abs(K.mid[i]-K.lower[i]-1.5*a[i])<1e-9);
});
test('volumeSma: null whenever a component volume is missing',()=>{
 const b=m1(40,1);b[10]={...b[10],volume:null};const v=IND.volumeSma(b,20);
 assert.ok(v[25]===null&&v[35]!==null);
});

// ---------------------------------------------------------------- sessions and time zones
test('sessionStart: London 08:00 and New York 09:30 follow daylight saving; weekends are skipped',()=>{
 const t=(y,m,d,h=12)=>Date.UTC(y,m-1,d,h);
 assert.equal(MP.sessionStart(t(2026,1,14),'Europe/London',8,0),Date.UTC(2026,0,14,8,0),'winter London = UTC');
 assert.equal(MP.sessionStart(t(2026,7,14),'Europe/London',8,0),Date.UTC(2026,6,14,7,0),'summer London = UTC+1');
 assert.equal(MP.sessionStart(t(2026,1,14),'America/New_York',9,30),Date.UTC(2026,0,14,14,30),'winter NY = UTC−5');
 assert.equal(MP.sessionStart(t(2026,7,14),'America/New_York',9,30),Date.UTC(2026,6,14,13,30),'summer NY = UTC−4');
 // the weeks when US and UK clocks differ
 assert.equal(MP.sessionStart(t(2026,3,18),'America/New_York',9,30),Date.UTC(2026,2,18,13,30));
 assert.equal(MP.sessionStart(t(2026,3,18),'Europe/London',8,0),Date.UTC(2026,2,18,8,0));
 assert.equal(MP.sessionStart(t(2026,11,14),'America/New_York',9,30),null,'Saturday');
});

// ---------------------------------------------------------------- registry
test('registry: all 12 MarketPulse strategies are registered, runnable, non-consensus and keep the existing ones',()=>{
 const ids=['mp-m1-01-ema-pullback','mp-m1-02-vwap-reclaim','mp-m1-03-range-reversal','mp-m1-04-liquidity-sweep','mp-m3-01-ema-momentum','mp-m3-02-opening-range','mp-m3-03-supertrend-adx','mp-m3-04-volatility-squeeze','mp-w1-01-stage-analysis','mp-w1-02-ema-alignment','mp-w1-03-donchian-breakout','mp-w1-04-time-series-momentum'];
 for(const id of ids){const d=REG.byId(id);assert.ok(d,id);assert.ok(REG.isRunnable(d),id);assert.equal(d.consensus,false,`${id} must not feed the single consensus`);assert.ok(d.rules.length>=3&&d.sourceNote.length>20);}
 for(const id of ['ex-01-ema-9-21','tv-01-btc-ema-9-20-confirm','rs-01-ema-alignment','rs-03-supertrend-adx','rs-04-donchian'])assert.ok(REG.isRunnable(REG.byId(id)),`${id} still works`);
 assert.deepEqual(REG.byId('mp-m1-01-ema-pullback').timeframes,['M1']);assert.deepEqual(REG.byId('mp-w1-03-donchian-breakout').timeframes,['W1']);
});

// ---------------------------------------------------------------- generic invariants on every new strategy
const ctxOf=(def,tf,bars,htf,asset='BTC',extra={})=>({asset,tf,bars,htf,params:{...def.defaults,...extra},now:bars[bars.length-1].timestamp+({M1:60e3,M3:180e3,W1:WEEK})[tf],fullHistory:true});
function setupShort(tf){
 const raw=m1(3600,13,Date.UTC(2026,10,2),1.4);
 const exec=tf==='M1'?raw:A.aggregate(raw,'M1','M3');
 return {bars:exec,htf:{...withHtf(raw)}};
}
for(const def of REG.MARKETPULSE.filter(d=>d.timeframes[0]!=='W1')){
 const tf=def.timeframes[0];
 test(`${def.id}: runs, is deterministic and never repaints (history of earlier candles never changes)`,()=>{
  const {bars,htf}=setupShort(tf);
  const cut=(k)=>{const t=bars[k-1].timestamp+({M1:60e3,M3:180e3})[tf];const f={};for(const [x,v] of Object.entries(htf)){const ms={M5:300e3,M15:900e3,H1:3600e3}[x];f[x]=v.filter(b=>b.timestamp+ms<=t);}return {bars:bars.slice(0,k),htf:f};};
  const full=def.evaluate(ctxOf(def,tf,bars,htf));
  assert.deepEqual(def.evaluate(ctxOf(def,tf,bars,htf)),full);
  assert.notEqual(full.status,'insufficient-data',full.note);
  for(const frac of [0.6,0.75,0.9]){
   const k=Math.floor(bars.length*frac),{bars:b2,htf:h2}=cut(k),pre=def.evaluate(ctxOf(def,tf,b2,h2));
   for(const h of pre.history){const m=full.history.find(x=>x.time===h.time);assert.ok(m,`${def.id}: signal at ${h.time} vanished when later candles arrived`);assert.equal(m.entry,h.entry);assert.equal(m.stopLoss,h.stopLoss);assert.equal(m.takeProfit1,h.takeProfit1);assert.equal(m.direction,h.direction);}
  }
  for(const h of full.history){assert.ok(h.direction==='BULLISH'?h.stopLoss<h.entry&&h.takeProfit1>h.entry:h.stopLoss>h.entry&&h.takeProfit1<h.entry,`${def.id}: stop and target must be on opposite sides of entry`);}
 });
}
for(const def of REG.MARKETPULSE.filter(d=>d.timeframes[0]!=='W1'))test(`${def.id}: reports unavailable (never fake) when its higher-timeframe candles are missing`,()=>{
 const {bars}=setupShort(def.timeframes[0]);
 if(def.htfNeeded.length===0||def.id==='mp-m3-04-volatility-squeeze')return;// the squeeze uses M15/H1 as information only
 const r=def.evaluate(ctxOf(def,def.timeframes[0],bars,{}));assert.equal(r.status,'insufficient-data');
});

// ---------------------------------------------------------------- MP-M1-02 volume rule
test('MP-M1-02: unavailable without real traded volume (a VWAP is never faked)',()=>{
 const {bars,htf}=setupShort('M1'),nv=bars.map(b=>({...b,volume:null}));
 const r=MP.m102.evaluate(ctxOf(MP.m102,'M1',nv,htf));
 assert.equal(r.status,'insufficient-data');assert.match(r.note,/volume/i);
});
test('VWAP indicator refuses candles without volume',()=>{const b=m1(50,1);b[3]={...b[3],volume:null};assert.ok(IND.vwap(b).every(x=>x===null));});

// ---------------------------------------------------------------- MP-M1-04 engineered liquidity sweep
test('MP-M1-04: a sweep below a swing low that closes back above, then a close above the sweep high, confirms a long',()=>{
 const t0=Date.UTC(2026,10,2,0,0),bars=[];let p=1000;const r=rng(9);
 for(let i=0;i<260;i++){const o=p;p=o+(r()-0.5)*1.2+(i<200?0.02:0);bars.push(bar(t0+i*MIN,o,Math.max(o,p)+0.3,Math.min(o,p)-0.3,p));}
 // bar 200: sweeps well below the prior 20-candle low, long lower wick, closes back inside
 let lo=Infinity;for(let j=180;j<200;j++)lo=Math.min(lo,bars[j].low);
 const o=bars[199].close;bars[200]=bar(t0+200*MIN,o,o+0.2,lo-2,o+0.1);
 // bar 201: closes above the sweep candle's high -> confirmation
 bars[201]=bar(t0+201*MIN,o+0.1,o+1.4,o,o+1.3);
 for(let i=202;i<260;i++){const prev=bars[i-1].close;bars[i]=bar(t0+i*MIN,prev,prev+0.5,prev-0.4,prev+0.05);}
 const raw=bars,htf=withHtf(raw);
 const upto=202;const cut={bars:raw.slice(0,upto),htf:Object.fromEntries(Object.entries(htf).map(([k,v])=>[k,v.filter(b=>b.timestamp+({M5:300e3,M15:900e3,H1:3600e3})[k]<=raw[upto-1].timestamp+MIN)]))};
 // the strategy needs M5/M15 EMA50 which this short history cannot give: lower the data bar by providing synthetic flat HTF
 const flat=(lvl)=>({M5:Array.from({length:80},(_,i)=>bar(t0-(80-i)*300e3,lvl,lvl+1,lvl-1,lvl)).concat(cut.htf.M5),M15:Array.from({length:80},(_,i)=>bar(t0-(80-i)*900e3,lvl,lvl+1,lvl-1,lvl)).concat(cut.htf.M15)});
 const longHtf=flat(985);
 const res=MP.m104.evaluate({asset:'BTC',tf:'M1',bars:cut.bars,htf:longHtf,params:{...MP.m104.defaults,costAtr:0},now:raw[upto-1].timestamp+MIN,fullHistory:true});
 assert.ok(res.history.some(h=>h.direction==='BULLISH'&&h.time===raw[201].timestamp),'the confirmation candle should create a bullish setup');
 const h=res.history.find(x=>x.time===raw[201].timestamp);
 assert.ok(h.stopLoss<raw[200].low,'stop sits beyond the sweep extreme');
 assert.match(res.note,/not proof of institutional/i);
 // when BOTH M5 and M15 sit on the wrong side of their EMA 50 the setup is not taken
 const contra=MP.m104.evaluate({asset:'BTC',tf:'M1',bars:cut.bars,htf:flat(1010),params:{...MP.m104.defaults,costAtr:0},now:raw[upto-1].timestamp+MIN,fullHistory:true});
 assert.ok(!contra.history.some(x=>x.time===raw[201].timestamp),'strong higher-timeframe contradiction blocks the long');
 // sweep seen one candle earlier is only a pending setup, not a confirmed signal
 const early=MP.m104.evaluate({asset:'BTC',tf:'M1',bars:raw.slice(0,201),htf:{M5:longHtf.M5.filter(b=>b.timestamp<raw[200].timestamp),M15:longHtf.M15.filter(b=>b.timestamp<raw[200].timestamp)},params:{...MP.m104.defaults,costAtr:0},now:raw[200].timestamp+MIN});
 assert.ok(!early.history.some(x=>x.time===raw[200].timestamp),'the sweep candle alone must not trigger');
 assert.ok(['awaiting-confirmation','potential-setup'].includes(early.status),early.status);
 assert.ok(early.event&&/liquidity sweep/i.test(early.event.title));
});

// ---------------------------------------------------------------- MP-M3-02 opening range
test('MP-M3-02: opening range uses the first completed 3-minute candle; breakout confirms once per session; false breakout is flagged',()=>{
 // New York winter: 09:30 ET = 14:30 UTC (Wed 2026-01-14)
 const open=Date.UTC(2026,0,14,14,30),step=180e3,bars=[];
 const t0=open-100*step;let p=100;const r=rng(3);
 for(let i=0;i<100;i++){const o=p;p=o+(r()-0.5)*0.3;bars.push(bar(t0+i*step,o,Math.max(o,p)+0.1,Math.min(o,p)-0.1,p));}
 bars.push(bar(open,p,p+0.5,p-0.5,p+0.1));                       // the 09:30–09:33 opening range: [p-0.5, p+0.5]
 const hi=p+0.5,lo=p-0.5;
 bars.push(bar(open+step,p+0.1,hi+0.2,p,hi+0.1));                // closes above the range high -> breakout (immediate mode)
 const params={...MP.m302.defaults,sessions:2,costAtr:0};
 const run=(n)=>MP.m302.evaluate({asset:'BTC',tf:'M3',bars:bars.slice(0,n),htf:{},params,now:bars[n-1].timestamp+step,fullHistory:true});
 const r1=run(bars.length);
 assert.ok(r1.history.some(h=>h.time===open+step&&h.direction==='BULLISH'),'breakout candle triggers');
 assert.equal(r1.history.filter(h=>h.time>=open).length,1,'one setup per session');
 const sig=r1.history.find(h=>h.time===open+step);assert.equal(sig.stopLoss,lo,'default stop = opposite side of the opening range');
 // the range candle alone: nothing yet
 assert.equal(run(bars.length-1).history.filter(h=>h.time>=open).length,0);
 // a later close back inside flags a false breakout and a second, opposite breakout is ignored for the session
 bars.push(bar(open+2*step,hi+0.1,hi+0.2,lo+0.2,hi-0.1));
 bars.push(bar(open+3*step,hi-0.1,hi,lo-1,lo-0.8));
 const r2=run(bars.length);
 assert.equal(r2.history.filter(h=>h.time>=open).length,1,'still only the first confirmed setup');
 assert.equal(r2.falseBreakout,'bull-trap');
 // outside the 30-minute window nothing is evaluated
 const late=bar(open+12*step,p,p+3,p-3,p+2.9);
 assert.equal(MP.m302.evaluate({asset:'BTC',tf:'M3',bars:[...bars,...Array.from({length:10},(_,k)=>bar(open+(4+k)*step,p,p+0.1,p-0.1,p)),late],htf:{},params,now:late.timestamp+step,fullHistory:true}).history.filter(h=>h.time===late.timestamp).length,0);
});
test('MP-M3-02: summer (daylight saving) opening range starts at 13:30 UTC, not 14:30',()=>{
 const open=Date.UTC(2026,6,15,13,30),step=180e3,bars=[];const t0=open-60*step;let p=100;
 for(let i=0;i<60;i++){bars.push(bar(t0+i*step,p,p+0.2,p-0.2,p));}
 bars.push(bar(open,p,p+0.4,p-0.4,p));bars.push(bar(open+step,p,p+1,p,p+0.9));
 const r=MP.m302.evaluate({asset:'BTC',tf:'M3',bars,htf:{},params:{...MP.m302.defaults,sessions:2,costAtr:0},now:open+2*step,fullHistory:true});
 assert.ok(r.history.some(h=>h.time===open+step));
 assert.ok(r.details.some(d=>/New York reference time/.test(d.label)&&/PKT/.test(d.value)),'session times are shown in Pakistan time');
});

// ---------------------------------------------------------------- MP-M3-04 squeeze
test('MP-M3-04: needs a ≥3-candle squeeze, then a confirmed close beyond the consolidation; reports dashboard states',()=>{
 const t0=Date.UTC(2026,10,2),step=180e3,bars=[];let p=1000;const r=rng(21);
 // volatile phase so the bands are wide
 for(let i=0;i<60;i++){const o=p;p=o+(r()-0.5)*6;bars.push({...bar(t0+i*step,o,Math.max(o,p)+2,Math.min(o,p)-2,p),volume:50});}
 // long very-quiet phase: Bollinger collapses inside Keltner
 for(let i=60;i<110;i++){const o=p;p=o+(r()-0.5)*0.05;bars.push({...bar(t0+i*step,o,Math.max(o,p)+0.04,Math.min(o,p)-0.04,p),volume:20});}
 const run=(n,extra={})=>MP.m304.evaluate({asset:'BTC',tf:'M3',bars:bars.slice(0,n),htf:{},params:{...MP.m304.defaults,costAtr:0,rsiBull:50,useVolume:0,...extra},now:bars[n-1].timestamp+step,fullHistory:true});
 const state=(r)=>r.details.find(d=>d.label==='Squeeze state').value;
 const during=run(100);assert.match(state(during),/Squeeze (active|developing)|Breakout pending/);
 // explosive breakout upward
 const hiRange=Math.max(...bars.slice(95,110).map(b=>b.high));
 let q=p;for(let i=110;i<116;i++){const o=q;q=o+4;bars.push({...bar(t0+i*step,o,q+0.5,o-0.2,q),volume:200});}
 const after=run(bars.length);
 assert.ok(after.history.some(h=>h.direction==='BULLISH'),'bullish breakout signal');
 const s=after.history.find(h=>h.direction==='BULLISH');assert.ok(s.entry>hiRange&&s.stopLoss<hiRange);
 assert.equal(run(40).history.length,0,'no squeeze, no signal');
});

// ---------------------------------------------------------------- weekly: stage analysis state machine
function weeklyFromCloses(cl){return cl.map((c,i)=>bar(Date.UTC(2020,0,6)+i*WEEK,c,c*1.01,c*0.99,c));}
const seg=(a,b,n)=>Array.from({length:n},(_,i)=>a+(b-a)*(i+1)/n);
test('stage analysis: walks 4 → 1 → 2 → 3 → 4 through a decline, base, advance, top and decline; flat is read through the previous regime',()=>{
 const wob=(x,i)=>x*(1+0.004*Math.sin(i));
 const cl=[...seg(100,100,10),...seg(100,60,40),...seg(60,61,35),...seg(61,150,45),...seg(150,152,35),...seg(152,70,45)].map(wob);
 const bars=weeklyFromCloses(cl),p={len:30,slopeLook:4,flat:0.01,near:0.1,baseMin:10};
 const run=W.stageSeries(bars,p),seq=[];for(const s of run.series)if(s!==null&&seq[seq.length-1]!==s)seq.push(s);
 assert.deepEqual(seq,[4,1,2,3,4],`stage sequence ${seq}`);
 const info=W.stageInfo(bars,run);assert.equal(info.stage,4);assert.equal(info.previous,3);assert.ok(info.weeks>5);
 assert.match(W.nextStageConditions(4,bars,run,p),/Stage 1/);
});
test('stage analysis: stage 2 requires a close above the base high (a flat→rising SMA alone is not enough)',()=>{
 const cl=[...seg(100,60,40),...seg(60,61,40),...seg(61,64,30)];// rises, but stays inside the base range
 const bars=weeklyFromCloses(cl);
 const run=W.stageSeries(bars,{len:30,slopeLook:4,flat:0.01,near:0.1,baseMin:10});
 assert.notEqual(run.series[run.series.length-1],2);
});
test('weekly strategies: only operate on completed weekly candles supplied by the caller; short history is "insufficient data"',()=>{
 const bars=weeklyFromCloses(seg(100,120,20));
 for(const d of REG.MARKETPULSE.filter(x=>x.timeframes[0]==='W1')){const r=d.evaluate({asset:'BTC',tf:'W1',bars,htf:{},params:d.defaults,now:Date.now()});assert.equal(r.status,'insufficient-data',d.id);}
});

// ---------------------------------------------------------------- weekly: momentum scoring
test('time-series momentum: weights, neutral band and classification',()=>{
 const o={w:[0.25,0.25,0.5],n:[13,26,52],neutral:0};
 const up=weeklyFromCloses(seg(100,300,80));let m=W.tsmom(up,79,o);assert.equal(m.score,1);assert.equal(m.label,'Strong bullish');
 const dn=weeklyFromCloses(seg(300,100,80));m=W.tsmom(dn,79,o);assert.equal(m.score,-1);assert.equal(m.label,'Strong bearish');
 // 13w and 26w negative, 52w positive -> 0.5*1 -0.25 -0.25 = 0 -> neutral
 const mixed=weeklyFromCloses([...Array(28).fill(100),...seg(100,200,26),...seg(200,150,26)]);m=W.tsmom(mixed,79,o);
 assert.deepEqual(m.dirs,[-1,-1,1]);assert.equal(m.score,0);assert.equal(m.label,'Neutral or mixed');
 // 13w and 26w positive, 52w negative = +0.5 -> "Bullish" (not strong)
 const rec=weeklyFromCloses([...Array(28).fill(300),...seg(300,100,26),...seg(100,160,26)]);m=W.tsmom(rec,79,o);assert.deepEqual(m.dirs,[1,1,-1]);assert.equal(m.score,0);
 const half=weeklyFromCloses([...Array(28).fill(100),...seg(100,200,26),...seg(200,120,13),...seg(120,150,13)]);m=W.tsmom(half,79,o);assert.deepEqual(m.dirs,[1,-1,1]);assert.equal(m.score,0.5);assert.equal(m.label,'Bullish');
 assert.equal(W.tsmom(up,40,o),null,'needs 53 completed closes');
 // neutral band: a return inside the band scores 0
 const flat=weeklyFromCloses(seg(100,100.5,80));assert.equal(W.tsmom(flat,79,{...o,neutral:0.05}).score,0);
});
test('MP-W1-04: produces direction and a score but NEVER trade levels',()=>{
 const bars=weeklyFromCloses(seg(100,300,120)),r=W.w104.evaluate({asset:'BTC',tf:'W1',bars,htf:{},params:W.w104.defaults,now:Date.now()});
 assert.equal(r.direction,'BULLISH');assert.equal(r.levels,null);assert.equal(r.history.length,0);
 assert.ok(r.details.some(d=>/Weighted momentum score/.test(d.label)&&/Strong bullish/.test(d.value)));
});

// ---------------------------------------------------------------- weekly: Donchian
test('MP-W1-03: breakout excludes the signal candle and requires EMA 40 and gap-free weeks; stop is 2 weekly ATR',()=>{
 const r=rng(8);let p=100;const cl=[];for(let i=0;i<80;i++){p+= (r()-0.5)*2;cl.push(p);}
 const hi=Math.max(...cl.slice(-20).map(c=>c*1.01));
 cl.push(hi*1.08);// closes above the prior 20-week high
 const bars=weeklyFromCloses(cl),res=W.w103.evaluate({asset:'BTC',tf:'W1',bars,htf:{},params:{...W.w103.defaults,cooldown:0},now:Date.now(),fullHistory:true});
 const sig=res.history.find(h=>h.time===bars[bars.length-1].timestamp);assert.ok(sig,'breakout detected');assert.equal(sig.direction,'BULLISH');
 assert.ok(sig.entry-sig.stopLoss>0);
 // a missing week blocks the signal
 const gap=bars.slice();gap.splice(bars.length-30,1);
 assert.equal(W.w103.evaluate({asset:'BTC',tf:'W1',bars:gap,htf:{},params:{...W.w103.defaults,cooldown:0},now:Date.now(),fullHistory:true}).history.some(h=>h.time===bars[bars.length-1].timestamp),false);
 assert.ok(res.details.some(d=>/20-week resistance/.test(d.label)));
});
test('weeklyOutlook: summarises stage, EMA regime, momentum, breakout levels, previous week and upcoming events',()=>{
 const bars=weeklyFromCloses([...seg(100,60,40),...seg(60,61,35),...seg(61,150,60)]);
 const ev=[{title:'FOMC',time:new Date(Date.now()+86400e3).toISOString(),impact:'HIGH',timePrecision:'datetime',status:'upcoming'},{title:'Minor',time:new Date(Date.now()+86400e3).toISOString(),impact:'LOW',timePrecision:'datetime',status:'upcoming'}];
 const o=W.weeklyOutlook(bars,ev);
 assert.ok(o.available);assert.ok(o.stage&&o.emaAlignment&&o.momentum&&o.breakout&&o.previousWeek);
 assert.deepEqual(o.upcomingEvents.map(e=>e.title),['FOMC']);assert.equal(o.previousWeek.high,bars.at(-1).high);
 assert.equal(W.weeklyOutlook(bars.slice(0,20),[]).available,false);
});
