import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load,fixture} from './helpers.mjs';
const cal=await load('calendar');
const now=Date.parse('2026-12-01T00:00:00Z');

test('classifyEvent covers every required event type',()=>{
 const t=s=>cal.classifyEvent(s)?.type;
 assert.equal(t('FOMC Interest Rate Decision'),'FOMC');assert.equal(t('FOMC Minutes (July meeting)'),'FOMC_MINUTES');
 assert.equal(t('Consumer Price Index'),'CPI');assert.equal(t('Producer Price Index'),'PPI');assert.equal(t('Employment Situation'),'NFP');
 assert.equal(t('Unemployment Insurance Weekly Claims Report'),'JOBLESS_CLAIMS');assert.equal(t('Personal Income and Outlays, November 2026'),'PCE');
 assert.equal(t('GDP (Third Estimate), Industries, Corporate Profits, 3rd Quarter 2026'),'GDP');assert.equal(t('Advance Monthly Sales for Retail and Food Services'),'RETAIL_SALES');
 assert.equal(t('ISM Manufacturing PMI'),'ISM');assert.equal(t('Job Openings and Labor Turnover Survey'),'JOLTS');assert.equal(t('ADP National Employment Report'),'ADP');
 assert.equal(cal.classifyEvent('GDP by County and Personal Income by County, 2025'),null);
 assert.equal(cal.classifyEvent('Lunch menu'),null);
});
test('zonedToUtc handles standard time and daylight saving time',()=>{
 assert.equal(new Date(cal.zonedToUtc(2026,12,9,14,0)).toISOString(),'2026-12-09T19:00:00.000Z');
 assert.equal(new Date(cal.zonedToUtc(2026,7,29,14,0)).toISOString(),'2026-07-29T18:00:00.000Z');
});
test('official FOMC page fixture: decisions are parsed at 14:00 ET in UTC',()=>{
 const ev=cal.parseFomcCalendar(fixture('fomc-excerpt.html'),now);
 const dec=ev.filter(e=>e.type==='FOMC');
 assert.ok(dec.length>=14,`expected 2026+2027 meetings, got ${dec.length}`);
 assert.ok(dec.some(e=>e.time==='2026-12-09T19:00:00.000Z'),'Dec 8-9 2026 decision');
 assert.ok(dec.some(e=>e.time==='2026-07-29T18:00:00.000Z'),'Jul 28-29 2026 decision (EDT)');
 assert.ok(dec.every(e=>e.verification==='official-page'&&e.timePrecision==='datetime'&&e.previous===null&&e.forecast===null&&e.actual===null));
 assert.ok(!dec.some(e=>/notation/i.test(e.title)));
 assert.ok(ev.some(e=>e.type==='FOMC_MINUTES'&&e.time==='2026-02-18T19:00:00.000Z'),'minutes release date from page');
});
test('FOMC meeting crossing a month boundary (Apr/May 30–1)',()=>{
 const html='<h4><a id="1">2027 FOMC Meetings</a></h4><div class="row fomc-meeting"><div class="fomc-meeting__month col"><strong>Apr/May</strong></div><div class="fomc-meeting__date col">30-1</div></div>';
 assert.equal(cal.parseFomcCalendar(html,now)[0].time,'2027-05-01T18:00:00.000Z');
});
test('official BEA schedule fixture: only GDP and PCE are kept',()=>{
 const ev=cal.parseBeaSchedule(fixture('bea-schedule-excerpt.html'),now);
 assert.deepEqual(ev.map(e=>e.type).sort(),['GDP','PCE']);
 assert.ok(ev.every(e=>e.time==='2026-12-23T13:30:00.000Z'));
});
test('FRED release dates are date-only: no invented clock time',()=>{
 const ev=cal.parseFredReleaseDates({release_dates:[{release_id:10,release_name:'Consumer Price Index',date:'2026-12-10'},{release_id:1,release_name:'Random Series',date:'2026-12-11'}]},now);
 assert.equal(ev.length,1);assert.equal(ev[0].type,'CPI');assert.equal(ev[0].timePrecision,'date');assert.equal(ev[0].actual,null);
 assert.throws(()=>cal.parseFredReleaseDates({error:1},now));
});
test('merge dedupes across providers, prefers datetime + higher verification, fills nulls',()=>{
 const fred=cal.parseFredReleaseDates({release_dates:[{release_id:54,release_name:'Personal Income and Outlays',date:'2026-12-23'}]},now);
 const bea=cal.parseBeaSchedule(fixture('bea-schedule-excerpt.html'),now);
 const manual=[cal.validateManualEvent({title:'Personal Income and Outlays, November 2026',time:'2026-12-23T13:30:00Z',forecast:'0.3%',verification:'manual-verified'},now)];
 const out=cal.mergeEvents([{events:fred,stale:false},{events:bea,stale:false},{events:manual,stale:false}],now).filter(e=>e.type==='PCE');
 assert.equal(out.length,1);assert.equal(out[0].timePrecision,'datetime');assert.equal(out[0].verification,'manual-verified');assert.equal(out[0].forecast,'0.3%');assert.equal(out[0].previous,null);
 assert.deepEqual([...out[0].sourceIds].sort(),['bea-schedule','fred-releases','manual']);
});
test('events from a failed provider are kept and flagged stale; healthy ones are not',()=>{
 const bea=cal.parseBeaSchedule(fixture('bea-schedule-excerpt.html'),now);
 assert.ok(cal.mergeEvents([{events:bea,stale:true}],now).every(e=>e.stale===true));
 assert.ok(cal.mergeEvents([{events:bea,stale:false}],now).every(e=>e.stale===false));
});
test('status becomes released after the time; postponed/cancelled are preserved',()=>{
 const e=cal.validateManualEvent({title:'CPI',time:'2026-12-10T13:30:00Z'},now);
 assert.equal(cal.finalize([e],Date.parse('2026-12-10T13:29:00Z'))[0].status,'upcoming');
 assert.equal(cal.finalize([e],Date.parse('2026-12-10T13:30:01Z'))[0].status,'released');
 assert.equal(cal.finalize([{...e,status:'postponed'}],Date.parse('2027-01-01'))[0].status,'postponed');
});
test('manual event validation',()=>{
 const e=cal.validateManualEvent({title:'<img src=x onerror=1>CPI',time:'2026-12-10T13:30:00Z',forecast:'',actual:undefined},now);
 assert.ok(!/[<>]/.test(e.title));assert.equal(e.forecast,null);assert.equal(e.actual,null);assert.equal(e.type,'CPI');assert.equal(e.impact,'HIGH');
 assert.throws(()=>cal.validateManualEvent({title:'x',time:'nope'}),/ISO/);
 assert.throws(()=>cal.validateManualEvent({title:'',time:'2026-12-10T13:30:00Z'}),/title/);
 assert.throws(()=>cal.validateManualEvent({title:'x',time:'2026-12-10T13:30:00Z',url:'http://insecure.example'}),/https/);
 assert.throws(()=>cal.validateManualEvent({title:'x',time:'2026-12-10T13:30:00Z',url:'javascript:alert(1)'}),/https/);
});
