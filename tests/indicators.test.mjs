import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const js=ts.transpileModule(readFileSync(new URL('../lib/indicators.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {ema,rsi,techSignal}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const candles=closes=>closes.map((c,i)=>({t:i,o:c,h:c,l:c,c}));
const rising=Array.from({length:100},(_,i)=>100+i), falling=rising.toReversed();
test('ema of constant series is constant',()=>assert.deepEqual(ema([5,5,5,5],3),[5,5,5,5]));
test('rsi is 100 on a pure uptrend and low on a downtrend',()=>{assert.equal(rsi(rising),100);assert.ok(rsi(falling)<5);});
test('rsi null with too little data',()=>assert.equal(rsi([1,2,3]),null));
// Realistic fixtures for the confirmed-breakout rule: closed candles, recent data, RSI not saturated, last close beyond the prior 20-bar range.
const HOUR=3600000,NOW=Date.UTC(2026,11,8,12,30);
const dated=(closes,tfMs=HOUR,end=NOW)=>closes.map((c,i)=>({t:end-(closes.length-i)*tfMs,o:c,h:c+0.5,l:c-0.5,c}));
const trend=(dir)=>{const v=[];for(let i=0;i<99;i++)v.push(200+dir*(i*0.3)+(i%2?1:-1)*1.0);v.push(v[98]+dir*4);return v;};
test('confirmed breakout with aligned momentum on fresh closed candles is bullish / bearish',()=>{
 const up=techSignal('BTC','1h',dated(trend(1)),'t',NOW),dn=techSignal('BTC','1h',dated(trend(-1)),'t',NOW);
 assert.equal(up.direction,'BULLISH',up.notes.join(' | '));assert.equal(dn.direction,'BEARISH',dn.notes.join(' | '));
});
test('the same breakout on STALE candles gives no direction',()=>{
 const old=dated(trend(1),HOUR,NOW-10*HOUR);
 const r=techSignal('BTC','1h',old,'t',NOW);assert.equal(r.direction,'NEUTRAL');assert.ok(r.notes.some(n=>/Stale/.test(n)));
});
test('a perfectly straight, overbought rise (RSI 100) is NOT a buy signal',()=>{
 const r=techSignal('BTC','1h',dated(rising),'t',NOW);assert.equal(r.direction,'NEUTRAL');assert.ok(r.rsi>=75);
});
test('flat market is neutral',()=>assert.equal(techSignal('GOLD','1d',dated(Array(100).fill(50),86400000),'t',NOW).direction,'NEUTRAL'));
test('too few candles throws',()=>assert.throws(()=>techSignal('BTC','1h',candles([1,2,3]),'t')));
test('flat series rsi is 50',()=>assert.equal(rsi(Array(30).fill(10)),50));
