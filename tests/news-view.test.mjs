import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {newsView,headlineParts,newsDirection}=await load('news-view');
const now=Date.parse('2026-12-04T20:00:00Z');
const n=(id,o={})=>({id,clusterId:id,title:'Treasury yields fall after payrolls report - Reuters',source:'Google News – Gold',category:'Jobs',asset:'BOTH',impact:'MEDIUM',publishedAt:'2026-12-04T19:00:00Z',sentiment:{GOLD:{direction:'BULLISH'},BTC:{direction:'NEUTRAL'}},...o});
const opts={asset:'GOLD',mode:'important',sort:'latest',query:'',now};
test('gold important feed excludes low impact and bitcoin only',()=>{
 assert.deepEqual(newsView([n('1'),n('2',{asset:'BTC'}),n('3',{impact:'LOW'})],opts).map(r=>r.news.id),['1']);
 assert.equal(newsView([n('3',{impact:'LOW'})],{...opts,mode:'all'}).length,1);
});
test('same headline syndicated by another publisher is grouped',()=>{
 const rows=newsView([n('1'),n('2',{title:'Treasury yields fall after payrolls report - WSJ'})],opts);
 assert.equal(rows.length,1);assert.equal(rows[0].related[0].id,'2');
 assert.equal(headlineParts(n('1')).publisher,'Reuters');
});
test('different headlines stay separate even on same topic',()=>{
 assert.equal(newsView([n('1'),n('2',{title:'Treasury yields rise after payrolls report - Reuters'})],opts).length,2);
});
test('impact sort, query and explicit no clear or mixed bias',()=>{
 const rows=newsView([n('1'),n('2',{title:'Fed policy surprise sparks volatility - Reuters',impact:'HIGH',publishedAt:'2026-12-04T18:00:00Z'})],{...opts,sort:'impact'});
 assert.equal(rows[0].news.id,'2');assert.equal(newsView(rows.map(x=>x.news),{...opts,query:'fed'}).length,1);
 assert.equal(newsDirection(n('1'),'BTC'),'No clear bias');
 assert.equal(newsDirection(n('1',{asset:'BTC'}),'GOLD'),null);
 assert.equal(newsDirection(n('1'),'GOLD',[n('2',{sentiment:{GOLD:{direction:'BEARISH'}}})]),'Mixed bias');
});
