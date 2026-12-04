import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const K=await load('strategies/consensus'),F=await load('strategies/forwardtest'),G=await load('strategies/regime');
const O=await load('strategies/orchestrator').catch(()=>null);
const REG=await load('strategies/registry');

const res=(direction,status='confirmed')=>({status,direction,strength:80,levels:null,checks:[],reasons:[],invalidations:[],conflicts:[],indicators:{},signalTime:1,expiresAt:null,overlays:[],history:[]});
const mem=(id,family,direction,status='confirmed',stateOnly=false)=>({id,family,consensus:true,stateOnly,result:res(direction,status)});
const row=(tf,d)=>({tf,trend:d,emaAlignment:'',momentum:d,structure:'',structureDir:d,volatility:'Normal',overall:d,regime:'Strong uptrend',bars:300});
const rows=d=>['M15','M30','H1','H4','D1'].map(tf=>row(tf,d));

test('five similar EMA strategies in one family count as ONE vote',()=>{
 const v=K.familyVotes([1,2,3,4,5].map(i=>mem('ema'+i,'trend','BULLISH')));
 assert.equal(v.length,1);assert.equal(v[0].direction,'BULLISH');assert.equal(v[0].members.length,5);
 const c=K.computeConsensus({rows:rows('BULLISH'),members:[1,2,3,4,5].map(i=>mem('ema'+i,'trend','BULLISH')),news:undefined,stale:false,newsRisk:'LOW'});
 assert.equal(c.breakdown.find(b=>b.name==='Strategy-family agreement').detail.startsWith('1 directional famil'),true);
});
test('experimental and utility families never enter the consensus',()=>{
 const v=K.familyVotes([mem('g','experimental','BULLISH'),mem('u','utility','BULLISH'),{...mem('x','trend','BULLISH'),consensus:false}]);assert.equal(v.length,0);
});
test('setups only vote while live; a mere monitoring setup strategy does not, a state filter does',()=>{
 assert.equal(K.familyVotes([mem('a','breakout','BULLISH','monitoring',false)])[0].direction,'NEUTRAL');
 assert.equal(K.familyVotes([mem('a','trend','BULLISH','monitoring',true)])[0].direction,'BULLISH');
 assert.equal(K.familyVotes([mem('a','breakout','BULLISH','expired')])[0].direction,'NEUTRAL');
});
test('aligned bullish evidence → STRONG_BULLISH; weights sum to 1',()=>{
 assert.ok(Math.abs(Object.values(K.DEFAULT_WEIGHTS).reduce((a,b)=>a+b,0)-1)<1e-9);
 const c=K.computeConsensus({rows:rows('BULLISH'),members:[mem('a','trend','BULLISH','monitoring',true),mem('b','momentum','BULLISH'),mem('c','breakout','BULLISH')],news:{direction:'BULLISH',itemsUsed:5},stale:false,newsRisk:'LOW'});
 assert.equal(c.label,'STRONG_BULLISH');assert.equal(c.score,100);
});
test('missing news evidence counts as neutral, never as a vote',()=>{
 const c=K.computeConsensus({rows:rows('BULLISH'),members:[mem('b','momentum','BULLISH')],news:{direction:'BEARISH',itemsUsed:1},stale:false,newsRisk:'LOW'});
 assert.equal(c.breakdown.find(b=>b.name==='News & macro').value,0);
});
test('conflicts: opposing families, or HTF vs short-term, give CONFLICTING',()=>{
 const f=K.computeConsensus({rows:rows('BULLISH'),members:[mem('a','trend','BULLISH'),mem('b','momentum','BULLISH'),mem('c','breakout','BEARISH'),mem('d','session','BEARISH')],news:undefined,stale:false,newsRisk:'LOW'});
 assert.equal(f.label,'CONFLICTING');
 const mixed=[...rows('BULLISH').filter(r=>['H4','D1'].includes(r.tf)),row('M15','BEARISH'),row('M30','BEARISH'),row('H1','BEARISH')];
 const g=K.computeConsensus({rows:mixed,members:[mem('b','momentum','BEARISH')],news:undefined,stale:false,newsRisk:'LOW'});assert.equal(g.label,'CONFLICTING');
});
test('stale data and imminent high-impact news block the setup',()=>{
 const base={rows:rows('BULLISH'),members:[mem('b','momentum','BULLISH')],news:undefined};
 assert.equal(K.computeConsensus({...base,stale:true,newsRisk:'LOW'}).label,'NO_TRADE_SETUP');
 assert.equal(K.computeConsensus({...base,stale:false,newsRisk:'HIGH'}).label,'NO_TRADE_SETUP');
});
test('no higher-timeframe data → INSUFFICIENT_DATA, not a guess',()=>assert.equal(K.computeConsensus({rows:rows('BULLISH').filter(r=>!['H4','D1'].includes(r.tf)),members:[],news:undefined,stale:false,newsRisk:'LOW'}).label,'INSUFFICIENT_DATA'));
test('newsRisk thresholds',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z'),ev=(mins,extra={})=>({time:new Date(now+mins*60e3).toISOString(),impact:'HIGH',status:'upcoming',timePrecision:'datetime',...extra});
 assert.equal(K.newsRisk([ev(30)],now),'HIGH');assert.equal(K.newsRisk([ev(120)],now),'MEDIUM');assert.equal(K.newsRisk([ev(600)],now),'LOW');assert.equal(K.newsRisk([],now),'UNKNOWN');
 assert.equal(K.newsRisk([ev(30,{timePrecision:'date'})],now),'LOW','date-only events have no known time, so they cannot raise an imminent warning');assert.equal(K.newsRisk([ev(30,{impact:'MEDIUM'})],now),'LOW');
});

// ---- forward testing
const sig={status:'confirmed',direction:'BULLISH',signalTime:1000,levels:{entry:100,stopLoss:99,takeProfit1:101.5,takeProfit2:null,takeProfit3:null,riskReward:1.5}};
const meta={strategyId:'s',version:'1',asset:'BTC',tf:'M15',params:{a:1},dataSource:'x',tfMs:900e3};
test('a signal is recorded once and never rewritten',()=>{
 const a=F.recordNew([],sig,meta,1000+900e3);assert.equal(a.length,1);assert.equal(a[0].observedLate,false);
 const b=F.recordNew(a,{...sig,levels:{...sig.levels,entry:555}},meta,5e6);assert.equal(b,a);assert.equal(b[0].entry,100);
 assert.equal(F.recordNew([],{...sig,status:'monitoring'},meta,1).length,0);assert.equal(F.recordNew([],{...sig,direction:'NEUTRAL'},meta,1).length,0);
 assert.equal(F.recordNew([],sig,meta,1000+900e3*10)[0].observedLate,true,'seen long after the candle: flagged');
});
const bars=[{timestamp:1000,high:100,low:99.5,close:100},{timestamp:1900,high:101,low:99.6,close:100.5},{timestamp:2800,high:102,low:100,close:101.8}];
const tfMs=()=>900e3;
test('outcomes: TP, SL, same-candle tie = loss, still open, expired',()=>{
 const rec=(o={})=>({...F.recordNew([],sig,meta,2e6)[0],...o});
 assert.equal(F.resolveOutcomes([rec()],()=>bars,3e6,40,tfMs)[0].outcome,'tp');assert.equal(F.resolveOutcomes([rec()],()=>bars,3e6,40,tfMs)[0].r,1.5);
 assert.equal(F.resolveOutcomes([rec({stopLoss:99.55})],()=>[bars[0],{timestamp:1900,high:99.9,low:99.5,close:99.6}],3e6,40,tfMs)[0].outcome,'sl');
 assert.equal(F.resolveOutcomes([rec()],()=>[bars[0],{timestamp:1900,high:102,low:98,close:100}],3e6,40,tfMs)[0].outcome,'sl','TP and SL in one candle → loss');
 assert.equal(F.resolveOutcomes([rec()],()=>[bars[0],{timestamp:1900,high:100.4,low:99.6,close:100}],3e6,40,tfMs)[0].outcome,'open');
 assert.equal(F.resolveOutcomes([rec()],()=>[bars[0],{timestamp:1900,high:100.4,low:99.6,close:100}],1000+900e3*41,40,tfMs)[0].outcome,'expired');
 assert.equal(F.resolveOutcomes([rec({outcome:'tp',r:1.5})],()=>undefined,3e6,40,tfMs)[0].outcome,'tp');
});
test('win rate is withheld below 30 closed trades, reported with sample at 30',()=>{
 const mk=(n,wins)=>Array.from({length:n},(_,i)=>({outcome:i<wins?'tp':'sl',r:i<wins?1.5:-1,signalTime:1000+i}));
 const s=F.stats(mk(29,20));assert.equal(s.winRate,null);assert.equal(s.sufficient,false);assert.match(s.note,/too few/);assert.equal(s.closed,29);
 const t=F.stats(mk(30,18));assert.equal(t.winRate,60);assert.equal(t.sufficient,true);assert.equal(t.expectancy,+((18*1.5-12)/30).toFixed(2));assert.equal(t.from,1000);
 assert.equal(F.stats([]).closed,0);
});

// ---- regime
const trendBars=Array.from({length:200},(_,i)=>({timestamp:i*9e5,open:100+i*.5,high:101+i*.5,low:99.5+i*.5,close:100.8+i*.5,volume:1,closed:true}));
test('regime: too little data is "Insufficient data", clean trend is a strong uptrend',()=>{
 assert.equal(G.classifyRegime(trendBars.slice(0,40)).regime,'Insufficient data');
 assert.equal(G.classifyRegime(trendBars).regime,'Strong uptrend');
 const a=G.analyzeTimeframe('H1',trendBars);assert.equal(a.trend,'BULLISH');assert.equal(a.emaAlignment.includes('>'),true);
 assert.equal(G.analyzeTimeframe('H1',trendBars.slice(0,30)).regime,'Insufficient data');
});

// ---- parameters
test('parameter validation rejects unknown keys, wrong types, out-of-range values and fast ≥ slow',()=>{
 if(!O)return;const def=REG.byId('ex-01-ema-9-21');
 assert.equal(O.validateParams(def,{fast:5}).fast,5);
 assert.throws(()=>O.validateParams(def,{evil:1}),/Unknown parameter/);assert.throws(()=>O.validateParams(def,{fast:'9'}),/number/);assert.throws(()=>O.validateParams(def,{fast:999}),/between/);assert.throws(()=>O.validateParams(def,{fast:30,slow:10}),/fast must be smaller/);
 assert.throws(()=>O.validateParams(def,[1]),/object/);
});
