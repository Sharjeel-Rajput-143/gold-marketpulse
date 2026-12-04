import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const D=await load('strategies/data');
const now=Date.parse('2026-12-01T10:00:30Z');

test('Binance rows: forming candle is marked open, volume kept as actual',()=>{
 const rows=[[Date.parse('2026-12-01T09:58:00Z'),'1','2','0.5','1.5','10',Date.parse('2026-12-01T09:58:59Z'),'0'],[Date.parse('2026-12-01T09:59:00Z'),'1.5','2','1','1.8','12',Date.parse('2026-12-01T09:59:59Z'),'0'],[Date.parse('2026-12-01T10:00:00Z'),'1.8','2','1.7','1.9','3',Date.parse('2026-12-01T10:00:59Z'),'0']];
 const b=D.parseBinance(rows,now);assert.deepEqual(b.map(x=>x.closed),[true,true,false]);assert.equal(b[1].volume,12);assert.equal(D.completed(b).length,2);
 assert.throws(()=>D.parseBinance([[1,'x','2','3','4','5',6]],now));
});
test('Kraken rows: closed computed from open time + interval; volume from column 6',()=>{
 const t=Date.parse('2026-12-01T09:00:00Z')/1000;
 const b=D.parseKraken({error:[],result:{XXBTZUSD:[[t,'1','2','0.5','1.5','1','7',3],[t+3600,'1.5','2','1','1.8','1','8',3]],last:1}},'H1',now);
 assert.deepEqual(b.map(x=>x.closed),[true,false]);assert.equal(b[0].volume,7);
 assert.throws(()=>D.parseKraken({error:['EGeneral:Invalid arguments']},'H1',now),/Invalid arguments/);
});
test('freshness flags old data and missing data',()=>{
 const mk=(openIso)=>[{timestamp:Date.parse(openIso),open:1,high:1,low:1,close:1,volume:1,closed:true}];
 assert.equal(D.freshness(mk('2026-12-01T09:59:00Z'),'M1',now).stale,false);
 assert.equal(D.freshness(mk('2026-12-01T08:00:00Z'),'M1',now).stale,true);
 assert.equal(D.freshness([],'M1',now).stale,true);
});
test('instrument labels never pretend PAXG is XAU spot or BTCUSDT is BTCUSD',()=>{
 assert.match(D.INSTRUMENT.GOLD.note,/NOT XAU\/USD/);assert.match(D.INSTRUMENT.BTC.note,/USDT/);assert.equal(D.INSTRUMENT.GOLD.symbol,'XAUUSD');
});

const {aggregate}=await load('strategies/aggregate');
test('M2 uses two completed epoch-aligned M1 bars, preserving OHLCV',()=>{
 const t=Date.parse('2026-12-01T10:00:00Z');
 const a={timestamp:t,open:10,high:13,low:9,close:12,volume:7,closed:true};
 const b={timestamp:t+60000,open:12,high:15,low:11,close:14,volume:5,closed:true};
 assert.deepEqual(aggregate([a,b],'M1','M2'),[{timestamp:t,open:10,high:15,low:9,close:14,volume:12,closed:true}]);
 assert.deepEqual(aggregate([a,{...b,closed:false}],'M1','M2'),[]);
 assert.deepEqual(aggregate([a,{...b,timestamp:t+120000}],'M1','M2'),[]);
 assert.deepEqual(aggregate([a,b,b],'M1','M2'),[]);
});
