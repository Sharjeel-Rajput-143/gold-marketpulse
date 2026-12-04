import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {glance,explainTech,nextImportant,EVENT_WHY}=await load('summary');
const {EVENT_TYPES}=await load('calendar');
const t=(tf,direction,extra={})=>({asset:'BTC',tf,direction,score:0,strength:0,price:1,rsi:50,emaFast:1,emaSlow:1,macdHist:0,closes:[],provider:'x',at:'',notes:[],...extra});
const all=(d)=>['5m','15m','30m','1h','4h','1d'].map(tf=>t(tf,d));
test('same direction everywhere',()=>{const g=glance('BTC',all('BEARISH'));assert.equal(g.bias,'BEARISH');assert.match(g.sentence,/short-term and longer-term/);assert.deepEqual(g.counts,{bull:0,bear:6,neutral:0,total:6});});
test('short and long disagree → mixed, neutral bias',()=>{
 const g=glance('GOLD',[t('5m','BULLISH'),t('15m','BULLISH'),t('30m','BULLISH'),t('1h','BEARISH'),t('4h','BEARISH'),t('1d','BEARISH')]);
 assert.equal(g.bias,'NEUTRAL');assert.match(g.sentence,/Mixed: bullish short-term, bearish longer-term/);
});
test('one side neutral keeps the other side as the bias',()=>{const g=glance('BTC',[t('5m','NEUTRAL'),t('15m','NEUTRAL'),t('30m','NEUTRAL'),t('1h','BEARISH'),t('4h','BEARISH'),t('1d','NEUTRAL')]);assert.equal(g.bias,'BEARISH');assert.match(g.sentence,/neutral/);});
test('no data → waiting, no bias',()=>{const g=glance('BTC',[]);assert.equal(g.bias,null);assert.match(g.sentence,/Waiting/);});
test('news sentence respects the evidence threshold',()=>{
 assert.match(glance('BTC',all('NEUTRAL'),{direction:'BEARISH',itemsUsed:1}).news,/not enough evidence/);
 assert.match(glance('BTC',all('NEUTRAL'),{direction:'BEARISH',itemsUsed:5}).news,/lean bearish/);
 assert.match(glance('BTC',all('NEUTRAL'),{direction:'NEUTRAL',itemsUsed:5}).news,/mixed/);
});
test('explainTech uses plain words and mentions overbought/oversold',()=>{
 assert.match(explainTech(t('1h','BEARISH',{emaFast:1,emaSlow:2,rsi:25,macdHist:-1})),/Bearish.*downtrend.*bounce is possible.*negative/);
 assert.match(explainTech(t('1h','BULLISH',{emaFast:2,emaSlow:1,rsi:75,macdHist:1})),/uptrend.*pullback is possible.*positive/);
 assert.match(explainTech(t('1h','NEUTRAL')),/^No clear signal/);
 assert.match(explainTech(t('1h','NEUTRAL',{rsi:null})),/unavailable/);
});
test('nextImportant picks the earliest upcoming HIGH event',()=>{
 const now=Date.parse('2026-12-01T00:00:00Z');const e=(id,time,impact='HIGH',status='upcoming',timePrecision='datetime')=>({id,time,impact,status,timePrecision});
 assert.equal(nextImportant([e('late','2026-12-20T00:00:00Z'),e('med','2026-12-02T00:00:00Z','MEDIUM'),e('soon','2026-12-05T00:00:00Z'),e('past','2026-11-01T00:00:00Z'),e('done','2026-12-03T00:00:00Z','HIGH','released')],now).id,'soon');
 assert.equal(nextImportant([],now),undefined);
});
test('every event type the calendar can produce has an explanation',()=>{for(const x of EVENT_TYPES)assert.ok(EVENT_WHY[x.type],x.type);});
