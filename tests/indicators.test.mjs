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
test('uptrend is bullish, downtrend bearish',()=>{
 assert.equal(techSignal('BTC','1h',candles(rising),'t').direction,'BULLISH');
 assert.equal(techSignal('BTC','1h',candles(falling),'t').direction,'BEARISH');
});
test('flat market is neutral',()=>assert.equal(techSignal('GOLD','1d',candles(Array(100).fill(50)),'t').direction,'NEUTRAL'));
test('too few candles throws',()=>assert.throws(()=>techSignal('BTC','1h',candles([1,2,3]),'t')));
test('flat series rsi is 50',()=>assert.equal(rsi(Array(30).fill(10)),50));
