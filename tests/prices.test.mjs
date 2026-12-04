import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const p=await load('prices'),m=await load('market');

test('Binance ticker parsing',()=>{
 const r=p.parseBinanceTickers([{symbol:'BTCUSDT',lastPrice:'58165.21000000',priceChangePercent:'-3.818'},{symbol:'BAD',lastPrice:'x'}]);
 assert.deepEqual(r,{BTCUSDT:{price:58165.21,changePct:-3.82}});
 assert.throws(()=>p.parseBinanceTickers({error:1}));
});
test('Kraken ticker parsing: last trade and change since open',()=>{
 const r=p.parseKrakenTicker({error:[],result:{XXBTZUSD:{c:['58000.0','0.1'],o:'60000.0'}}});
 assert.equal(r.price,58000);assert.equal(r.changePct,-3.33);
 assert.throws(()=>p.parseKrakenTicker({error:['EQuery:Unknown asset pair'],result:{}}),/Unknown asset pair/);
});
test('Gold API parsing keeps provider timestamp, rejects bad prices',()=>{
 const r=p.parseGoldApi({price:3657.95,updatedAt:'2026-11-30T19:52:01Z'});
 assert.equal(r.price,3657.95);assert.equal(r.providerAt,'2026-11-30T19:52:01.000Z');
 assert.throws(()=>p.parseGoldApi({price:0}));assert.throws(()=>p.parseGoldApi({price:'abc'}));
});
test('Kraken OHLC parsing (key varies by pair, newest 120 candles, seconds → ms)',()=>{
 const rows=Array.from({length:200},(_,i)=>[1700000000+i*300,'1','2','0.5','1.5','1','10',5]);
 const c=m.parseKrakenOhlc({error:[],result:{XXBTZUSD:rows,last:123}});
 assert.equal(c.length,120);assert.equal(c[119].t,(1700000000+199*300)*1000);assert.equal(c[0].c,1.5);
 assert.throws(()=>m.parseKrakenOhlc({error:['EGeneral:Invalid arguments'],result:{}}),/Invalid arguments/);
 assert.throws(()=>m.parseKrakenOhlc({error:[],result:{last:1}}),/No candles/);
});
test('Binance klines parsing',()=>assert.deepEqual(m.parseBinanceKlines([[1,'10','12','9','11']]),[{t:1,o:10,h:12,l:9,c:11}]));
