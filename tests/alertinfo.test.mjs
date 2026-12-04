import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const A=await load('alertinfo');

test('technical alert: asset, direction and a minutes/hours window from the chart timeframe',()=>{
 const i=A.describeAlert({id:'tech:GOLD:1h:BEARISH:2026-12-01T00',title:'x'});
 assert.deepEqual([i.kind,i.asset,i.direction,i.window],['outlook','GOLD','DOWN','next 2–4 hours']);assert.match(i.text,/Gold now leans down on the 1-hour chart/);
 assert.equal(A.describeAlert({id:'tech:BTC:5m:BULLISH:x',title:''}).window,'next 10–20 min');
 assert.equal(A.describeAlert({id:'tech:BTC:4h:BULLISH:x',title:''}).window,'next 8–16 hours');
});
test('old "24h headline signal" alerts become a forward-looking outlook',()=>{
 const i=A.describeAlert({id:'signal:BTC:BEARISH:+ a|b',title:'BTC: BEARISH headline signal (last 24h)'});
 assert.equal(i.kind,'outlook');assert.equal(i.direction,'DOWN');assert.equal(i.window,'next few hours');assert.match(i.text,/Bitcoin leans down based on the latest news/);assert.doesNotMatch(i.text+i.window,/24h/);
});
test('news alerts keep the headline and use saved direction when present',()=>{
 const i=A.describeAlert({id:'news:abc',title:'Gold slips below $3,650',dir:'DOWN',asset:'GOLD'});
 assert.deepEqual([i.kind,i.direction,i.asset,i.text],['news','DOWN','GOLD','Gold slips below $3,650']);
 assert.equal(A.describeAlert({id:'news:old',title:'Older alert'}).direction,null);
});
test('event reminders: volatile, with the lead time',()=>{
 const i=A.describeAlert({id:'event:9f3a:30',title:'FOMC Interest Rate Decision in approximately 28 minutes'});
 assert.equal(i.direction,'MIXED');assert.equal(i.window,'in about 30 min');assert.equal(i.text,'FOMC Interest Rate Decision: expect sharp, unpredictable moves.');
});
test('strategy alerts: direction from the title, nothing for TP/SL outcomes, window from the timeframe',()=>{
 assert.equal(A.describeAlert({id:'strat:rs-04:BTC:M15:170:confirmed',title:'Donchian (BTC M15): confirmed bearish setup.'}).direction,'DOWN');
 assert.equal(A.describeAlert({id:'strat:rs-04:BTC:M15:170:confirmed',title:'x bullish'}).window,'next 30–60 min');
 assert.equal(A.describeAlert({id:'strat:rs-04:BTC:M15:170:tp',title:'take-profit reached'}).direction,null);
});
test('unknown alerts do not crash; new-alert titles read naturally',()=>{
 assert.equal(A.describeAlert({id:'weird',title:'t'}).kind,'other');
 assert.equal(A.outlookTitle('GOLD','DOWN','1h'),'Gold leans down on the 1-hour chart (next 2–4 hours)');
 assert.equal(A.newsOutlookTitle('BTC','UP'),'Bitcoin leans up based on the latest news (next few hours)');
 assert.match(A.eventTitle('CPI',15),/due in about 15 min/);
});
test('trade alerts are their own kind, shown as happening now',()=>{
 const i=A.describeAlert({id:'trade:XAUUSD:abc:near-stop',title:'Gold trade is close to its stop.'});
 assert.deepEqual([i.kind,i.asset,i.window,i.direction],['trade','GOLD','now',null]);
});
