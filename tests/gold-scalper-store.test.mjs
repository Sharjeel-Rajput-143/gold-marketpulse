import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {load} from './helpers.mjs';
const S=await load('gold/store');
const {SETTINGS}=await load('gold/scalper');

const dir=mkdtempSync(path.join(tmpdir(),'scalper-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
let n=0;const fresh=()=>S.openStore(path.join(dir,`s${++n}.json`));
const CLEAR={clear:true,reason:'clear'},BLOCK={clear:false,reason:'News protection: CPI in 10 min'};
const tick=(db,f,at,news=CLEAR)=>S.tick(db,f,news,at);
const T=Date.parse('2026-12-10T10:00:00Z');
const feed=(at,bid,direction='BUY',buyer=direction==='BUY'?80:20,closedAt=at-1000)=>({quote:{bid,ask:+(bid+0.2).toFixed(2),at},signal:{direction,closedAt,buyer,reason:'r'}});
const open=(db,at=T,price=3700,dir='BUY')=>{S.start(db,{contract:1,spread:0.3},at);return tick(db,feed(at+1000,price,dir),at+1000);};

test('settings stay as agreed and live trading stays off',()=>assert.deepEqual({...SETTINGS},{lots:0.01,maxPositions:2,targetUSC:50,lossUSC:100,live:false}));

test('entry is recorded once, even when the same candle is ticked repeatedly or from two tabs',()=>{
 const db=fresh();assert.equal(open(db).state.side,'BUY');
 tick(db,feed(T+1000,3700),T+1000);tick(S.openStore(db.file),feed(T+4000,3700.5,'BUY',80,T),T+4000);
 const h=S.history(db);
 assert.equal(h.trades.length,1);
 const t=h.trades[0];
 assert.equal(t.status,'open');assert.equal(t.direction,'BUY');assert.equal(t.entryPrice,3700.2);assert.equal(t.entryAt,T+1000);
 assert.equal(t.entryBuyer,80);assert.equal(t.entrySeller,20);assert.equal(t.lots,0.01);assert.equal(t.positions,2);
});

test('a reopened store (server restart) recovers the open basket and books its exit with all fields',()=>{
 const db=fresh();open(db);
 const again=S.openStore(db.file);
 assert.equal(S.snapshot(again,T+2000).state.side,'BUY');
 const s=tick(again,feed(T+4000,3725.2,'WAIT',55),T+4000);
 assert.equal(s.state.side,'WAIT');assert.equal(s.state.realized,50);assert.equal(s.state.cycles,1);
 const {trades:[t],stats}=S.history(again);
 assert.equal(t.status,'closed');assert.equal(t.exitPrice,3725.2);assert.equal(t.exitAt,T+4000);assert.equal(t.pnl,50);
 assert.equal(t.exitBuyer,55);assert.equal(t.exitSeller,45);assert.match(t.exitReason,/target/);
 assert.equal(stats.cumulative,50);assert.equal(stats.winRate,100);assert.equal(stats.profitFactor,null);
 assert.equal(JSON.parse(readFileSync(db.file,'utf8')).performance.cumulative,50);
});

test('loss exit, then profit factor, win rate and drawdown over several baskets and sessions',()=>{
 const db=fresh();
 open(db);tick(db,feed(T+4000,3725.2,'WAIT'),T+4000);           // +50
 S.discard(db,T+5000);
 open(db,T+10000);tick(db,feed(T+13000,3650,'WAIT'),T+13000);    // loss
 const h=S.history(db);
 assert.equal(h.trades.length,2);
 const loss=h.trades[0].pnl;assert.ok(loss<=-100);assert.match(h.trades[0].exitReason,/loss limit/);
 assert.equal(h.stats.winRate,50);assert.equal(h.stats.profitFactor,Math.round(50/-loss*100)/100);
 assert.equal(h.stats.maxDrawdown,-loss);assert.equal(h.stats.drawdown,-loss);
 assert.deepEqual(h.equity,[50,Math.round((50+loss)*100)/100]);
 assert.deepEqual(S.computeStats([-10,30,-5,-5,50]),{closed:5,wins:2,losses:3,cumulative:60,grossProfit:80,grossLoss:20,winRate:40,profitFactor:4,drawdown:0,maxDrawdown:10});
});

test('news protection blocks new entries but an open basket still exits; a late exit says so',()=>{
 const db=fresh();S.start(db,{contract:1,spread:0.3},T);
 assert.equal(tick(db,feed(T+1000,3700),T+1000,BLOCK).state.reason,BLOCK.reason);
 assert.equal(S.history(db).trades.length,0);
 tick(db,feed(T+61000,3700),T+61000);
 const later=T+661000;tick(db,feed(later,3725.2,'BUY'),later,BLOCK);
 const [t]=S.history(db).trades;
 assert.equal(t.status,'closed');assert.match(t.exitReason,/target.*without monitoring/);assert.equal(t.gapSeconds,600);
});

test('missing or stale data changes nothing; pause blocks entries; discard keeps history',()=>{
 const db=fresh();S.start(db,{contract:1,spread:0.3},T);
 tick(db,{quote:null,signal:null},T+1000);
 tick(db,{...feed(T+30000,3700),quote:{bid:3700,ask:3700.2,at:T}},T+30000);
 assert.equal(S.history(db).trades.length,0);
 assert.equal(S.pause(db).running,false);
 tick(db,feed(T+32000,3700),T+32000);assert.equal(S.history(db).trades.length,0);
 open(db,T+40000);
 const p=S.pause(db);assert.equal(p.running,true,'an open basket stays monitored');assert.equal(p.paused,true);
 assert.equal(S.discard(db,T+43000).sessionId,null);
 const {trades,stats}=S.history(db);
 assert.equal(trades[0].status,'discarded');assert.equal(stats.closed,0);
});

test('records saved by the previous version are kept and recovered',()=>{
 const db=fresh();open(db);
 const d=JSON.parse(readFileSync(db.file,'utf8'));delete d.session.paused;d.session.newsClear=false;d.session.newsAt=T;
 writeFileSync(db.file,JSON.stringify(d));
 const s=S.snapshot(db);
 assert.equal(s.paused,true);assert.equal(s.running,true);assert.equal(s.state.side,'BUY');assert.equal(S.history(db).trades.length,1);
});

test('contract settings are validated and locked while a basket is open',()=>{
 const db=fresh();
 assert.throws(()=>S.start(db,{contract:0,spread:0.3},T));assert.throws(()=>S.start(db,{contract:1,spread:NaN},T));
 open(db);assert.equal(S.start(db,{contract:5,spread:1},T+2000).contract,1);
});

test('a damaged records file is reported and never overwritten; no temp files are left',()=>{
 const db=fresh();writeFileSync(db.file,'{"version":1,"baskets":[');
 assert.throws(()=>S.start(db,{contract:1,spread:0.3},T),/damaged/);
 assert.throws(()=>S.history(db),/damaged/);
 assert.equal(readFileSync(db.file,'utf8'),'{"version":1,"baskets":[');
 assert.deepEqual(readdirSync(dir).filter(f=>f.endsWith('.tmp')),[]);
});
