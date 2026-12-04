import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load,rulesJson} from './helpers.mjs';
const {cleanText,safeHttpUrl,normalize,mergeNews,primaries,similarity,tokens}=await load('news');
const {compileRules}=await load('analysis');
const rules=compileRules(rulesJson());
const now=Date.parse('2026-01-01T12:00:00Z');
const src=(id,name,asset='BOTH')=>({id,name,type:'news-rss',url:'https://x.example/rss',asset,enabled:true,intervalSec:60,priority:3});
const mk=(title,s,url,mins=5)=>normalize({title,url,publishedAt:new Date(now-mins*60000).toISOString()},s,rules,now);

test('cleanText strips tags, scripts and decodes entities',()=>{
 assert.equal(cleanText('<b>Fed</b> &amp; <script>alert(1)</script>markets&nbsp;rally &#8211; now'),'Fed & markets rally – now');
 assert.equal(cleanText('x'.repeat(500),50).length,50);
});
test('only http(s) URLs are accepted',()=>{assert.equal(safeHttpUrl('javascript:alert(1)'),'');assert.equal(safeHttpUrl('data:text/html,hi'),'');assert.match(safeHttpUrl('https://a.example/x'),/^https:/);});
test('normalize rejects items without title, link or valid date',()=>{
 assert.equal(normalize({title:'',url:'https://a.example',publishedAt:'2026-01-01'},src('a','A'),rules,now),null);
 assert.equal(normalize({title:'t',url:'javascript:1',publishedAt:'2026-01-01'},src('a','A'),rules,now),null);
 assert.equal(normalize({title:'t',url:'https://a.example',publishedAt:'garbage'},src('a','A'),rules,now),null);
});
test('future timestamps are clamped to collection time',()=>assert.equal(normalize({title:'t',url:'https://a.example',publishedAt:'2030-01-01'},src('a','A'),rules,now).publishedAt,new Date(now).toISOString()));
test('similarity: same story high, different story low',()=>{
 assert.ok(similarity(tokens('Bitcoin ETF sees record inflows as price climbs'),tokens('Record inflows hit Bitcoin ETF as price climbs'))>=0.6);
 assert.ok(similarity(tokens('Fed holds rates steady'),tokens('Bitcoin miners expand in Texas'))<0.2);
});
test('same story from different outlets forms one cluster with the best-priority source primary',()=>{
 const a=mk('Bitcoin ETF sees record inflows as price climbs',src('google','Google News','BTC'),'https://g.example/1',10);
 const b=mk('Record inflows hit Bitcoin ETF as price climbs',src('coindesk','CoinDesk','BTC'),'https://c.example/1',5);
 const merged=mergeNews([],[a,b],{google:4,coindesk:3});
 const p=primaries(merged);
 assert.equal(p.length,1);assert.equal(p[0].source,'CoinDesk');assert.deepEqual(p[0].alsoReportedBy,['Google News']);
 assert.equal(new Set(merged.map(m=>m.clusterId)).size,1);
});
test('unrelated stories stay separate; same URL is not duplicated',()=>{
 const a=mk('Fed holds rates steady',src('f','Fed'),'https://f.example/1'),b=mk('Gold climbs as dollar slips',src('g','Gold'),'https://g.example/1');
 const once=mergeNews([],[a,b],{});const twice=mergeNews(once,[a,b],{});
 assert.equal(primaries(twice).length,2);assert.equal(twice.length,2);
});
test('retention cap is applied, newest kept',()=>{
 const items=Array.from({length:30},(_,i)=>mk(`Unique story number ${i} about topic${i}`,src('s','S'),`https://s.example/${i}`,i+1));
 const m=mergeNews([],items,{},10);assert.equal(m.length,10);assert.ok(m[0].publishedAt>=m[9].publishedAt);
});
