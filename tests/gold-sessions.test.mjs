import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {sessionClock,windows,rangeFor,priorReference,priceAction,parseInternational,sessionNews,sessionBias,M15}=await load('gold-sessions');
const ms=Date.parse;
test('Tokyo remains fixed; New York automatically changes for DST',()=>{
 const winter=ms('2026-03-06T14:00:00Z'),summer=ms('2026-03-09T14:00:00Z');
 assert.equal(sessionClock('new-york',winter).current.start,ms('2026-03-06T13:00:00Z'));
 assert.equal(sessionClock('new-york',summer).current.start,ms('2026-03-09T12:00:00Z'));
 assert.equal(sessionClock('asian',ms('2026-03-09T01:00:00Z')).current.start,ms('2026-03-09T00:00:00Z'));
});
test('weekday windows skip weekends and find overnight end in PKT',()=>{
 const c=sessionClock('new-york',ms('2026-12-05T12:00:00Z'));
 assert.equal(c.active,false);assert.equal(c.next.start,ms('2026-12-07T13:00:00Z'));
 assert.equal(c.previous.end,ms('2026-12-04T22:00:00Z'));
});
const start=ms('2026-12-04T00:00:00Z');
const bars=Array.from({length:36},(_,i)=>({timestamp:start+i*M15,open:100,high:105,low:95,close:102,closed:true,volume:1}));
test('range requires all expected closed bars and ignores future bars',()=>{
 const r=rangeFor(bars,start,start+36*M15,start+2*M15);
 assert.equal(r.bars,2);assert.equal(r.size,10);
 assert.equal(rangeFor(bars.slice(1),start,start+2*M15,start+2*M15),null);
 assert.equal(rangeFor([{...bars[0],closed:false},bars[1]],start,start+2*M15,start+2*M15),null);
});
test('earlier Asian reference excludes the later New York session',()=>{
 const r=priorReference('asian',ms('2026-12-04T13:00:00Z'),bars,ms('2026-12-04T14:00:00Z'));
 assert.equal(r.bars,36);assert.equal(r.end,ms('2026-12-04T09:00:00Z'));
});
test('range observations distinguish close outside from wick rejection',()=>{
 const r=rangeFor(bars,start,start+2*M15,start+2*M15);
 assert.equal(priceAction({...bars[0],high:108,close:107},r),'CLOSE_ABOVE');
 assert.equal(priceAction({...bars[0],high:108},r),'UPPER_REJECTION');
 assert.equal(priceAction({...bars[0],low:90},r),'LOWER_REJECTION');
});
test('international release UTC, estimates and missing values are preserved',()=>{
 const e=parseInternational([{CalendarId:'42',Country:'Japan',Event:'BOJ decision',Date:'2026-12-04T03:00:00',DateSpan:1,Importance:3,Actual:'',Forecast:'0.5%'}])[0];
 assert.equal(e.time,'2026-12-04T03:00:00.000Z');assert.equal(e.exact,false);assert.equal(e.actual,null);
 assert.equal(sessionNews('asian',[e],true,ms('2026-12-04T02:00:00Z')).risk,'UNKNOWN');
});
test('news and freshness gates override aligned breakout',()=>{
 const o={active:true,fresh:true,spotFresh:true,trend:'BULLISH',action:'CLOSE_ABOVE',newsRisk:'NO_NEARBY_EVENT_IN_FEED'};
 assert.equal(sessionBias(o).status,'ALIGNED_BREAKOUT');
 assert.equal(sessionBias({...o,newsRisk:'HIGH'}).status,'NEWS_WINDOW');
 assert.equal(sessionBias({...o,newsRisk:'UNKNOWN'}).status,'NEWS_COVERAGE_UNCERTAIN');
 assert.equal(sessionBias({...o,spotFresh:false}).status,'INSUFFICIENT_DATA');
 assert.equal(sessionBias({...o,active:false}).status,'OUTSIDE_SESSION');
});
