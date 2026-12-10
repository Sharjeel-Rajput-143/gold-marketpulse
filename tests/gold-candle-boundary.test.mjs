import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {load} from './helpers.mjs';
const MK=await load('exness/market'),CL=await load('exness/client'),F=await load('gold/feed'),S=await load('gold/store'),W=await load('gold/worker');

const dir=mkdtempSync(path.join(tmpdir(),'boundary-'));
const realFetch=globalThis.fetch,realNow=Date.now;
const MIN=60000,TFS={M1:MIN,M5:5*MIN,M15:15*MIN},FR=['M1','M5','M15'];
// a moment when the M1, M5 and M15 candles all close together
const T=Date.parse('2026-12-10T10:15:00Z');
let clock=T,delay=0,failCandles=false;
const requests=[],published={M1:true,M5:true,M15:true};
const count=tf=>requests.filter(r=>r.tf===tf).length;

const bar=(t)=>({time:new Date(t).toISOString(),open:3700,high:3701,low:3699,close:3700.5});
async function stub(url){
 const u=new URL(url);
 const json=v=>({ok:true,status:200,json:async()=>v});
 if(u.pathname==='/v1/trading/access-point')return json({access_point:'https://stub.exness-api.com'});
 if(u.pathname.endsWith('/instruments'))return json({instruments:['XAUUSD','USTEC']});
 const tf=u.searchParams.get('timeframe'),sent=Date.parse(u.searchParams.get('from')),ms=TFS[tf];
 requests.push({tf,at:Date.now(),instrument:u.searchParams.get('instrument')});
 if(delay)await new Promise(r=>setTimeout(r,delay));
 if(failCandles)return {ok:false,status:429,json:async()=>({code:'X'})};
 // everything up to the forming candle; while unpublished, the candle that has just closed is not served yet
 const newest=Math.floor(sent/ms)*ms-(published[tf]?0:2*ms);
 return json({candles:Array.from({length:80},(_,i)=>bar(newest-(79-i)*ms))});
}
test.before(()=>{
 const {privateKey}=generateKeyPairSync('ed25519');
 Object.assign(process.env,{EXNESS_LIVE_API_KEY:'k',EXNESS_LIVE_API_SECRET:privateKey.export({type:'pkcs8',format:'pem'}).toString(),EXNESS_LIVE_ACCOUNT_ID:'12345',EXNESS_GATEWAY_URL:'https://stub.exness-api.com',EXNESS_DISABLE_STREAM:'true'});
 globalThis.fetch=stub;Date.now=()=>clock;
});
test.after(()=>{globalThis.fetch=realFetch;Date.now=realNow;rmSync(dir,{recursive:true,force:true});});
function reset(at){
 MK.resetHealth();MK.resetMarketCache();CL.resetAccessPoint();requests.length=0;delay=0;failCandles=false;Object.assign(published,{M1:true,M5:true,M15:true});
 clock=at;globalThis.__exnessShared.pacer.next=0;
 const t={bid:3700,ask:3700.2,time:at,receivedAt:at};
 (globalThis.__exnessFeed??={}).ticks=new Map([['XAUUSD',t]]);globalThis.__exnessFeed.state='open';globalThis.__exnessFeed.lastTouch=at;
}
/** moves the clock and keeps the streamed quote current */
function at(time){clock=time;globalThis.__exnessShared.pacer.next=0;globalThis.__exnessFeed.ticks.set('XAUUSD',{bid:3700,ask:3700.2,time,receivedAt:time});}
const feed=()=>F.scalperFeed(5000);
const warm=async(time=T-2000)=>{reset(time);await feed();requests.length=0;};

test('copies fetched just before a shared M1/M5/M15 close are all replaced, with one request each',async()=>{
 await warm();
 at(T+1000);
 const f=await feed();
 assert.equal(f.signal.pending,undefined);
 assert.equal(f.signal.closedAt,T,'the candle that just closed is the one judged');
 assert.deepEqual(f.signal.frames.map(x=>x.reason==='Stale candles'),[false,false,false]);
 assert.deepEqual(FR.map(count),[1,1,1]);
 for(const s of [4,7,20,40,59]){at(T+s*1000);await feed();}
 assert.deepEqual(FR.map(count),[1,1,1],'a copy holding the newest closed candle is not requested again');
 at(T+MIN+1000);await feed();
 assert.deepEqual(FR.map(count),[2,1,1],'only M1 closed this time');
});

test('nothing is requested in the settling moment, and a copy requested then is not trusted',async()=>{
 await warm();
 at(T+100);const early=await feed();
 assert.deepEqual(early.signal.pending,{candle:T,missing:FR});
 assert.deepEqual(FR.map(count),[0,0,0]);
});

test('a candle Exness has not published yet is DATA_PENDING, retried with spacing, then judged once',async()=>{
 await warm();published.M5=false;
 at(T+1000);let f=await feed();
 assert.deepEqual(f.signal.pending,{candle:T,missing:['M5']});
 assert.equal(f.signal.closedAt,0);assert.match(f.signal.reason,/DATA_PENDING/);
 assert.equal(f.signal.frames[1].reason,'Stale candles','freshness rule itself is unchanged');
 at(T+2000);await feed();assert.equal(count('M5'),1,'no retry before the spacing has passed');
 published.M5=true;at(T+4000);f=await feed();
 assert.equal(f.signal.pending,undefined);assert.equal(f.signal.closedAt,T);assert.equal(count('M5'),2);
});

test('requests stay bounded when a candle never arrives, and the next candle gets a single attempt',async()=>{
 await warm();published.M5=false;
 for(let s=1;s<60;s++){at(T+s*1000);await feed();}
 assert.equal(count('M5'),MK.RETRY_MS.length+1);
 assert.equal(count('M1'),1);assert.equal(count('M15'),1);
 for(let s=0;s<60;s+=3){at(T+5*MIN+1000+s*1000);await feed();}
 // one rationed attempt, plus the ordinary 30 s cache refresh the app always had
 assert.ok(count('M5')-(MK.RETRY_MS.length+1)<=3,String(count('M5')));
});

test('overlapping evaluations share one request, and a slow one does not hold up the cycle',async()=>{
 await warm();delay=40;at(T+1000);
 const [a,b]=await Promise.all([feed(),feed()]);
 assert.deepEqual(FR.map(count),[1,1,1]);assert.equal(a.signal.closedAt,T);assert.equal(b.signal.closedAt,T);
 await warm();delay=1500;at(T+1000);
 const started=performance.now(),f=await F.scalperFeed(0);
 assert.ok(performance.now()-started<500);
 assert.equal(f.signal.pending.candle,T);assert.ok(f.quote,'the price is available without the candles');
 await new Promise(r=>setTimeout(r,3000));
});

test('after a candle request fails there is a cool-down, and the streamed price still arrives',async()=>{
 await warm();failCandles=true;at(T+1000);
 await F.scalperFeed(4000);
 const n=requests.length;
 for(const s of [4,7,10,13]){at(T+s*1000);const f=await feed();assert.ok(f.quote);assert.ok(f.signal.pending);}
 assert.equal(requests.length,n,'no requests during the cool-down');
});

test('callers that do not ask for candle boundaries (NQ and the charts) behave as before',async()=>{
 reset(T-2000);
 await MK.getExnessBars('USTEC','M5');at(T+5000);await MK.getExnessBars('USTEC','M5');
 assert.equal(requests.length,1,'still served from the 30 s cache across the close');
 at(T+31000);await MK.getExnessBars('USTEC','M5');assert.equal(requests.length,2);
});

// ---------------------------------------------------------------- engine
const CLEAR={clear:true,reason:'clear'};
let n=0;
const fresh=()=>{const db=S.openStore(path.join(dir,`s${++n}.json`));S.start(db,{contract:1,spread:0.3},T-MIN);return db;};
const quote=(time,bid=3700)=>({bid,ask:+(bid+0.2).toFixed(2),at:time});
const pending=(time,bid,missing=['M5'])=>({quote:quote(time,bid),signal:{direction:'WAIT',closedAt:0,buyer:null,reason:'DATA_PENDING: waiting for the closed M5 candle',pending:{candle:Math.floor(time/MIN)*MIN,missing}}});
const ready=(time,candle,direction='BUY',bid=3700)=>({quote:quote(time,bid),signal:{direction,closedAt:candle,buyer:direction==='SELL'?20:80,reason:'r'}});
const log=db=>{try{return readFileSync(S.decisionFile(db),'utf8').trim().split('\n').map(JSON.parse);}catch{return [];}};
const kinds=db=>log(db).map(d=>d.kind);

test('a pending candle is neither rejected nor used up; it opens one basket when the data arrives',()=>{
 const db=fresh();
 let s=S.tick(db,pending(T+1000),CLEAR,T+1000);
 assert.match(s.state.reason,/DATA_PENDING/);assert.equal(s.state.lastCandle,0);assert.deepEqual(kinds(db),[]);
 S.tick(db,pending(T+12000),CLEAR,T+12000);S.tick(db,pending(T+15000),CLEAR,T+15000);
 assert.deepEqual(kinds(db),['data-pending'],'logged once, and not as a rejection');
 s=S.tick(S.openStore(db.file),ready(T+18000,T),CLEAR,T+18000); // after a restart
 assert.equal(s.state.side,'BUY');
 S.tick(db,ready(T+21000,T),CLEAR,T+21000);S.tick(db,pending(T+24000),CLEAR,T+24000);S.tick(db,ready(T+27000,T),CLEAR,T+27000);
 assert.equal(S.history(db).trades.length,1);
 assert.deepEqual(kinds(db),['data-pending','entry']);
 assert.equal(log(db)[1].waitedMs,17000);
 assert.equal(S.decisions(db).totals.kinds.rejected,undefined);
});

test('a candle whose data never arrives in its minute is recorded as missed and cannot be traded late',()=>{
 const db=fresh();
 S.tick(db,pending(T+1000),CLEAR,T+1000);S.tick(db,pending(T+30000),CLEAR,T+30000);
 S.tick(db,pending(T+MIN+1000),CLEAR,T+MIN+1000);
 assert.deepEqual(kinds(db),['data-pending','data-missed']);
 assert.equal(log(db)[1].candle,T);
 const s=S.tick(db,ready(T+MIN+2000,T),CLEAR,T+MIN+2000); // the old candle turns up after 62 s
 assert.equal(s.state.side,'WAIT');assert.equal(S.history(db).trades.length,0);
});

test('an open basket books its target or loss while candles are pending or missing',()=>{
 for(const [bid,reason,candles] of [[3725.2,/target/,true],[3649,/loss limit/,true],[3725.2,/target/,false]]){
  const db=fresh();assert.equal(S.tick(db,ready(T+1000,T),CLEAR,T+1000).state.side,'BUY');
  const next=candles?pending(T+MIN+1000,bid,FR):{quote:quote(T+MIN+1000,bid),signal:null};
  assert.equal(S.tick(db,next,CLEAR,T+MIN+1000).state.side,'WAIT');
  const [t]=S.history(db).trades;
  assert.equal(t.status,'closed');assert.match(t.exitReason,reason);assert.equal(t.exitPrice,bid);
 }
});

test('a pending candle cannot flip a basket; the confirmed reversal applies once the data arrives',()=>{
 const db=fresh();S.tick(db,ready(T+1000,T),CLEAR,T+1000);
 assert.equal(S.tick(db,pending(T+MIN+1000),CLEAR,T+MIN+1000).state.side,'BUY');
 const s=S.tick(db,ready(T+MIN+4000,T+MIN,'SELL'),CLEAR,T+MIN+4000);
 assert.equal(s.state.side,'WAIT');assert.match(S.history(db).trades[0].exitReason,/reversal/);
});

test('the worker waits for candles only while flat',async()=>{
 const db=fresh(),waits=[];
 const deps={store:db,gate:async()=>CLEAR,now:()=>T+1000,feed:async w=>{waits.push(w);return {...ready(T+1000,T),live:false};}};
 await W.runOnce(deps);await W.runOnce(deps);
 assert.deepEqual(waits,[F.CANDLE_WAIT_MS,0]);
});
