import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {load} from './helpers.mjs';
const N=await load('gold/news-gate'),W=await load('gold/worker'),A=await load('gold/auth'),S=await load('gold/store'),F=await load('forexfactory');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=mkdtempSync(path.join(tmpdir(),'guard-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const at=s=>Date.parse(s);
const row=(title,date,impact='High',country='USD')=>({title,date,impact,country});
// the real shape of the week of 6 Dec 2026
const RAW=[row('Bank holiday check','2026-12-06T19:29:00-05:00','Low','JPY'),row('Federal Funds Rate','2026-12-09T14:00:00-05:00'),row('FOMC Press Conference','2026-12-09T14:30:00-05:00'),
 row('CPI m/m','2026-12-10T08:30:00-05:00'),row('ECB rate','2026-12-10T11:00:00-05:00','High','EUR'),row('FOMC Member Waller Speaks','2026-12-11T14:00:00-05:00','Medium')];
const ff=now=>({events:F.parseForexFactory(RAW,now),fetchedAt:now});
const gate=(s,official=[])=>N.evaluateGate(at(s),ff(at(s)),official);

test('blocks 30 minutes either side of a high-impact US release',()=>{
 assert.equal(gate('2026-12-10T07:59:00-05:00').clear,true);
 assert.equal(gate('2026-12-10T08:00:00-05:00').clear,false);
 assert.match(gate('2026-12-10T08:20:00-05:00').reason,/CPI m\/m in 10 min/);
 assert.equal(gate('2026-12-10T09:00:00-05:00').clear,false);
 assert.equal(gate('2026-12-10T09:01:00-05:00').clear,true);
});
test('a Fed decision stays blocked through the press conference',()=>{
 for(const t of ['13:30','14:00','14:45','15:00'])assert.equal(gate(`2026-12-09T${t}:00-05:00`).clear,false,t);
 assert.equal(gate('2026-12-09T15:01:00-05:00').clear,true);
});
test('other currencies and medium-impact items do not block',()=>{
 assert.equal(gate('2026-12-10T11:00:00-05:00').clear,true);
 assert.equal(gate('2026-12-11T14:00:00-05:00').clear,true);
});
test('official calendar releases block too, including a date-only one',()=>{
 const official={title:'Gross Domestic Product',currency:'USD',impact:'HIGH',status:'upcoming',timePrecision:'datetime',time:new Date(at('2026-12-11T08:30:00-05:00')).toISOString()};
 assert.match(gate('2026-12-11T08:30:00-05:00',[official]).reason,/Gross Domestic Product now/);
 assert.equal(gate('2026-12-11T08:30:00-05:00',[{...official,status:'cancelled'}]).clear,true);
 const dateOnly={...official,title:'Employment Situation',timePrecision:'date',time:'2026-12-11T00:00:00.000Z'};
 assert.match(gate('2026-12-11T05:00:00-05:00',[dateOnly]).reason,/time not published/);
});
test('fails closed without a recent calendar that covers this week',()=>{
 const now=at('2026-12-10T12:00:00-05:00');
 assert.equal(N.evaluateGate(now,null,[]).clear,false);
 assert.equal(N.evaluateGate(now,{...ff(now),fetchedAt:now-N.FF_MAX_AGE_MS-1},[]).clear,false);
 const nextWeek=at('2026-12-15T12:00:00-05:00');
 assert.match(N.evaluateGate(nextWeek,{events:ff(now).events,fetchedAt:nextWeek},[]).reason,/does not cover this week/);
});
test('calendar copy is fetched at most every 15 minutes, survives a restart, and a failure keeps it',async()=>{
 const cacheFile=path.join(dir,'news');let calls=0;
 const deps={cacheFile,official:async()=>{throw Error('down');},fetchFeed:async()=>{calls++;return RAW;}};
 const now=at('2026-12-10T12:00:00-05:00');
 N.resetNewsCache();
 assert.equal((await N.newsGate(deps,now)).clear,true);
 await N.newsGate(deps,now+60000);assert.equal(calls,1);
 N.resetNewsCache(); // restart
 const failing={...deps,fetchFeed:async()=>{throw Error('429');}};
 assert.equal((await N.newsGate(failing,now+20*60000)).clear,true,'saved copy still used');
 assert.equal((await N.newsGate(failing,now+7*3600000)).clear,false,'too old: blocked');
 N.resetNewsCache();
 assert.equal((await N.newsGate({...failing,cacheFile:path.join(dir,'none')},now)).clear,false);
});

test('the worker advances a running session with no browser, and does no market calls when stopped',async()=>{
 const store=S.openStore(path.join(dir,'w.json'));let feeds=0;const T=at('2026-12-10T12:00:00-05:00');
 const deps={store,gate:async()=>({clear:true,reason:'ok'}),now:()=>T+1000,feed:async()=>{feeds++;return {quote:{bid:3700,ask:3700.2,at:T+1000},signal:{direction:'BUY',closedAt:T,buyer:80,reason:'r'},live:false};}};
 await W.runOnce(deps);assert.equal(feeds,0);
 S.start(store,{contract:1,spread:0.3},T);
 await W.runOnce(deps);await W.runOnce(deps);
 assert.equal(feeds,2);assert.equal(S.history(store).trades.length,1);assert.equal(S.snapshot(store).state.side,'BUY');
});
test('only one live server process can drive a records file',()=>{
 const file=path.join(dir,'lock.json'),now=Date.now();
 assert.equal(W.acquireLock(file,process.pid,now),true);
 assert.equal(W.acquireLock(file,process.pid,now+3000),true);
 assert.equal(W.acquireLock(file,process.pid+100000,now+4000),false,'owner alive and recent');
 assert.equal(W.acquireLock(file,process.pid+100000,now+120000),true,'owner silent');
 writeFileSync(file+'.lock',JSON.stringify({pid:999999,at:now}));
 assert.equal(W.acquireLock(file,process.pid,now),true,'owner gone');
});

test('controls: only the owner token or its signed cookie is accepted',()=>{
 const before=process.env.ADMIN_TOKEN,token='owner-token-abcdefghijklmnop';
 const req=h=>new Request('http://localhost/api/gold/scalper/session',{headers:h});
 try{
  delete process.env.ADMIN_TOKEN;
  assert.equal(A.authorized(req({authorization:'Bearer '})),false);assert.equal(A.checkToken(''),'unconfigured');
  process.env.ADMIN_TOKEN=token;
  assert.equal(A.authorized(req({})),false);
  assert.equal(A.authorized(req({authorization:'Bearer wrong'})),false);
  assert.equal(A.authorized(req({authorization:'Bearer '+token})),true);
  const now=Date.now(),cookie=A.issueCookie(false,now).split(';')[0];
  assert.ok(!cookie.includes(token));
  assert.match(A.issueCookie(false),/HttpOnly; SameSite=Strict/);
  assert.equal(A.authorized(req({cookie}),now),true);
  assert.equal(A.authorized(req({cookie}),now+A.TTL_MS+1),false,'expired');
  assert.equal(A.authorized(req({cookie:cookie.replace(/\.(.)/,(m,c)=>'.'+(c==='a'?'b':'a'))}),now),false,'tampered');
  assert.equal(A.authorized(req({cookie:cookie.replace(/=\d+/,'='+(now+A.TTL_MS-5))}),now),false,'expiry edited');
  process.env.ADMIN_TOKEN=token+'-rotated';assert.equal(A.authorized(req({cookie}),now),false,'token changed');
  process.env.ADMIN_TOKEN=token;
  assert.equal(A.checkToken('nope',now),'wrong');
  for(let i=0;i<30;i++)A.checkToken('nope',now);
  assert.equal(A.checkToken(token,now),'limited');
 }finally{if(before===undefined)delete process.env.ADMIN_TOKEN;else process.env.ADMIN_TOKEN=before;}
});
test('cross-site and non-JSON requests are refused',()=>{
 const r=h=>A.sameOriginJson(new Request('http://x/api',{method:'POST',headers:{host:'localhost:3000','content-type':'application/json',...h}}));
 assert.equal(r({origin:'http://localhost:3000'}),null);
 assert.equal(r({origin:'https://evil.example'}).status,403);
 assert.equal(r({origin:'null'}).status,403);
 assert.equal(r({'content-type':'text/plain'}).status,415);
});

test('records and credentials are excluded from git',()=>{
 const ignored=f=>{try{execFileSync('git',['check-ignore','-q','--no-index',f],{cwd:root});return true;}catch{return false;}};
 for(const f of ['data/gold-scalper.json','data/gold-scalper.json.lock','data/gold-scalper.json.news','data/gold-scalper.json.123.tmp','data/nq-engine.json','.env','.env.local','exness.key','exness.pem'])assert.ok(ignored(f),f);
});
test('the paper scalper can never reach order code',()=>{
 const files=[...readdirSync(path.join(root,'lib/gold')).map(f=>'lib/gold/'+f),'app/api/gold/scalper/route.ts','app/api/gold/scalper/session/route.ts','app/api/gold/scalper/history/route.ts','app/api/gold/scalper/auth/route.ts'];
 for(const f of files)assert.doesNotMatch(readFileSync(path.join(root,f),'utf8'),/exness\/trading|nq-live|nq-exec|nq-visitor|openMarket|closeUstec/,f);
});
