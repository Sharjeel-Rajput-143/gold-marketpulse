import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {alignedReturns,correlation,parseDaily,pairContext}=await load('intermarket');
const {replayBreakouts}=await load('setup-replay');
test('correlation of returns measures both inverse and positive relationships',()=>{
 const x=Array.from({length:30},(_,i)=>({date:String(i),equity:i-15,metal:15-i}));
 assert.equal(correlation(x),-1);
 assert.equal(correlation(x.map(r=>({...r,metal:r.equity}))),1);
 assert.equal(correlation(x.slice(0,10)),null);
 assert.equal(correlation(x.map(r=>({...r,metal:2}))),null);
});
test('daily join refuses to bridge a missing observation',()=>{
 const a=[{date:'2026-12-01',close:100},{date:'2026-12-02',close:101},{date:'2026-12-03',close:102}],b=[a[0],a[2]];
 assert.deepEqual(alignedReturns(a,b),[]);
 const parsed=parseDaily({meta:{symbol:'SPY',interval:'1day',currency:'USD'},values:[{datetime:'2026-12-03',close:'100'},{datetime:'2026-12-04',close:'101'}]},'SPY',Date.parse('2026-12-04T20:00:00Z'));
 assert.equal(parsed.length,1);assert.equal(parsed[0].date,'2026-12-03');
 assert.equal(pairContext(a,b,Date.parse('2026-12-04T20:00:00Z')).mode,'UNAVAILABLE');
});
const t=Date.parse('2026-12-01T00:00:00Z'),step=900000;
const bar=(i,o=100,h=101,l=99,c=100)=>({timestamp:t+i*step,open:o,high:h,low:l,close:c,volume:1,closed:true});
test('replay enters on next open, conservatively resolves both-touch and does not count forming candle',()=>{
 const bars=[...Array.from({length:20},(_,i)=>bar(i)),bar(20,100,103,99,102),bar(21,102,108,98,103),...Array.from({length:7},(_,i)=>bar(i+22))];
 const r=replayBreakouts(bars,t+30*step);assert.equal(r.count,1);assert.equal(r.stop,1);assert.equal(r.ambiguous,1);assert.equal(r.targetRate,null);
 assert.equal(replayBreakouts(bars.map((b,i)=>i===20?{...b,closed:false}:b),t+30*step).count,0);
 assert.equal(replayBreakouts(bars.filter((b,i)=>i!==23),t+30*step).count,0);
});
