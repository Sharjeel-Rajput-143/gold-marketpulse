import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {chartBars,streamBar,nativeInterval}=await load('live-chart');
const t=Date.parse('2026-12-04T20:00:00Z'),a={t,o:10,h:12,l:9,c:11,closed:true},b={t:t+60000,o:11,h:14,l:10,c:13,closed:false};
test('M2 forms from the aligned first minute and updates from second',()=>{
 assert.equal(nativeInterval('2m'),'1m');
 assert.deepEqual(chartBars([a,b],'2m',t+90000),[{t,o:10,h:14,l:9,c:13,closed:false}]);
 assert.equal(chartBars([a,{...b,closed:true}],'2m',t+120000)[0].closed,true);
 assert.deepEqual(chartBars([b],'2m',t+90000),[]);
 assert.deepEqual(chartBars([a],'2m',t+180000),[]);
});
test('stream rejects wrong symbol, wrong interval and stale or malformed bars',()=>{
 const p={e:'kline',E:t+1000,s:'PAXGUSDT',k:{s:'PAXGUSDT',i:'1m',t,o:'10',h:'12',l:'9',c:'11',x:false}};
 assert.ok(streamBar(p,'PAXGUSDT','1m',t+1000));
 assert.equal(streamBar(p,'BTCUSDT','1m',t+1000),null);
 assert.equal(streamBar(p,'PAXGUSDT','5m',t+1000),null);
 assert.equal(streamBar(p,'PAXGUSDT','1m',t+32000),null);
 assert.equal(streamBar({...p,k:{...p.k,h:'1'}},'PAXGUSDT','1m',t+1000),null);
});
