import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {load} from './helpers.mjs';
const S=await load('gold/store'),D=await load('gold/decisions');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=mkdtempSync(path.join(tmpdir(),'decisions-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
let n=0;const fresh=()=>{const db=S.openStore(path.join(dir,`d${++n}.json`));S.start(db,{contract:1,spread:0.3},T);return db;};
const T=Date.parse('2026-12-10T10:00:00Z'),CLEAR={clear:true,reason:'clear'};
const frames=[{tf:'M1',bias:'WAIT',reason:'Choppy or weak trend',buyVotes:3,sellVotes:2},{tf:'M5',bias:'BUY',reason:'ok',buyVotes:6,sellVotes:0}];
const feed=(at,{bid=3700,spread=0.2,direction='BUY',buyer=direction==='SELL'?20:80,closedAt=at-1000}={})=>({quote:{bid,ask:+(bid+spread).toFixed(2),at},signal:{direction,closedAt,buyer,reason:'r',frames}});
const kinds=db=>S.decisions(db).recent.map(d=>d.kind).reverse();

test('every rejected candle is recorded once with all of its reasons',()=>{
 const db=fresh();
 S.tick(db,feed(T+1000,{direction:'WAIT'}),CLEAR,T+1000);
 S.tick(db,feed(T+4000,{direction:'WAIT',closedAt:T}),CLEAR,T+4000); // same candle again
 assert.equal(S.decisions(db).recent.length,1);
 assert.match(S.decisions(db).recent[0].reasons[0],/M1 WAIT \(Choppy or weak trend\)/);
 S.tick(db,feed(T+61000,{buyer:74,spread:0.5}),{clear:false,reason:'News protection: CPI in 10 min'},T+61000);
 const [last]=S.decisions(db).recent;
 assert.deepEqual(last.keys,['pressure','news','spread']);
 assert.match(last.reasons.join('|'),/74% is below 75%.*CPI in 10 min.*Spread 0\.50 is above the 0\.30 cap/);
 const {totals}=S.decisions(db);
 assert.equal(totals.kinds.rejected,2);assert.deepEqual(totals.rejections,{'not-aligned':1,pressure:1,news:1,spread:1});
 assert.equal(S.history(db).trades.length,0);
});

test('entry, profit booking, flip, cooldown and the opposite entry are logged as the engine did them',()=>{
 const db=fresh();let t=T+1000;
 const go=o=>{S.tick(db,feed(t,o),CLEAR,t);};
 go({});                                         // entry BUY
 t+=61000;go({direction:'SELL',buyer:40});       // opposite but not confirmed
 t+=61000;go({direction:'SELL'});                // confirmed flip: close only
 t+=61000;go({direction:'SELL'});                // still cooling down
 t+=121000;go({direction:'SELL'});               // opposite entry
 t+=3000;go({bid:3674,direction:'WAIT'});        // SELL from 3700 gains 50+ USC
 assert.deepEqual(kinds(db),['entry','flip-rejected','exit-flip','rejected','entry','exit-target']);
 const all=S.decisions(db).recent.reverse();
 assert.match(all[1].reasons[0],/40% is above 25%/);
 assert.deepEqual(all[3].keys,['cooldown']);
 assert.equal(all[4].afterFlip,true);
 assert.ok(all[5].pnl>=50);
 assert.equal(S.history(db).trades.length,2);
});

test('a data outage is logged once, and a damaged log line is skipped',()=>{
 const db=fresh();
 for(let i=1;i<5;i++)S.tick(db,{quote:null,signal:null},CLEAR,T+i*3000);
 S.tick(db,feed(T+20000,{direction:'WAIT'}),CLEAR,T+20000);
 appendFileSync(S.decisionFile(db),'{"half');
 assert.deepEqual(kinds(db),['no-data','rejected']);
});

test('recording does not change strategy rules',()=>{
 const src=readFileSync(path.join(root,'lib/gold/scalper.ts'),'utf8');
 assert.match(src,/signal\.buyer>=75:signal\.buyer<=25/);
 assert.equal(D.BUY_PRESSURE,75);assert.equal(D.SELL_PRESSURE,25);
});

test('npm start and npm run dev bind to this computer unless BIND_HOST says otherwise',()=>{
 const pkg=JSON.parse(readFileSync(path.join(root,'package.json'),'utf8'));
 assert.match(pkg.scripts.start,/scripts\/serve\.mjs start/);assert.match(pkg.scripts.dev,/scripts\/serve\.mjs dev/);
 assert.match(readFileSync(path.join(root,'scripts/serve.mjs'),'utf8'),/BIND_HOST\|\|'127\.0\.0\.1'/);
});
