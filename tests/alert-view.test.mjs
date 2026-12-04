import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {alertGroups,filterGroups,validAlert}=await load('alert-view');
const t=Date.parse('2026-12-04T20:00:00Z'),row=(id,mins,title='Signal',extra={})=>({id,title,at:new Date(t-mins*60000).toISOString(),...extra});
test('identical outlook repeats retain all original records',()=>{const groups=alertGroups([row('signal:BTC:BEARISH:b',0),row('signal:BTC:BEARISH:a',10),row('signal:BTC:BEARISH:c',20)]);assert.equal(groups.length,2);assert.equal(groups[0].records.length,2);assert.equal(groups.flatMap(g=>g.records).length,3);});
test('direction flips and timeframe changes are not merged',()=>{const groups=alertGroups([row('signal:BTC:BEARISH:a',0),row('signal:BTC:BULLISH:b',1),row('signal:BTC:BEARISH:c',2),row('tech:BTC:1h:BEARISH:x',3)]);assert.equal(groups.length,4);});
test('news groups exact normalized headlines only, keeps distinct bias and events',()=>{const groups=alertGroups([row('news:1',0,'Gold rises',{asset:'GOLD',dir:'UP'}),row('news:2',2,'Gold  rises',{asset:'GOLD',dir:'UP'}),row('news:3',3,'Gold rises',{asset:'GOLD',dir:'DOWN'}),row('event:1:5',2),row('event:2:5',3)]);assert.equal(groups.length,4);assert.equal(filterGroups(groups,'news','GOLD','gold rises').length,2);assert.equal(filterGroups(groups,'news','BTC','').length,0);assert.equal(validAlert({id:'a',title:'b',at:'invalid'}),false);});
