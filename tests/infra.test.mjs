import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {load} from './helpers.mjs';
const url=await load('security/url'),guard=await load('security/guard'),health=await load('health'),storage=await load('storage/index'),sources=await load('sources'),prov=await load('providers');
const {compileRules}=await load('analysis');

test('private, loopback, link-local and metadata addresses are blocked',()=>{
 for(const ip of ['127.0.0.1','10.1.2.3','172.16.0.1','172.31.255.255','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','fc00::1','fe80::1','::ffff:127.0.0.1','224.0.0.1'])assert.equal(url.isPrivateIp(ip),true,ip);
 for(const ip of ['8.8.8.8','172.32.0.1','1.1.1.1','2606:4700:4700::1111'])assert.equal(url.isPrivateIp(ip),false,ip);
});
test('assertSafeUrl rejects unsafe URLs before any network access',async()=>{
 for(const u of ['http://example.com/rss','https://127.0.0.1/x','https://[::1]/x','https://localhost/x','https://metadata.google.internal/x','https://user:pw@example.com/x','https://example.com:8443/x','ftp://example.com','file:///etc/passwd','not a url','https://intranet/x'])
  await assert.rejects(url.assertSafeUrl(u),undefined,u);
});
test('admin token comparison and rate limiting',()=>{
 assert.equal(guard.tokenMatches('a'.repeat(32),'a'.repeat(32)),true);assert.equal(guard.tokenMatches('a'.repeat(32),'b'.repeat(32)),false);assert.equal(guard.tokenMatches('short','a'.repeat(32)),false);
 const k='t'+Math.random();let ok=0;for(let i=0;i<10;i++)if(guard.rateLimit(k,3,1000,0))ok++;assert.equal(ok,3);assert.equal(guard.rateLimit(k,3,1000,2000),true);
});
test('requireAdmin: no token configured → 401; wrong token → 401; correct → pass',()=>{
 const req=t=>new Request('http://x/api',{headers:{authorization:`Bearer ${t}`,'x-forwarded-for':'9.9.9.'+Math.floor(Math.random()*250)}});
 delete process.env.ADMIN_TOKEN;assert.equal(guard.requireAdmin(req('x'))?.status,401);
 process.env.ADMIN_TOKEN='z'.repeat(30);assert.equal(guard.requireAdmin(req('wrong'))?.status,401);assert.equal(guard.requireAdmin(req('z'.repeat(30))),null);
 process.env.ADMIN_TOKEN='short';assert.equal(guard.requireAdmin(req('short'))?.status,401);
});
test('health: failures back off exponentially, 403 is blocked for 6h, success recovers',()=>{
 const now=Date.UTC(2026,0,1);let h=health.emptyHealth('x');
 h=health.onFailure(h,{error:'HTTP 500',http:500,ms:5,now,intervalSec:60});assert.equal(h.status,'degraded');assert.equal(Date.parse(h.nextSync)-now,60_000);
 h=health.onFailure(h,{error:'e',http:500,ms:5,now,intervalSec:60});assert.equal(Date.parse(h.nextSync)-now,120_000);
 h=health.onFailure(h,{error:'e',http:500,ms:5,now,intervalSec:60});assert.equal(h.status,'offline');
 for(let i=0;i<10;i++)h=health.onFailure(h,{error:'e',http:500,ms:5,now,intervalSec:60});assert.equal(Date.parse(h.nextSync)-now,3600_000);
 const b=health.onFailure(health.emptyHealth('b'),{error:'HTTP 403',http:403,ms:5,now,intervalSec:60});assert.equal(b.status,'blocked');assert.equal(Date.parse(b.nextSync)-now,6*3600_000);
 assert.equal(health.isDue(b,now+1000),false);assert.equal(health.isDue(b,now+6*3600_000),true);
 h=health.onSuccess(h,{ms:9,count:3,now,intervalSec:60});assert.equal(h.status,'healthy');assert.equal(h.consecutiveFails,0);assert.equal(h.failCount,13);
});
test('stale: never succeeded, recent failure, or older than 3 intervals',()=>{
 const now=Date.UTC(2026,0,1,1);let h=health.onSuccess(health.emptyHealth('x'),{ms:1,count:1,now:now-60_000,intervalSec:60});
 assert.equal(health.isStale(h,60,now),false);assert.equal(health.isStale(h,60,now+600_000),true);
 assert.equal(health.isStale(health.onFailure(h,{error:'e',http:500,ms:1,now,intervalSec:60}),60,now),true);assert.equal(health.isStale(undefined,60,now),true);
});
test('storage: atomic JSON writes, serialized updates, memory mode never touches disk',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'mp-'));const s=storage.createStore(dir,true);
 await s.write('thing',{a:1});assert.deepEqual(JSON.parse(readFileSync(path.join(dir,'thing.json'),'utf8')),{a:1});
 await Promise.all(Array.from({length:50},()=>s.update('counter',{n:0},c=>({n:c.n+1}))));assert.equal((await s.read('counter',{n:0})).n,50);
 assert.deepEqual(await storage.createStore(dir,true).read('thing',null),{a:1});
 const m=storage.createStore(dir,false);await m.write('mem',{x:1});assert.equal(existsSync(path.join(dir,'mem.json')),false);assert.deepEqual(await m.read('mem',null),{x:1});
 await assert.rejects(s.write('../evil',{}));assert.deepEqual(storage.capped([1,2,3],2),[1,2]);
});
test('source validation: built-ins are locked, new sources limited to RSS/GDELT with sane intervals',async()=>{
 const builtin={id:'coindesk',name:'CoinDesk',type:'news-rss',url:'https://www.coindesk.com/arc/outboundfeeds/rss/',asset:'BTC',enabled:true,intervalSec:120,priority:3,builtin:true};
 const edited=await sources.validateSource({enabled:false,intervalSec:300,priority:2,url:'https://evil.example/x',name:'hack'},builtin);
 assert.equal(edited.enabled,false);assert.equal(edited.intervalSec,300);assert.equal(edited.url,builtin.url);assert.equal(edited.name,'CoinDesk');
 await assert.rejects(sources.validateSource({intervalSec:5},builtin),/intervalSec/);
 await assert.rejects(sources.validateSource({id:'new-price',type:'price',name:'x',url:'https://example.com/x',asset:'BTC',intervalSec:60}),/Only news-rss/);
 await assert.rejects(sources.validateSource({id:'bad',type:'news-rss',name:'x',url:'http://example.com/rss',asset:'BTC',intervalSec:120}),/https/);
 await assert.rejects(sources.validateSource({id:'bad',type:'news-rss',name:'x',url:'https://127.0.0.1/rss',asset:'BTC',intervalSec:120}));
 await assert.rejects(sources.validateSource({id:'Bad ID',type:'news-rss',name:'x',url:'https://example.com/rss',asset:'BTC',intervalSec:120}),/id must/);
});
const src={id:'t',name:'Test Feed',type:'news-rss',url:'https://x.example/rss',asset:'BOTH',enabled:true,intervalSec:60,priority:3};
test('RSS 2.0 feed parsing with CDATA, HTML descriptions and bad items skipped',()=>{
 const xml=`<?xml version="1.0"?><rss version="2.0"><channel><item><title><![CDATA[Fed cuts rates &amp; signals more]]></title><link>https://x.example/a</link><pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Summary &lt;b&gt;text&lt;/b&gt;&lt;/p&gt;</description></item><item><title>No link</title><pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate></item><item><title>Bad date</title><link>https://x.example/b</link><pubDate>nope</pubDate></item></channel></rss>`;
 const r=prov.parseFeed(xml,src,[],Date.parse('2026-01-01T12:00:00Z'));
 assert.equal(r.length,1);assert.equal(r[0].title,'Fed cuts rates & signals more');assert.doesNotMatch(r[0].summary,/[<>]/);
 assert.throws(()=>prov.parseFeed('<html>blocked</html>',src,[]),/No feed items/);
});
test('Atom feed parsing',()=>{
 const xml=`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom story</title><link href="https://x.example/atom"/><updated>2026-01-01T10:00:00Z</updated><summary>S</summary></entry></feed>`;
 assert.equal(prov.parseFeed(xml,src,[],Date.parse('2026-01-01T12:00:00Z'))[0].url,'https://x.example/atom');
});
test('GDELT parsing, English only, rate-limit text response handled',()=>{
 const j=JSON.stringify({articles:[{url:'https://a.example/1',title:'Gold climbs on war fears',seendate:'20260101T100000Z',domain:'a.example',language:'English'},{url:'https://b.example/2',title:'Otro',seendate:'20260101T100000Z',domain:'b.example',language:'Spanish'}]});
 const r=prov.parseGdelt(j,{...src,type:'news-gdelt'},[],Date.parse('2026-01-01T12:00:00Z'));assert.equal(r.length,1);assert.equal(r[0].source,'a.example');
 assert.throws(()=>prov.parseGdelt('Please limit requests to one every 5 seconds',{...src,type:'news-gdelt'},[]),/rate limited/);
});
