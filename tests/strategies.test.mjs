import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const C=await load('strategies/custom'),R=await load('strategies/research'),E=await load('strategies/engine'),REG=await load('strategies/registry');
const TFMS={M1:60e3,M5:300e3,M15:900e3,H1:3600e3};

/** deterministic PRNG so the random-walk tests are reproducible */
const rng=(seed)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
function walk(n,seed=7,tf='M15',start=Date.parse('2026-11-01T00:00:00Z'),vol=1){
 const r=rng(seed);let p=100;const out=[];
 for(let i=0;i<n;i++){const o=p;const drift=Math.sin(i/40)*0.25;p=o+drift+(r()-0.5)*vol*2;const h=Math.max(o,p)+r()*vol,l=Math.min(o,p)-r()*vol;out.push({timestamp:start+i*TFMS[tf],open:o,high:h,low:l,close:p,volume:100+r()*50,closed:true});}
 return out;
}
const fromCloses=(cl,tf='M15',start=Date.parse('2026-11-01T00:00:00Z'))=>cl.map((c,i)=>{const o=i?cl[i-1]:c;return {timestamp:start+i*TFMS[tf],open:o,high:Math.max(o,c)+0.2,low:Math.min(o,c)-0.2,close:c,volume:10,closed:true};});
const ctx=(def,bars,tf='M15',extra={})=>({asset:def.assets[0],tf,bars,htf:extra.htf??{},params:{...def.defaults,...(extra.params??{})},now:extra.now??bars[bars.length-1].timestamp+TFMS[tf]});

const GENERIC=[C.ex01,C.ex04,C.tv01,C.tv02,R.rs01,R.rs02,R.rs03,R.rs04];
for(const def of GENERIC){
 test(`${def.id}: non-repainting, history never changes when later candles arrive`,()=>{
  const bars=walk(700,11,'M15',undefined,1.2);
  const full=def.evaluate(ctx(def,bars));
  for(const k of [480,560,640]){
   const pre=def.evaluate(ctx(def,bars.slice(0,k)));const t=bars[k-1].timestamp;
   const a=pre.history.map(h=>h.time),b=full.history.filter(h=>h.time<=t).map(h=>h.time);
   assert.deepEqual(a.slice(-b.length||undefined),b.length?b:a.slice(0,0),`${def.id} prefix ${k}`);
   for(const h of pre.history){const m=full.history.find(x=>x.time===h.time);if(m){assert.equal(m.entry,h.entry);assert.equal(m.stopLoss,h.stopLoss);assert.equal(m.direction,h.direction);}}
  }
 });
 test(`${def.id}: only uses completed candles' data (a forming candle is ignored upstream) and is deterministic`,()=>{
  const bars=walk(400,3);assert.deepEqual(def.evaluate(ctx(def,bars)),def.evaluate(ctx(def,bars)));
 });
 test(`${def.id}: refuses to evaluate with too few candles`,()=>assert.equal(def.evaluate(ctx(def,walk(15))).status,'insufficient-data'));
}

test('EX-01 crossover: confirmed on the cross candle, then active (not re-confirmed), only one signal in a trend',()=>{
 const cl=[...Array.from({length:40},(_,i)=>100-i*0.5),...Array.from({length:25},(_,i)=>80+i*1.2)];
 const bars=fromCloses(cl);const full=C.ex01.evaluate(ctx(C.ex01,bars));
 const ups=full.history.filter(h=>h.direction==='BULLISH');assert.equal(ups.length,1,'one bullish signal for one crossover');
 const k=bars.findIndex(b=>b.timestamp===ups[0].time);
 const at=C.ex01.evaluate(ctx(C.ex01,bars.slice(0,k+1)));assert.equal(at.status,'confirmed');assert.equal(at.direction,'BULLISH');assert.ok(at.levels.stopLoss<at.levels.entry&&at.levels.takeProfit1>at.levels.entry);
 const later=C.ex01.evaluate(ctx(C.ex01,bars.slice(0,k+6)));assert.notEqual(later.status,'confirmed');
});
test('levels: risk/reward positive; TP and SL on the correct sides for both directions',()=>{
 const down=fromCloses([...Array.from({length:40},(_,i)=>100+i*0.5),...Array.from({length:25},(_,i)=>120-i*1.2)]);
 const r=C.ex01.evaluate(ctx(C.ex01,down));const s=r.history.filter(h=>h.direction==='BEARISH')[0];
 assert.ok(s&&s.stopLoss>s.entry&&s.takeProfit1<s.entry);
});
test('Donchian: breakout candle is excluded from its own channel',()=>{
 const flat=Array.from({length:30},(_,i)=>({timestamp:i*9e5,open:100,high:101,low:99,close:100,volume:1,closed:true}));
 const spike={timestamp:30*9e5,open:100,high:130,low:100,close:129,volume:1,closed:true};
 const r=R.rs04.evaluate(ctx(R.rs04,[...flat,spike]));assert.equal(r.direction,'BULLISH');assert.equal(r.status,'confirmed');assert.equal(r.indicators.channel_high,101);
 const inside={...spike,high:101,close:100.9};assert.equal(R.rs04.evaluate(ctx(R.rs04,[...flat,inside])).direction,'NEUTRAL');
});
test('RS-01 alignment classifies trends; a pullback inside an uptrend is mixed, not bearish',()=>{
 const up=fromCloses(Array.from({length:300},(_,i)=>100+i*0.4)),dn=fromCloses(Array.from({length:300},(_,i)=>300-i*0.4));
 assert.equal(R.rs01.evaluate(ctx(R.rs01,up)).direction,'BULLISH');assert.equal(R.rs01.evaluate(ctx(R.rs01,dn)).direction,'BEARISH');
 assert.equal(R.rs01.evaluate(ctx(R.rs01,up)).levels,null,'a filter has no trade levels');
 const pull=R.rs01.evaluate(ctx(R.rs01,fromCloses([...Array.from({length:250},(_,i)=>100+i*0.4),...Array.from({length:30},(_,i)=>200-i*1.0)])));
 assert.equal(pull.direction,'NEUTRAL');assert.ok(pull.indicators.close>pull.indicators.ema_slow&&pull.indicators.ema_fast<pull.indicators.ema_mid,'price above EMA200 but EMA20 below EMA50');
 assert.equal(R.rs01.evaluate(ctx(R.rs01,fromCloses(Array(300).fill(100)))).direction,'NEUTRAL','perfectly flat: no alignment');
});
test('RS-03: weak ADX in noisy sideways data gives NEUTRAL, strong ADX in a clean trend gives a direction',()=>{
 let seed=42;const rr=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
 const sideways=Array.from({length:300},(_,i)=>{const c=100+(rr()-0.5)*2,o=100+(rr()-0.5)*2;return {timestamp:Date.parse('2026-11-01T00:00:00Z')+i*9e5,open:o,high:Math.max(o,c)+rr()*0.6,low:Math.min(o,c)-rr()*0.6,close:c,volume:1,closed:true};});
 assert.equal(R.rs03.evaluate(ctx(R.rs03,sideways)).direction,'NEUTRAL');
 const trend=R.rs03.evaluate(ctx(R.rs03,fromCloses(Array.from({length:200},(_,i)=>100+i*0.8))));
 assert.equal(trend.direction,'BULLISH');assert.ok(trend.indicators.adx>=25);
});
test('outcome(): when TP and SL fall in one candle the stop wins (conservative)',()=>{
 const b=[{high:10,low:9,close:9.5},{high:10.5,low:8,close:9}];
 assert.equal(E.outcome(b,0,'BULLISH',8.5,10.2).result,'sl');assert.equal(E.outcome(b,0,'BEARISH',10.4,8.2).result,'sl');
 assert.equal(E.outcome([{high:1,low:1},{high:12,low:9.9}],0,'BULLISH',9,11).result,'tp');assert.equal(E.outcome([{high:1,low:1}],0,'BULLISH',9,11).result,'open');
});
test('htfIndex never looks ahead: a bar that has not closed yet is not used',()=>{
 const h1=[0,1,2].map(i=>({timestamp:Date.parse('2026-11-02T09:00:00Z')+i*3600e3,open:1,high:1,low:1,close:1,volume:1,closed:true}));
 const m15=[{timestamp:Date.parse('2026-11-02T10:15:00Z')},{timestamp:Date.parse('2026-11-02T10:45:00Z')}];
 assert.equal(E.htfIndex(m15,0,'M15',h1,'H1'),0,'10:15 bar closes 10:30; only the 09:00 H1 (closed 10:00) is complete');
 assert.equal(E.htfIndex(m15,1,'M15',h1,'H1'),1,'10:45 bar closes 11:00; the 10:00 H1 closes at exactly 11:00 so it counts');
 assert.equal(E.htfIndex(m15,0,'M15',[],'H1'),-1);
});
test('G19 v2 needs H1 candles and never invents them',()=>assert.equal(C.ex05.evaluate(ctx(C.ex05,walk(300))).status,'insufficient-data'));
test('G19 v2 runs with aligned H1 candles and reports a false-breakout field',()=>{
 const m15=walk(900,5,'M15',undefined,1.5),h1=[];for(let i=0;i<m15.length;i+=4){const s=m15.slice(i,i+4);if(s.length===4)h1.push({timestamp:s[0].timestamp,open:s[0].open,high:Math.max(...s.map(x=>x.high)),low:Math.min(...s.map(x=>x.low)),close:s[3].close,volume:1,closed:true});}
 const r=C.ex05.evaluate(ctx(C.ex05,m15,'M15',{htf:{H1:h1}}));assert.ok(['none','bull-trap','bear-trap'].includes(r.falseBreakout));assert.ok(r.indicators.h1_ema50!==undefined);
});

// ---- G15 opening range (America/New_York, DST aware)
const m1=(isoStart,minutes,f)=>Array.from({length:minutes},(_,i)=>{const t=Date.parse(isoStart)+i*60e3,b=f(i);return {timestamp:t,open:b.o??b.c,high:b.h??b.c,low:b.l??b.c,close:b.c,volume:1,closed:true};});
const g15=(bars,nowIso)=>C.evaluateG15({asset:'GOLD',tf:'M1',bars,htf:{},params:{},now:Date.parse(nowIso)});
test('G15 winter: 09:30 NY = 14:30Z; bullish breakout gives 1R/2R and the opposite side as stop',()=>{
 const bars=m1('2026-12-02T14:00:00Z',40,(i)=>i===30?{c:99.6,h:100,l:99}:i===35?{c:100.5,h:100.6,l:100}:{c:99.6,h:99.8,l:99.4});
 const r=g15(bars,'2026-12-02T14:40:00Z');
 assert.equal(r.direction,'BULLISH');assert.equal(r.levels.entry,100.5);assert.equal(r.levels.stopLoss,99);assert.equal(r.levels.takeProfit1,102);assert.equal(r.levels.takeProfit2,103.5);
 assert.equal(r.history.length,1);assert.equal(r.indicators.range_high,100);assert.ok(r.overlays.some(o=>o.kind==='zone'&&o.tone==='range'));assert.ok(r.overlays.some(o=>o.kind==='zone'&&o.tone==='tp'));
});
test('G15 summer: after DST the same rule uses 13:30Z',()=>{
 const bars=m1('2026-07-01T13:00:00Z',40,(i)=>i===30?{c:99.6,h:100,l:99}:i===33?{c:98.5,h:99,l:98.4}:{c:99.6,h:99.8,l:99.4});
 const r=g15(bars,'2026-07-01T13:40:00Z');assert.equal(r.direction,'BEARISH');assert.equal(r.levels.stopLoss,100);assert.equal(r.levels.entry,98.5);assert.equal(r.levels.takeProfit1,97);
});
test('G15 states: before open, forming candle, no breakout (expired), weekend, missing history, one setup per day',()=>{
 const quiet=m1('2026-12-02T14:00:00Z',90,(i)=>i===30?{c:99.6,h:100,l:99}:{c:99.6,h:99.8,l:99.4});
 assert.equal(g15(quiet.slice(0,20),'2026-12-02T14:20:00Z').status,'monitoring');
 assert.equal(g15(quiet.slice(0,30),'2026-12-02T14:30:30Z').status,'warming-up');
 assert.equal(g15(quiet.slice(0,45),'2026-12-02T14:45:00Z').status,'monitoring');
 assert.equal(g15(quiet,'2026-12-02T15:20:00Z').status,'expired');
 assert.equal(g15(quiet,'2026-12-06T15:20:00Z').status,'market-closed');
 assert.equal(g15(quiet.slice(35),'2026-12-02T15:00:00Z').status,'insufficient-data');
 const two=m1('2026-12-02T14:00:00Z',45,(i)=>i===30?{c:99.6,h:100,l:99}:i===32?{c:100.5,h:100.6,l:100}:i===36?{c:98.5,h:99,l:98}:{c:99.6,h:99.8,l:99.4});
 const r=g15(two,'2026-12-02T14:45:00Z');assert.equal(r.history.length,1);assert.equal(r.direction,'BULLISH');
});
test('G15 breakout must be a COMPLETED CLOSE beyond the range, not just a wick',()=>{
 const bars=m1('2026-12-02T14:00:00Z',45,(i)=>i===30?{c:99.6,h:100,l:99}:i===33?{c:99.8,h:101,l:99.5}:{c:99.6,h:99.8,l:99.4});
 assert.equal(g15(bars,'2026-12-02T14:45:00Z').direction,'NEUTRAL');
});

// ---- registry honesty
test('registry: nothing without original source is marked runnable or verified',()=>{
 for(const s of REG.STRATEGIES){
  if(s.verification==='needs-source'||s.verification==='archived'||s.verification==='not-implemented'){assert.equal(REG.isRunnable(s),false,s.id);assert.equal(s.enabledByDefault,false,s.id);}
  assert.notEqual(s.verification,'verified-port','no strategy may claim verified parity without the original source: '+s.id);
 }
 assert.equal(new Set(REG.STRATEGIES.map(s=>s.id)).size,REG.STRATEGIES.length,'unique ids');
 for(const id of ['ex-10-gann-90-144','tv-04-gold-5m','tv-05-backup'])assert.equal(REG.byId(id).consensus,false);
 for(const s of REG.STRATEGIES.filter(x=>REG.isRunnable(x)))for(const [k,[lo,hi]] of Object.entries(s.bounds))assert.ok(s.defaults[k]>=lo&&s.defaults[k]<=hi,`${s.id}.${k} default within bounds`);
});
test('a hypothetical (not yet triggered) setup still gets green/red zones; a plain monitoring state does not',()=>{
 const cl=[...Array.from({length:40},(_,i)=>100-i*0.5),...Array.from({length:12},(_,i)=>80+i*0.6)];
 for(let k=48;k<=52;k++){const r=C.ex01.evaluate(ctx(C.ex01,fromCloses(cl).slice(0,k)));
  if(r.status==='awaiting-confirmation'||r.status==='potential-setup'){assert.ok(r.levels);assert.ok(r.overlays.some(o=>o.kind==='zone'&&o.tone==='tp'));assert.ok(r.overlays.some(o=>o.kind==='zone'&&o.tone==='sl'));return;}}
 const m=C.ex01.evaluate(ctx(C.ex01,fromCloses(Array(60).fill(100))));assert.equal(m.levels,null);assert.ok(!m.overlays.some(o=>o.kind==='zone'));
});
