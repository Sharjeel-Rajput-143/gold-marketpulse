import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {candleProbability}=await load('candle-probability');
const {viewportAfterRefresh,zoomRange}=await load('chart-viewport');
const t=Date.parse('2026-12-01T00:00:00Z'),step=60000;
const bar=(i,up=i%3!==0)=>({t:t+i*step,o:100,h:103,l:97,c:up?102:98,closed:true});
test('next-candle estimates sum to 100 and ignore forming/future candles',()=>{
 const bars=Array.from({length:500},(_,i)=>bar(i)),now=t+500*step+1000,r=candleProbability(bars,'1m',now);
 assert.ok(r.up!==null);assert.equal(r.up+r.down,100);assert.equal(r.target,t+500*step);assert.ok(r.sample>=30);
 assert.deepEqual(candleProbability([...bars,{...bar(500),closed:false},bar(501)],'1m',now),r);
 assert.equal(candleProbability(bars,'1m',now+step).up,null);
 assert.equal(candleProbability(bars.slice(-20),'1m',now).up,null);
});
test('gaps break context and flats do not masquerade as bearish',()=>{
 const bars=Array.from({length:500},(_,i)=>bar(i)),now=t+500*step+1;
 assert.equal(candleProbability(bars.filter((_,i)=>i!==497),'1m',now).up,null);
 const flat=bars.map(b=>({...b,c:b.o}));assert.equal(candleProbability(flat,'1m',now).up,null);
});
test('viewport follows live or preserves historical anchor after rolling trim',()=>{
 const a=Array.from({length:100},(_,i)=>({t:i})),b=Array.from({length:100},(_,i)=>({t:i+1}));
 assert.deepEqual(viewportAfterRefresh(a,b,{from:10,to:30}),{from:9,to:29});
 assert.deepEqual(viewportAfterRefresh(a,b,{from:30,to:103}),{from:30,to:103});
 assert.deepEqual(zoomRange({from:0,to:100},.8),{from:20,to:100});
});
