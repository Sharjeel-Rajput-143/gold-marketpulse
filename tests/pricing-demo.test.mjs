import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {DEMO_SCENARIOS,demoCandles}=await load('pricing-demo');
test('synthetic bullish, bearish and wait sequences agree with the scenario',()=>{
 for(const s of DEMO_SCENARIOS){const c=demoCandles(s);assert.equal(c.length,18);assert.equal(Math.sign(c.at(-1).close-c[0].open),s.step);for(const b of c){assert.ok(b.high>=Math.max(b.open,b.close));assert.ok(b.low<=Math.min(b.open,b.close));}}
});

const {demoFrame,TICKS_PER_CANDLE}=await load('pricing-demo');
test('forming candle changes on ticks and closes into contiguous rolling history',()=>{
 for(const s of DEMO_SCENARIOS){
  const start=demoFrame(s,0),middle=demoFrame(s,12),end=demoFrame(s,TICKS_PER_CANDLE);
  assert.equal(start.candles.length,18);
  assert.equal(start.candles.at(-1).closed,false);
  assert.notEqual(middle.candles.at(-1).close,start.candles.at(-1).close);
  assert.equal(end.candles.at(-2).closed,true);
  assert.equal(end.candles.at(-1).index,start.candles.at(-1).index+1);
  assert.ok(Math.abs(end.candles.at(-2).close-end.candles.at(-1).open)<1e-10);
  for(const c of [...middle.candles,...end.candles]){assert.ok(c.high>=Math.max(c.open,c.close));assert.ok(c.low<=Math.min(c.open,c.close));}
 }
 assert.deepEqual(demoFrame(DEMO_SCENARIOS[0],240*TICKS_PER_CANDLE),demoFrame(DEMO_SCENARIOS[0],0));
});
