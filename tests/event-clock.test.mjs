import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {releaseClock,releaseValue,dayBoundary,eventDayEnd,remaining}=await load('event-clock');
const jp={time:'2026-12-07T00:00:00.000Z',exact:false,timezone:'Asia/Tokyo',actual:null};
test('date-only Tokyo countdown targets start of calendar day, not a made-up release instant',()=>{
 assert.equal(dayBoundary(jp).at,Date.parse('2026-12-06T15:00:00Z'));
 assert.equal(eventDayEnd(jp),Date.parse('2026-12-07T15:00:00Z'));
 const c=releaseClock(jp,Date.parse('2026-12-06T14:59:59Z'));assert.equal(c.countdown,'00h 00m 01s');assert.match(c.label,/scheduled day.*time TBA/);
 assert.equal(releaseClock(jp,Date.parse('2026-12-06T15:00:00Z')).status,'Scheduled today');
 assert.equal(releaseClock(jp,Date.parse('2026-12-07T15:00:00Z')).status,'Awaiting update');
});
test('exact release countdown does not assert publication at zero',()=>{
 const e={time:'2026-12-07T13:30:00Z',exact:true,actual:null};
 const before=Date.parse('2026-12-07T13:29:58Z'),after=Date.parse('2026-12-07T13:30:00Z');
 assert.equal(releaseClock(e,before).countdown,'00h 00m 02s');
 assert.equal(releaseValue('Actual',null,e,before),'Coming soon');
 assert.equal(releaseValue('Forecast',null,e,before),'Not published');
 assert.equal(releaseValue('Actual',null,e,after),'Awaiting update');
 assert.equal(releaseClock({...e,actual:'0'},after).status,'Reported');
 assert.equal(releaseValue('Actual',0,e,after),'0');
 assert.equal(releaseClock(e,before,true).countdown,null);
 assert.equal(releaseClock({...e,status:'postponed'},before).status,'Postponed');
});
test('days and DST are preserved',()=>{assert.equal(remaining(90061000),'1d 01h 01m 01s');assert.equal(dayBoundary({time:'2026-07-01T00:00:00Z',exact:false,timezone:'America/New_York'}).at,Date.parse('2026-07-01T04:00:00Z'));});
