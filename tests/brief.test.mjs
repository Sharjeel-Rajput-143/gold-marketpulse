import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {newsBrief,eventBrief,rangeSignal}=await load('brief');
const now=Date.parse('2026-12-09T15:00:00Z');
const news=(o={})=>({id:'a',title:'x',summary:'',url:'https://x.test/a',publishedAt:new Date(now).toISOString(),collectedAt:'',source:'R',sourceId:'r',asset:'GOLD',category:'Market',impact:'MEDIUM',sentiment:{GOLD:{score:-2,direction:'BEARISH'},BTC:{score:0,direction:'NEUTRAL'}},matched:[],explanation:'',clusterId:'c',alsoReportedBy:[],...o});
// 24 hourly candles ranging 3700..3800
const candles=Array.from({length:24},(_,i)=>({t:i,o:3750,c:3750,h:i===3?3800:3760,l:i===9?3700:3740}));
const tech=(price,o={})=>({asset:'GOLD',tf:'1h',direction:'NEUTRAL',score:0,strength:0,price,rsi:50,emaFast:1,emaSlow:1,macdHist:0,closes:candles.map(c=>c.c),candles,provider:'t',at:'',notes:[],...o});
const row=(b,l)=>b.rows.find(r=>r.label===l)?.text;
test('price near the high is BULLISH, near the low BEARISH, middle NEUTRAL',()=>{
 assert.equal(rangeSignal('GOLD',[tech(3790)]).direction,'BULLISH');
 assert.equal(rangeSignal('GOLD',[tech(3710)]).direction,'BEARISH');
 assert.equal(rangeSignal('GOLD',[tech(3750)]).direction,'NEUTRAL');
});
test('breakout above the high / below the low',()=>{
 assert.match(rangeSignal('GOLD',[tech(3805)]).note,/breakout/);
 assert.match(rangeSignal('GOLD',[tech(3695)]).note,/breakdown/);
});
test('signal ignores the headline sentiment',()=>{
 const b=newsBrief(news(),[tech(3790)]);
 assert.match(b.title,/Gold BULLISH/); // headline says BEARISH, price says BULLISH
 assert.match(row(b,'Gold signal'),/BULLISH · 3,790/);
 assert.match(row(b,'Gold high / low'),/High 3,800 · Low 3,700/);
});
test('live price is used when it agrees with the chart, ignored when it is a different market',()=>{
 assert.equal(rangeSignal('GOLD',[tech(3750)],{GOLD:3705}).direction,'BEARISH');
 assert.equal(rangeSignal('GOLD',[tech(3750)],{GOLD:4900}).price,3750);
});
test('no chart data: no invented signal',()=>{
 const b=newsBrief(news(),[]);
 assert.match(b.title,/waiting/);
 assert.equal(b.bias,'NEUTRAL');
});
test('event card gives gold and bitcoin signals and forecast',()=>{
 const e={id:'e',type:'FOMC',title:'FOMC',country:'US',currency:'USD',time:new Date(now+2700000).toISOString(),timezone:'UTC',timePrecision:'datetime',impact:'HIGH',previous:'3.75%',forecast:'4.00%',actual:null,affects:[],url:'',updatedAt:'',verification:'official-api',status:'upcoming',sourceIds:[]};
 const b=eventBrief(e,[tech(3790)],{},now);
 assert.match(row(b,'Event'),/in 45 min.*Previous 3.75%, forecast 4.00%.*small/);
 assert.match(row(b,'Gold signal'),/BULLISH/);
 assert.equal(row(b,'Bitcoin signal'),undefined);
});
