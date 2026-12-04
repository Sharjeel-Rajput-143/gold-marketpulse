import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {DEMO_SCENARIOS,demoCandles}=await load('pricing-demo');
test('synthetic bullish, bearish and wait sequences agree with the scenario',()=>{
 for(const s of DEMO_SCENARIOS){const c=demoCandles(s);assert.equal(c.length,18);assert.equal(Math.sign(c.at(-1).close-c[0].open),s.step);for(const b of c){assert.ok(b.high>=Math.max(b.open,b.close));assert.ok(b.low<=Math.min(b.open,b.close));}}
});
