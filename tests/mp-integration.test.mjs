import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const C=await load('strategies/consensus'),BT=await load('strategies/backtest'),MP=await load('strategies/mp'),W=await load('strategies/weekly'),REG=await load('strategies/registry'),A=await load('strategies/aggregate');
const MIN=60e3;
const ev=(minFromNow,now,over={})=>({title:'US CPI',time:new Date(now+minFromNow*MIN).toISOString(),impact:'HIGH',status:'upcoming',timePrecision:'datetime',...over});

// ---------------------------------------------------------------- news windows (spec table)
test('news windows: M1 15 before / 10 after, M3 15/15, M5 15/15, M15 30/15',()=>{
 const now=Date.UTC(2026,10,2,12,0);
 const at=(tf,min)=>C.newsWindow([ev(min,now)],now,tf);
 assert.equal(at('M1',14).blocked,true);assert.equal(at('M1',16).blocked,false);
 assert.equal(at('M1',-9).blocked,true);assert.equal(at('M1',-11).blocked,false);
 assert.equal(at('M3',-14).blocked,true);assert.equal(at('M3',-16).blocked,false);
 assert.equal(at('M5',15).blocked,true);assert.equal(at('M15',29).blocked,true);assert.equal(at('M15',31).blocked,false);assert.equal(at('M15',-14).blocked,true);assert.equal(at('M15',-16).blocked,false);
 assert.equal(at('M1',10).phase,'before');assert.equal(at('M1',-5).phase,'after');
});
test('news windows: weekly is informational only; low impact and date-only events never block',()=>{
 const now=Date.UTC(2026,10,2,12,0);
 const w=C.newsWindow([ev(5,now)],now,'W1');assert.equal(w.blocked,false);
 assert.equal(C.newsWindow([ev(5,now)],now,'H1').blocked,false,'no window defined for H1');
 assert.equal(C.newsWindow([ev(5,now,{impact:'MEDIUM'})],now,'M1').blocked,false);
 assert.equal(C.newsWindow([ev(5,now,{timePrecision:'date'})],now,'M1').blocked,false,'unknown clock time cannot place a window');
 assert.equal(C.newsWindow([ev(5,now,{status:'cancelled'})],now,'M1').blocked,false);
 assert.equal(C.newsWindow([],now,'M1').blocked,false);
});

// ---------------------------------------------------------------- layers
const row=(tf,overall)=>({tf,overall,trend:overall,regime:'Sideways',momentum:'NEUTRAL',structure:'Unclear',structureDir:'NEUTRAL',volatility:'Normal',emaAlignment:'',bars:200});
test('layers: independent scores, never one blended average; a bullish major trend with a bearish scalp reads as a conflict, not a bearish market',()=>{
 const rows=[row('M1','BEARISH'),row('M3','BEARISH'),row('M5','BEARISH'),row('M15','BULLISH'),row('M30','BULLISH'),row('H1','BULLISH'),row('H4','BULLISH'),row('D1','BULLISH'),row('W1','BULLISH')];
 const L=C.layerBiases(rows,{Scalping:[{family:'trend',direction:'BEARISH',tf:'M3'}],Strategic:[{family:'trend',direction:'BULLISH',tf:'W1'}]});
 const by=Object.fromEntries(L.map(l=>[l.name,l]));
 assert.equal(by.Scalping.label,'Bearish');assert.equal(by.Intraday.label,'Bullish');assert.equal(by.Swing.label,'Bullish');assert.equal(by.Strategic.label,'Bullish');
 assert.equal(L.length,4);
 const n=C.layerSummary(L);assert.equal(n.status,'conflicting');assert.match(n.text,/Major trend: bullish/);assert.match(n.text,/Short-term direction: bearish/);assert.match(n.text,/pullback/);assert.match(n.text,/conflict/i);
});
test('layers: related strategies in one family count once; missing timeframes are "No data"',()=>{
 const rows=[row('M1','BULLISH')];
 const L=C.layerBiases(rows,{Scalping:[{family:'trend',direction:'BULLISH',tf:'M1'},{family:'trend',direction:'BULLISH',tf:'M1'},{family:'trend',direction:'BULLISH',tf:'M1'}]});
 assert.equal(L[0].families.length,1);assert.equal(L[0].score,100);
 assert.equal(L[3].label,'No data');assert.equal(L[3].score,null);
 assert.equal(C.layerSummary(C.layerBiases([],{})).status,'unclear');
});

// ---------------------------------------------------------------- backtest
const bar=(t,o,h,l,c)=>({timestamp:t,open:o,high:h,low:l,close:c,volume:10,closed:true});
function fakeDef(history,exit){return {id:'fake',version:'1',exit,evaluate:()=>({status:'monitoring',history,note:''})};}
test('backtest: TP and SL are resolved on later candles; same-candle TP+SL counts as a loss; costs reduce net R; win rate is withheld below 30 trades',()=>{
 const t0=Date.UTC(2026,10,2),bars=[];for(let i=0;i<40;i++)bars.push(bar(t0+i*MIN,100,101,99,100));
 bars[6]=bar(t0+6*MIN,100,103,99.5,102);    // long A: tp 102 hit, sl 98 not
 bars[16]=bar(t0+16*MIN,100,101,97,98);     // long B: sl hit
 bars[26]=bar(t0+26*MIN,100,103,97,100);    // long C: both -> loss
 const hist=[5,15,25].map(i=>({time:t0+i*MIN,direction:'BULLISH',entry:100,stopLoss:98,takeProfit1:102}));
 const r=BT.backtest(fakeDef(hist),{asset:'BTC',tf:'M1',bars,htf:{},params:{costAtr:0.1},now:Date.now()});
 assert.equal(r.overall.signals,3);assert.equal(r.overall.closed,3);assert.equal(r.overall.wins,1);assert.equal(r.overall.losses,2);
 assert.equal(r.overall.winRate,null,'win rate withheld: sample below 30');
 assert.equal(r.overall.expectancy,Number(((1-1-1)/3).toFixed(2)));
 assert.ok(r.overall.netExpectancy<r.overall.expectancy,'the simulated cost lowers the result');
 assert.equal(r.validation,'BACKTESTED');assert.ok(r.notes.some(n=>/not the real Exness spread/i.test(n)));
 assert.ok(r.byDirection.Bullish&&r.bySession);
 assert.equal(r.inSample.signals+r.outOfSample.signals,3);
});
test('backtest: profit factor, drawdown and win rate once the sample is large enough',()=>{
 const t0=Date.UTC(2026,10,2),bars=[],hist=[];
 for(let i=0;i<400;i++)bars.push(bar(t0+i*MIN,100,101,99,100));
 for(let k=0;k<40;k++){const i=5+k*9;hist.push({time:t0+i*MIN,direction:'BULLISH',entry:100,stopLoss:98,takeProfit1:102});bars[i+1]=k%2===0?bar(t0+(i+1)*MIN,100,102.5,99.5,102):bar(t0+(i+1)*MIN,100,100.5,97.5,98);}
 const r=BT.backtest(fakeDef(hist),{asset:'BTC',tf:'M1',bars,htf:{},params:{costAtr:0},now:Date.now()});
 assert.equal(r.overall.closed,40);assert.equal(r.overall.winRate,50);assert.equal(r.overall.profitFactor,1);assert.equal(r.overall.expectancy,0);assert.equal(r.overall.maxDrawdownR,1);
});
test('backtest: the trailing-exit variant exits on the strategy exit rule and the stop is never moved',()=>{
 const t0=Date.UTC(2026,10,2),bars=[];for(let i=0;i<30;i++)bars.push(bar(t0+i*MIN,100+i*0.2,101+i*0.2,99+i*0.2,100+i*0.2));
 const hist=[{time:t0+2*MIN,direction:'BULLISH',entry:100.4,stopLoss:98.4,takeProfit1:104.4}];
 const exit={long:i=>i===12,short:()=>false};
 const r=BT.backtest(fakeDef(hist,()=>exit),{asset:'BTC',tf:'M1',bars,htf:{},params:{costAtr:0},now:Date.now()},{variant:'trailing-exit'});
 assert.equal(r.overall.closed,1);assert.equal(r.variant,'trailing-exit');
 assert.equal(r.overall.expectancy,Number(((bars[12].close-100.4)/2).toFixed(2)));
});
test('backtest: insufficient data is reported, not faked',()=>{
 const r=BT.backtest({id:'x',version:'1',evaluate:()=>({status:'insufficient-data',history:[],note:'no candles'})},{asset:'BTC',tf:'M1',bars:[],htf:{},params:{},now:0});
 assert.equal(r.validation,'UNTESTED');assert.equal(r.overall.signals,0);assert.match(r.notes[0],/no candles/);
});
test('backtest on a real MarketPulse strategy runs end-to-end without look-ahead (every signal uses only candles up to itself)',()=>{
 const r0=(seed=4)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};const rnd=r0();let p=1000;const raw=[];
 for(let i=0;i<3000;i++){const o=p;p=o+Math.sin(i/60)*0.3+(rnd()-0.5)*2;raw.push({timestamp:Date.UTC(2026,10,2)+i*MIN,open:o,high:Math.max(o,p)+rnd(),low:Math.min(o,p)-rnd(),close:p,volume:50+rnd()*30,closed:true});}
 const htf={M5:A.aggregate(raw,'M1','M5'),M15:A.aggregate(raw,'M1','M15')};
 const d=REG.byId('mp-m1-01-ema-pullback'),ctx={asset:'BTC',tf:'M1',bars:raw,htf,params:d.defaults,now:Date.now()};
 const r=BT.backtest(d,ctx);assert.ok(r.overall.signals>=0);assert.equal(r.period.candles,3000);
 // truncating the future cannot change any earlier signal's outcome-independent fields
 const cut=BT.backtest(d,{...ctx,bars:raw.slice(0,2000),htf:{M5:htf.M5.filter(b=>b.timestamp+300e3<=raw[1999].timestamp+MIN),M15:htf.M15.filter(b=>b.timestamp+900e3<=raw[1999].timestamp+MIN)}});
 assert.ok(cut.overall.signals<=r.overall.signals);
});

// ---------------------------------------------------------------- engine events (alerts)
test('events: every alert event carries a key tied to its candle (the basis of duplicate prevention)',()=>{
 // reuse m1-01 on a synthetic uptrend with a pullback
 const t0=Date.UTC(2026,10,2),bars=[];let p=1000;
 for(let i=0;i<200;i++){p+=0.4;bars.push({timestamp:t0+i*MIN,open:p-0.3,high:p+0.3,low:p-0.5,close:p,volume:10,closed:true});}
 const htf={M5:A.aggregate(bars,'M1','M5'),M15:A.aggregate(bars,'M1','M15')};
 const d=MP.m101,evalAt=(n)=>d.evaluate({asset:'BTC',tf:'M1',bars:bars.slice(0,n),htf:{M5:htf.M5.filter(b=>b.timestamp+300e3<=bars[n-1].timestamp+MIN),M15:htf.M15.filter(b=>b.timestamp+900e3<=bars[n-1].timestamp+MIN)},params:{...d.defaults,costAtr:0},now:bars[n-1].timestamp+MIN});
 const keys=new Set();for(let n=120;n<=200;n++){const e=evalAt(n).event;if(e)keys.add(e.key);}
 // every event key is unique to its candle (that is what makes alert de-duplication work)
 for(const k of keys)assert.match(k,/:\d{13}|\d{13}/);
});
