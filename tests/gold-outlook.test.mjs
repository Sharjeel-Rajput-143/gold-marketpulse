import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {macroObservation,eventContext,eventScenario,recentRange,outlook}=await load('gold-outlook');
const now=Date.parse('2026-12-04T15:00:00Z');
const event=(over={})=>({id:'a',type:'CPI',title:'CPI',country:'US',currency:'USD',time:new Date(now+600000).toISOString(),timePrecision:'datetime',impact:'HIGH',affects:['GOLD'],status:'upcoming',verification:'official-api',...over});
test('daily macro drops missing and future values, uses correct yield units',()=>{
 const m=macroObservation('DFII10',{observations:[{date:'2026-12-05',value:'99'},{date:'2026-12-04',value:'.'},{date:'2026-12-03',value:'2.1'},{date:'2026-12-02',value:'2.05'}]},now);
 assert.equal(m.change,5);assert.equal(m.direction,'BEARISH');assert.equal(m.unit,'bp');
});
test('stale macro observations never give directional context',()=>{
 const m=macroObservation('DTWEXBGS',{observations:[{date:'2026-11-15',value:'110'},{date:'2026-11-14',value:'100'}]},now);
 assert.equal(m.stale,true);assert.equal(m.direction,'NEUTRAL');
});
test('news risk spans before and after release and ignores cancellations',()=>{
 assert.equal(eventContext([event()],true,now).risk,'HIGH');
 assert.equal(eventContext([event({time:new Date(now-600000).toISOString(),status:'released'})],true,now).risk,'HIGH');
 assert.equal(eventContext([event({status:'cancelled'})],true,now).risk,'LOW');
 assert.equal(eventContext([],false,now).risk,'UNKNOWN');
 assert.equal(eventContext([event({time:'2026-12-04T00:00:00Z',timePrecision:'date',status:'released'})],true,now).risk,'UNKNOWN');
});
test('claims and unemployment scenarios reverse the usual stronger-data interpretation',()=>{
 assert.equal(eventScenario(event({type:'JOBLESS_CLAIMS'})).above,eventScenario(event()).below);
 assert.equal(eventScenario(event({type:'FOMC'})),null);
});
test('range excludes the last candle and rejects gaps or forming candles',()=>{
 const bars=Array.from({length:21},(_,i)=>({timestamp:now-(21-i)*900000,open:100,high:i===20?120:105,low:95,close:i===20?110:100,closed:true}));
 const r=recentRange(bars,'test',now);assert.equal(r.high,105);assert.equal(r.lastClose,110);
 assert.equal(recentRange(bars.filter((_,i)=>i!==4),'test',now),null);
});
test('direction never substitutes for news confirmation or fresh spot',()=>{
 const frames=['M15','H1','H4'].map(tf=>({tf,stale:false,analysis:{overall:'BULLISH',regime:'Strong uptrend',volatility:'Normal'}}));
 const input={frames,headline:null,macro:[],news:eventContext([event()],true,now),spotFresh:true,range:{high:105,low:95,lastClose:110}};
 assert.equal(outlook(input).status,'NEWS_WINDOW');
 assert.equal(outlook({...input,spotFresh:false}).status,'INSUFFICIENT_DATA');
 assert.equal(outlook({...input,news:eventContext([],true,now)}).status,'BREAKOUT_OBSERVED');
 assert.equal(outlook({...input,news:eventContext([],false,now)}).status,'NEWS_UNCERTAIN');
});
