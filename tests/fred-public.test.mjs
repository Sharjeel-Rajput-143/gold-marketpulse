import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {parseFredCsv,priorContext}=await load('fred-public');
const now=Date.parse('2026-12-04T20:00:00Z');
test('CSV accepts dates and numbers, drops missing and future data',()=>{
 assert.deepEqual(parseFredCsv('observation_date,DFII10\n2026-12-02,1.8\n2026-12-03,.\n2026-12-05,2.0','DFII10',now),[{date:'2026-12-02',value:1.8}]);
 assert.throws(()=>parseFredCsv('DATE,WRONG\n2026-12-02,2','DFII10',now));
});
test('CPI prior month uses exact reference months, never future month',()=>{
 const e={country:'US',currency:'USD',time:'2026-12-10T13:30:00Z',title:'Consumer Price Index for November 2026'};
 const series={CPIAUCSL:[{date:'2026-09-01',value:100},{date:'2026-10-01',value:100.3},{date:'2026-11-01',value:102}]};
 assert.equal(priorContext(e,series,now).value,'+0.3%');
 assert.equal(priorContext(e,{CPIAUCSL:series.CPIAUCSL.slice(1)},now),null);
});
test('Fed target range requires same date and fresh pair',()=>{
 const e={country:'US',currency:'USD',time:'2026-12-09T19:00:00Z',title:'FOMC Interest Rate Decision'};
 const series={DFEDTARL:[{date:'2026-12-03',value:4}],DFEDTARU:[{date:'2026-12-03',value:4.25}]};
 assert.equal(priorContext(e,series,now).value,'4.00–4.25%');
 assert.equal(priorContext(e,{...series,DFEDTARU:[{date:'2026-12-02',value:4.25}]},now),null);
});
