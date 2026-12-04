import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load,rulesJson} from './helpers.mjs';
const {classify,compileRules,analyze,topNews,topScore}=await load('analysis');
const rules=compileRules(rulesJson());
const c=(title,sourceAsset='BOTH',extra={})=>classify({title,sourceAsset,...extra},rules);
const now=Date.parse('2026-01-01T12:00:00Z');
const item=(id,title,asset,mins,impact='MEDIUM',clusterId=id,extra={})=>({id,title,source:'X',sourceId:'x',asset:'BOTH',category:'Other',impact,sentiment:{BTC:{score:asset.BTC??0},GOLD:{score:asset.GOLD??0}},matched:[],explanation:'',clusterId,alsoReportedBy:[],publishedAt:new Date(now-mins*60000).toISOString(),...extra});

test('all shipped rules compile',()=>assert.equal(rules.length,rulesJson().length));
test('rate cut is bullish for both assets',()=>{const r=c('Fed signals rate cuts as inflation cools');assert.equal(r.sentiment.BTC.direction,'BULLISH');assert.equal(r.sentiment.GOLD.direction,'BULLISH');});
test('war supports gold but is neutral for BTC',()=>{const r=c('Missile strikes escalate war in region');assert.equal(r.sentiment.GOLD.direction,'BULLISH');assert.equal(r.sentiment.BTC.direction,'NEUTRAL');});
test('hot inflation is bearish for both',()=>{const r=c('Inflation rises above expectations in October');assert.equal(r.sentiment.BTC.direction,'BEARISH');assert.equal(r.sentiment.GOLD.direction,'BEARISH');});
test('strong dollar hurts gold and BTC',()=>{const r=c('Dollar strengthens to 20-month high');assert.equal(r.sentiment.GOLD.direction,'BEARISH');assert.equal(r.sentiment.BTC.direction,'BEARISH');});
test('exchange hack is BTC-only bearish',()=>{const r=c('Crypto exchange hacked, $100M stolen','BTC');assert.equal(r.sentiment.BTC.direction,'BEARISH');assert.equal(r.sentiment.GOLD.direction,'NEUTRAL');assert.equal(r.asset,'BTC');});
test('negated headline is ignored',()=>assert.deepEqual(c('Fed says no rate cuts planned').matched,[]));
test('hedged headline counts at half weight and stays neutral',()=>{const r=c('Fed could cut rates next year');assert.ok(r.matched.length>0);assert.equal(r.sentiment.BTC.direction,'NEUTRAL');assert.match(r.explanation,/hedged/);});
test('"requires" context prevents ETF rule firing on unrelated ETFs',()=>assert.deepEqual(c('Gold ETF inflows surge').sentiment.BTC,{score:0,direction:'NEUTRAL'}));
test('unmatched headline is low impact background news',()=>{const r=c('Bank holds annual conference','BOTH');assert.equal(r.impact,'LOW');assert.match(r.explanation,/No market-moving phrase/);});
test('official high-conviction macro news is HIGH impact',()=>assert.equal(c('Fed cuts rates as dollar weakens and yields fall','BOTH',{official:true}).impact,'HIGH'));
test('unsafe or invalid rules are rejected',()=>assert.equal(compileRules([{id:'x',label:'x',pattern:'(a+)+$',category:'Other',effects:{BTC:1,GOLD:1},weight:1},{id:'y',label:'y',pattern:'[',category:'Other',effects:{BTC:1,GOLD:1},weight:1},{id:'z',label:'z',pattern:'ok',category:'Other',effects:{BTC:9,GOLD:1},weight:1}]).length,0));
test('analyze: one story repeated by many outlets counts once',()=>{
 const n=[item('a','Gold rallies',{GOLD:1.5},10,'MEDIUM','c1'),item('b','Gold rallies again',{GOLD:1.5},12,'MEDIUM','c1'),item('c','Gold rallies more',{GOLD:1.5},14,'MEDIUM','c1')];
 const s=analyze('GOLD',n,now);assert.equal(s.itemsUsed,1);assert.equal(s.direction,'NEUTRAL');assert.equal(s.strength,0);
});
test('analyze: needs ≥2 independent items, then reports direction',()=>{
 const n=[item('a','x',{GOLD:1.5},10,'HIGH','c1'),item('b','y',{GOLD:1.5},20,'MEDIUM','c2')];
 assert.equal(analyze('GOLD',n,now).direction,'BULLISH');
});
test('analyze: old and future items are excluded',()=>assert.equal(analyze('GOLD',[item('a','x',{GOLD:3},60*30),item('b','y',{GOLD:3},-5)],now).itemsUsed,0));
test('top news ranks impact above freshness and drops old items',()=>{
 const list=[item('a','Cafe opens',{},1,'LOW'),item('b','Fed cuts',{BTC:1},120,'HIGH'),item('c','Old',{},60*30,'HIGH')];
 assert.deepEqual(topNews(list,5,now).map(x=>x.id),['b','a']);assert.equal(topScore(list[2],now),0);
});
test('signal strength grows smoothly and does not saturate on many items',()=>{
 const many=(n)=>Array.from({length:n},(_,i)=>item('i'+i,'x',{GOLD:1},10+i,'MEDIUM','c'+i));
 const a=analyze('GOLD',many(3),now).strength,b=analyze('GOLD',many(12),now).strength;
 assert.ok(a>0&&b>a&&b<100);
});
