import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {selectiveDirection,spotObservation,advance,accuracy,HORIZON,TOLERANCE}=await load('gold-direction');
const now=Date.parse('2026-12-04T15:00:00Z');
const spot={at:now,price:4000};
const frames=['M15','H1','H4'].map(tf=>({tf,stale:false,source:'PAXG proxy',closedAt:now,analysis:{overall:'BULLISH',trend:'BULLISH',momentum:'BULLISH',volatility:'Normal',regime:'Strong uptrend'}}));
const input={frames,range:{high:3999,low:3950,lastClose:4000,closedAt:now,source:'PAXG proxy'},macro:[],headline:null,newsRisk:'LOW',spot,now};
test('requires alignment, momentum, freshness and breakout',()=>{
 assert.equal(selectiveDirection(input).direction,'BULLISH');
 assert.equal(selectiveDirection({...input,frames:frames.slice(0,2)}).direction,null);
 assert.equal(selectiveDirection({...input,newsRisk:'UNKNOWN'}).direction,null);
 assert.equal(selectiveDirection({...input,spot:null}).direction,null);
 assert.equal(selectiveDirection({...input,range:{...input.range,lastClose:3998}}).direction,null);
 assert.equal(selectiveDirection({...input,macro:[{stale:false,direction:'BEARISH'}]}).direction,null);
});
test('rejects proxy, future, stale and missing spot timestamps',()=>{
 const p={price:4000,source:'Gold API XAU/USD spot',providerAt:new Date(now).toISOString()};
 assert.deepEqual(spotObservation(p,now),spot);
 assert.equal(spotObservation({...p,source:'PAXG'},now),null);
 assert.equal(spotObservation(p,now-1),null);
 assert.equal(spotObservation(p,now+90001),null);
});
test('prospective record is immutable and only a quote at or after due time resolves it',()=>{
 const a=advance([],selectiveDirection(input),spot,now);
 const b=advance(a,{direction:'BEARISH',reason:'changed'},spot,now+30000);
 assert.equal(b.length,1);assert.equal(b[0].direction,'BULLISH');
 const c=advance(b,{direction:null,reason:'wait'},{at:now+HORIZON-1,price:4003},now+HORIZON);
 assert.equal(c.find(x=>x.slot===now).result,'PENDING');
 const d=advance(c,{direction:null,reason:'wait'},{at:now+HORIZON+500,price:4003},now+HORIZON+500);
 assert.equal(d.find(x=>x.slot===now).result,'CORRECT');
 assert.equal(accuracy(d).coverage,50);assert.equal(accuracy(d).accuracy,null);
});
test('missed and flat outcomes are not wins',()=>{
 const a=advance([],selectiveDirection(input),spot,now);
 const b=advance(a,{direction:null,reason:'wait'},null,now+HORIZON+TOLERANCE+90001);
 assert.equal(b[0].result,'MISSED');assert.equal(accuracy(b).missed,1);
 const c=advance(a,{direction:null,reason:'wait'},{at:now+HORIZON,price:4000},now+HORIZON);
 assert.equal(accuracy(c).flat,1);assert.equal(accuracy(c).correct,0);
});
test('no retrospective predictions and no accuracy claim below threshold',()=>{
 assert.deepEqual(advance([],selectiveDirection(input),spot,now+TOLERANCE+1),[]);
 const row=advance([],selectiveDirection(input),spot,now)[0];
 const records=Array.from({length:100},(_,i)=>({...row,slot:now-i*HORIZON,result:i<80?'CORRECT':i<90?'WRONG':'MISSED'}));
 assert.equal(accuracy(records).accuracy,null);assert.equal(accuracy(records).conservativeAccuracy,80);
 assert.equal(accuracy(records).outcomeCoverage,90);
});

// Fixed regression fixtures for guardrails, not evidence of market forecast accuracy.
test('golden guardrails reject invalid prices, future data, mismatched sources and unknown volatility',()=>{
 const cases=[
  {...input,spot:{price:NaN,at:now}},
  {...input,spot:{price:4000,at:now+1}},
  {...input,spot:{price:4000,at:now-90001}},
  {...input,frames:frames.map(f=>({...f,closedAt:now+1}))},
  {...input,frames:frames.map(f=>({...f,closedAt:null}))},
  {...input,frames:frames.map(f=>({...f,analysis:{...f.analysis,volatility:'n/a'}}))},
  {...input,range:{...input.range,source:'different'}},
  {...input,range:{...input.range,high:NaN}},
  {...input,range:{...input.range,closedAt:now-1000}},
  {...input,range:{...input.range,high:3900,low:3950}},
  {...input,newsRisk:'HIGH'},
  {...input,headline:{itemsUsed:2,direction:'BEARISH',at:new Date(now).toISOString()}}
 ];
 for(const x of cases)assert.equal(selectiveDirection(x).direction,null);
});
test('bearish direction has symmetric confirmation requirements',()=>{
 const bear=frames.map(f=>({...f,analysis:{...f.analysis,overall:'BEARISH',trend:'BEARISH',momentum:'BEARISH',regime:'Strong downtrend'}}));
 assert.equal(selectiveDirection({...input,frames:bear,range:{...input.range,lastClose:3949}}).direction,'BEARISH');
 assert.equal(selectiveDirection({...input,frames:bear}).direction,null);
});
test('preserve old versions, exclude them from new quality statistics',()=>{
 const row=advance([],selectiveDirection(input),spot,now)[0];
 const old={...row,version:'gold-direction-v1',result:'CORRECT'};
 const next=advance([old],selectiveDirection(input),spot,now);
 assert.equal(next.length,2);assert.equal(accuracy(next).calls,1);assert.equal(accuracy(next).correct,0);
});
test('naive baselines use the same observed outcome set',()=>{
 const row=advance([],selectiveDirection(input),spot,now)[0];
 const records=Array.from({length:100},(_,i)=>({...row,slot:now-i*HORIZON,result:i<60?'CORRECT':i<90?'WRONG':'FLAT',end:{at:now+HORIZON,price:i<60?4001:i<90?3999:4000}}));
 const q=accuracy(records);assert.equal(q.accuracy,60);assert.equal(q.alwaysUp,60);assert.equal(q.alwaysDown,30);assert.equal(q.baselineSample,100);
});
