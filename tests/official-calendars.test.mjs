import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {parseBlsIcs,parseBlsMonth,parseBojSchedule}=await load('official-calendars');
const {mergeEvents}=await load('calendar');
const now=Date.parse('2026-12-04T12:00:00Z');
test('BLS iCalendar UTC and Eastern DST, skips regional, floating and cancelled events',()=>{
 const event=(summary,start,extra='')=>['BEGIN:VEVENT',start,'SUMMARY:'+summary,extra,'END:VEVENT'].join('\r\n');
 const s=['BEGIN:VCALENDAR',event('Consumer Price Index for November 2026','DTSTART;TZID=America/New_York:20261210T083000'),event('Employment Situation','DTSTART:20260702T123000Z'),event('Producer Price Index','DTSTART:20261215T083000'),event('State Employment and Unemployment','DTSTART:20261218T150000Z'),event('Employment Situation','DTSTART:20261204T133000Z','STATUS:CANCELLED'),'END:VCALENDAR'].join('\r\n');
 const e=parseBlsIcs(s,now);assert.equal(e.length,2);assert.equal(e[0].time,'2026-12-10T13:30:00.000Z');assert.equal(e[1].time,'2026-07-02T12:30:00.000Z');assert.equal(e[0].forecast,null);assert.equal(e[0].actual,null);
});
test('BLS HTML fallback preserves explicit Eastern schedule',()=>{
 const e=parseBlsMonth('<table><tr><td>Thursday, December 10, 2026</td><td>08:30 AM</td><td><a>Consumer Price Index for November 2026</a></td></tr><tr><td>Friday, December 25, 2026</td><td></td><td>Christmas Day</td></tr></table>',now);
 assert.equal(e.length,1);assert.equal(e[0].time,'2026-12-10T13:30:00.000Z');
});
test('BOJ schedule preserves date-only decision and exact Tokyo releases',()=>{
 const html='<p>last update: December 4, 2026</p><table><tr><td rowspan="2">Dec. 14</td><td>8:50</td><td>Tankan (Dec.): Summary</td></tr><tr><td>around 14:00</td><td>Consumption Activity Index</td></tr><tr><td>18</td><td>undecided</td><td>Statement on Monetary Policy</td></tr></table>';
 const e=parseBojSchedule(html,now);assert.equal(e.length,3);assert.equal(e[0].time,'2026-12-13T23:50:00.000Z');assert.equal(e[1].timePrecision,'date');assert.equal(e[2].time,'2026-12-18T00:00:00.000Z');assert.equal(e[2].country,'JP');
});
test('BOJ December-to-January date rollover',()=>{
 const e=parseBojSchedule('<p>last update: December 25, 2026</p><table><tr><td>Jan. 6</td><td>8:50</td><td>Corporate Goods Price Index</td></tr></table>',now);
 assert.equal(e[0].time,'2027-01-05T23:50:00.000Z');
});
test('different countries never merge even on same type and timestamp',()=>{
 const e=parseBlsMonth('<tr><td>December 10, 2026</td><td>8:30 AM</td><td>Consumer Price Index</td></tr>',now)[0];
 assert.equal(mergeEvents([{events:[e,{...e,id:'other',country:'JP',currency:'JPY'}],stale:false}],now).length,2);
});
