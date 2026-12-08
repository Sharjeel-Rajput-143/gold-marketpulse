import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,verify} from 'node:crypto';
import {load} from './helpers.mjs';

const E=await load('nq-exec'),T=await load('exness/trading'),S=await load('exness/signing'),St=await load('storage/index');

// Tuesday 2026-12-08 11:00 New York (EST, UTC-5) = inside the 09:35-15:55 window.
const NOW=Date.UTC(2026,11,8,16,0,0);
const OUTSIDE=Date.UTC(2026,11,8,21,0,0); // 16:00 New York
const SETTINGS={gap:1,stopPoints:50,lots:0.1,maxLots:0.1,maxSlots:7,maxDailyLoss:100,maxTradesPerDay:30,liveAllowed:true};
const pos=(id,side)=>({id,side,lots:0.1,openPrice:100,at:null});

function fakeBroker(initial=[],opts={}){
 const b={calls:[],ustec:[...initial],equity:opts.equity??3500,orders:opts.orders??0,other:opts.other??5,nextId:900};
 b.snapshot=async()=>({balance:3500,equity:b.equity,usedMargin:10,ustec:b.ustec.map(p=>({...p})),otherCount:b.other,orderCount:b.orders});
 b.pointDigits=async()=>2;
 b.open=async a=>{b.calls.push(['open',a]);if(opts.openFails)return {ok:false,operationId:'1',status:'rejected',errorCode:'EXECUTION_REJECTED'};b.ustec.push(pos(String(++b.nextId),a.side));return {ok:true,operationId:'1',status:'confirmed'};};
 b.close=async(id,key)=>{b.calls.push(['close',id,key]);if(opts.closeFails)return {ok:false,operationId:'2',status:'pending'};b.ustec=b.ustec.filter(p=>p.id!==id);return {ok:true,operationId:'2',status:'confirmed'};};
 return b;
}
const signal=(direction,over={})=>async()=>({direction,reason:'test',at:NOW-420_000,bid:25000,ask:25001,fresh:true,...over});
function setup(mode,broker,o={}){
 E.resetEngine();
 const store=St.createStore('unused',false);
 E.engine().mode=mode;
 return {broker,store,settings:{...SETTINGS,...(o.settings??{})},signal:o.signal??signal('BUY'),now:()=>o.now??NOW};
}
const names=b=>b.calls.map(c=>c[0]);

test('signing: POST hashes the exact body and carries the idempotency key; GET stays empty',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const body='{"a":1}';
 const h=S.signedHeaders({apiKey:'k',key:privateKey,method:'POST',pathWithQuery:'/v1/trading/accounts/1/positions',body,idempotencyKey:'nq-open-1-BUY',timestamp:1});
 const data=Buffer.from(h['EXN-DATA'],'base64url'),j=JSON.parse(data);
 assert.equal(j.method,'POST');assert.equal(j.idempotency_key,'nq-open-1-BUY');assert.equal(h['EXN-IDEMPOTENCY-KEY'],'nq-open-1-BUY');
 assert.equal(j.body_hash,createHash('sha256').update(body).digest('base64url'));
 assert.ok(verify(null,data,publicKey,Buffer.from(h['EXN-SIGN'],'base64url')));
 assert.throws(()=>S.signedHeaders({apiKey:'k',key:privateKey,method:'POST',pathWithQuery:'/p',body}),/idempotency/);
 assert.throws(()=>S.signedHeaders({apiKey:'k',key:privateKey,method:'POST',pathWithQuery:'/p',body,idempotencyKey:'bad key!'}),/idempotency/);
 assert.throws(()=>S.signedHeaders({apiKey:'k',key:privateKey,method:'GET',pathWithQuery:'/p',idempotencyKey:'abcde'}),/GET/);
 assert.equal(JSON.parse(Buffer.from(S.signedHeaders({apiKey:'k',key:privateKey,method:'GET',pathWithQuery:'/p'})['EXN-DATA'],'base64url')).idempotency_key,'');
});

test('snapshot: only open USTEC positions are returned; other instruments are only counted',()=>{
 const s=T.parseSnapshot({account_state:{balance:'10',equity:'9.5',used_margin:'1'},orders:[{instrument:'USTEC'},{instrument:'XAUUSD'}],positions:[
  {position_id:'1',direction:'buy',instrument:'XAUUSD',volume:'0.05',state:'open'},
  {position_id:'2',direction:'sell',instrument:'USTEC',volume:'0.05',open_price:'100.5',state:'open',create_time:'2026-12-08T10:00:00Z'},
  {position_id:'3',direction:'buy',instrument:'USTEC',volume:'0.05',state:'closed'}]},'USTEC');
 assert.deepEqual(s.ustec.map(p=>[p.id,p.side,p.lots]),[['2','SELL',0.05]]);
 assert.equal(s.otherCount,1);assert.equal(s.orderCount,1);assert.equal(s.equity,9.5);
 assert.throws(()=>T.parseSnapshot({account_state:{balance:'x'}}),/snapshot/);
});

test('volume rules follow min / max / step',()=>{
 const c={volumeMin:0.05,volumeMax:500,volumeStep:0.01};
 T.checkVolume(0.05,c);T.checkVolume(0.07,c);
 assert.throws(()=>T.checkVolume(0.04,c));assert.throws(()=>T.checkVolume(0.055,c));
 assert.equal(T.formatPrice(24999.5,2),'24999.50');
});

test('order sender refuses before any network call: live off, wrong instrument, too many lots, no stop',async()=>{
 const cfg={apiKey:'k',secret:'s',accountId:'123',gateway:'x'};
 const ok={instrument:'USTEC',side:'BUY',lots:0.1,stopLoss:24900,pointDigits:2,key:'nq-open-1-BUY'};
 delete process.env.NQ_LIVE_ENABLED;
 await assert.rejects(T.openMarket(cfg,ok),/not enabled/);
 await assert.rejects(T.closeUstecPosition(cfg,'1','nq-close-1'),/not enabled/);
 process.env.NQ_LIVE_ENABLED='true';
 try{
  await assert.rejects(T.openMarket(cfg,{...ok,instrument:'XAUUSD'}),/instrument not allowed/);
  await assert.rejects(T.openMarket(cfg,{...ok,lots:0.11}),/NQ_MAX_LOTS/);
  await assert.rejects(T.openMarket(cfg,{...ok,stopLoss:0}),/stop loss/);
  await assert.rejects(T.closeUstecPosition(cfg,'1; DROP','nq-close-1'),/invalid position id/);
  assert.equal(T.maxLots({NQ_MAX_LOTS:'99'}),T.HARD_MAX_LOTS);assert.equal(T.maxLots({}),0.1);
 }finally{delete process.env.NQ_LIVE_ENABLED;}
});

test('settings: live needs the server switch, EMA gap, stop distance and loss limit',()=>{
 const s=E.readSettings({});
 assert.deepEqual(E.missingFor('dry',s),['NQ_MIN_EMA_GAP']);
 assert.deepEqual(E.missingFor('live',s),['NQ_MIN_EMA_GAP','NQ_LIVE_ENABLED=true','NQ_STOP_POINTS','NQ_MAX_DAILY_LOSS']);
 const full=E.readSettings({NQ_MIN_EMA_GAP:'2',NQ_STOP_POINTS:'40',NQ_MAX_DAILY_LOSS:'50',NQ_LIVE_ENABLED:'true',NQ_LOTS:'5',NQ_MAX_LOTS:'0.05'});
 assert.deepEqual(E.missingFor('live',full),[]);assert.equal(full.lots,0.05);
 assert.deepEqual([s.lots,s.maxLots,s.maxSlots,s.maxTradesPerDay],[0.1,0.1,7,14]);
 assert.equal(E.readSettings({NQ_MAX_SLOTS:'99'}).maxSlots,E.HARD_MAX_SLOTS);assert.equal(E.readSettings({NQ_MAX_SLOTS:'3'}).maxSlots,3);
});

test('window: Mon-Fri 09:35-15:55 New York only',()=>{
 assert.equal(E.inWindow(NOW),true);
 assert.equal(E.inWindow(OUTSIDE),false);
 assert.equal(E.inWindow(Date.UTC(2026,11,12,16,0,0)),false); // Saturday
 assert.equal(E.inWindow(Date.UTC(2026,11,8,14,34,0)),false);assert.equal(E.inWindow(Date.UTC(2026,11,8,14,35,0)),true);
});

test('disarmed engine never touches the broker',async()=>{
 const b=fakeBroker();const d=await E.runCycle(setup('off',b));
 assert.equal(d.action,'IDLE');assert.deepEqual(b.calls,[]);
});

test('dry-run: records a simulated open, sends nothing, handles each bar once',async()=>{
 const b=fakeBroker(),deps=setup('dry',b);
 const d=await E.runCycle(deps);
 assert.equal(d.action,'OPEN');assert.match(d.reason,/SIMULATED/);assert.deepEqual(b.calls,[]);
 const again=await E.runCycle(deps);
 assert.equal(again.action,'WAIT');assert.match(again.reason,/Already handled/);
});

test('live: refused while the server switch / limits are missing',async()=>{
 const b=fakeBroker();
 const d=await E.runCycle(setup('live',b,{settings:{liveAllowed:false}}));
 assert.equal(d.action,'WAIT');assert.match(d.reason,/NQ_LIVE_ENABLED/);assert.deepEqual(b.calls,[]);
 const e=await E.runCycle(setup('live',fakeBroker(),{settings:{stopPoints:null}}));
 assert.match(e.reason,/NQ_STOP_POINTS/);
});

test('live: opens one 0.1-lot position with a stop below the bid and tracks ownership',async()=>{
 const b=fakeBroker(),deps=setup('live',b);
 const d=await E.runCycle(deps);
 assert.equal(d.action,'OPEN');assert.equal(d.ok,true);
 assert.equal(b.calls.length,1);const [,a]=b.calls[0];
 assert.deepEqual([a.side,a.lots,a.stopLoss,a.key],['BUY',0.1,24950,`nq-open-${NOW-420_000}-BUY`]);
 assert.deepEqual(await E.readOwned(deps.store),['901']);
 const next=await E.runCycle(deps);
 assert.equal(next.action,'WAIT');assert.deepEqual(names(b),['open']);
});

test('live SELL: stop is above the ask',async()=>{
 const b=fakeBroker(),deps=setup('live',b,{signal:signal('SELL')});
 await E.runCycle(deps);
 assert.equal(b.calls[0][1].stopLoss,25051);
});

test('flip: closes the opposite position, re-reads flat, then opens - in that order',async()=>{
 const b=fakeBroker([pos('50','SELL')]),deps=setup('live',b);
 await deps.store.write('nq-engine',{owned:['50'],handled:null});
 const d=await E.runCycle(deps);
 assert.deepEqual(names(b),['close','open']);
 assert.equal(b.calls[0][1],'50');assert.equal(d.action,'OPEN');
 assert.deepEqual(b.ustec.map(p=>p.side),['BUY']);
});

test('flip: an unconfirmed close blocks the new open',async()=>{
 const b=fakeBroker([pos('50','SELL')],{closeFails:true}),deps=setup('live',b);
 await deps.store.write('nq-engine',{owned:['50'],handled:null});
 const d=await E.runCycle(deps);
 assert.equal(d.ok,false);assert.match(d.reason,/needs attention/);
 assert.deepEqual(names(b),['close']);
});

test('a failed open is reported, the bar is not retried and nothing is tracked',async()=>{
 const b=fakeBroker([],{openFails:true}),deps=setup('live',b);
 const d=await E.runCycle(deps);
 assert.equal(d.ok,false);assert.match(d.reason,/EXECUTION_REJECTED/);
 const again=await E.runCycle(deps);
 assert.match(again.reason,/Already handled/);assert.deepEqual(names(b),['open']);
});

test('foreign USTEC positions and pending orders stop the engine; other instruments are ignored',async()=>{
 const f=fakeBroker([pos('77','BUY')]);
 const d=await E.runCycle(setup('live',f,{signal:signal('SELL')}));
 assert.match(d.reason,/not opened by this engine/);assert.deepEqual(f.calls,[]);
 const o=fakeBroker([],{orders:1});
 assert.match((await E.runCycle(setup('live',o))).reason,/pending USTEC order/);assert.deepEqual(o.calls,[]);
 const g=fakeBroker([],{other:12}); // the gold bot's XAUUSD positions
 assert.equal((await E.runCycle(setup('live',g))).action,'OPEN');assert.deepEqual(names(g),['open']);
});

test('stale or missing signal does nothing',async()=>{
 const b=fakeBroker();
 const d=await E.runCycle(setup('live',b,{signal:signal('BUY',{fresh:false,reason:'No fresh streamed Exness bid/ask'})}));
 assert.match(d.reason,/Stale data/);assert.deepEqual(b.calls,[]);
 assert.match((await E.runCycle(setup('live',b,{signal:signal('WAIT')}))).reason,/No signal/);
});

test('outside the window an engine-owned position is flattened (no overnight), a foreign one is left alone',async()=>{
 const b=fakeBroker([pos('50','BUY')]),deps=setup('live',b,{now:OUTSIDE});
 await deps.store.write('nq-engine',{owned:['50'],handled:null});
 const d=await E.runCycle(deps);
 assert.equal(d.action,'FLATTEN');assert.deepEqual(names(b),['close']);
 const f=fakeBroker([pos('77','BUY')]);
 assert.equal((await E.runCycle(setup('live',f,{now:OUTSIDE}))).action,'WAIT');assert.deepEqual(f.calls,[]);
 const dry=fakeBroker(),dd=setup('dry',dry,{now:OUTSIDE});
 await dd.store.write('nq-engine',{owned:[],handled:null,sim:{side:'BUY',n:2}});
 assert.equal((await E.runCycle(dd)).action,'SIM_FLATTEN');assert.deepEqual(dry.calls,[]);
});

test('daily loss limit disarms the engine before it can trade',async()=>{
 const b=fakeBroker([],{equity:3500}),deps=setup('live',b,{settings:{maxDailyLoss:20}});
 await E.runCycle(deps); // baseline taken, trade opened
 b.equity=3470;b.ustec=[];
 const d=await E.runCycle({...deps,signal:signal('SELL',{at:NOW-120_000})});
 assert.equal(d.action,'HALT');assert.equal(E.engine().mode,'off');
 assert.equal(names(b).filter(n=>n==='open').length,1);
});

test('daily trade cap',async()=>{
 const b=fakeBroker(),deps=setup('dry',b,{settings:{maxTradesPerDay:1}});
 assert.equal((await E.runCycle(deps)).action,'OPEN');
 const d=await E.runCycle({...deps,signal:signal('SELL',{at:NOW-120_000})});
 assert.match(d.reason,/trade limit/);
});

test('close now works when disarmed if live is enabled, simulates in dry-run, and never takes other instruments',async()=>{
 const b=fakeBroker([pos('50','BUY')],{other:9}),deps=setup('off',b);
 const d=await E.closeNow(deps);
 assert.equal(d.ok,true);assert.deepEqual(names(b),['close']);assert.equal(b.calls[0][1],'50');
 const b2=fakeBroker([pos('51','BUY')]);
 await E.closeNow(setup('dry',b2));assert.deepEqual(b2.calls,[]);
 const b3=fakeBroker([pos('52','BUY')]);
 await E.closeNow(setup('off',b3,{settings:{liveAllowed:false}}));assert.deepEqual(b3.calls,[]);
});

test('arm refuses live without confirmation inputs and the kill switch blocks arming',()=>{
 E.resetEngine();
 const deps={broker:fakeBroker(),settings:{...SETTINGS,liveAllowed:false},signal:signal('WAIT')};
 assert.equal(E.arm('live',deps).ok,false);
 assert.equal(E.arm('dry',{...deps,settings:SETTINGS},1e9).ok,true);
 E.kill();assert.equal(E.engine().mode,'off');
 assert.equal(E.arm('dry',{...deps,settings:SETTINGS},1e9).ok,false);
 E.resetEngine();
});

test('an account read failure becomes an error decision and sends nothing',async()=>{
 const b=fakeBroker();b.snapshot=async()=>{throw new Error('boom');};
 const d=await E.runCycle(setup('live',b));
 assert.equal(d.action,'ERROR');assert.deepEqual(b.calls,[]);
});

const barSignal=(i,direction='BUY')=>signal(direction,{at:NOW-420_000+i*300_000});
test('slots: one new 0.1-lot position per closed bar, up to 7, then the 8th bar waits',async()=>{
 const b=fakeBroker(),deps=setup('live',b);
 for(let i=0;i<7;i++){const d=await E.runCycle({...deps,signal:barSignal(i)});assert.equal(d.action,'OPEN',`bar ${i}`);assert.match(d.reason,new RegExp(`slot ${i+1}/7`));}
 assert.equal(b.ustec.length,7);assert.ok(b.calls.every(c=>c[1].lots===0.1));
 const full=await E.runCycle({...deps,signal:barSignal(7)});
 assert.equal(full.action,'WAIT');assert.match(full.reason,/All 7 slots in use/);assert.equal(b.ustec.length,7);
 // the same bar never opens two slots
 const b2=fakeBroker(),d2=setup('live',b2);
 await E.runCycle({...d2,signal:barSignal(0)});const again=await E.runCycle({...d2,signal:barSignal(0)});
 assert.match(again.reason,/Already handled/);assert.equal(b2.ustec.length,1);
});

test('slots: a flip closes every opposite position, confirms them gone, then opens one',async()=>{
 const b=fakeBroker([pos('50','SELL'),pos('51','SELL'),pos('52','SELL')]),deps=setup('live',b);
 await deps.store.write('nq-engine',{owned:['50','51','52'],handled:null});
 const d=await E.runCycle(deps);
 assert.deepEqual(names(b),['close','close','close','open']);assert.deepEqual(b.calls.slice(0,3).map(c=>c[1]),['50','51','52']);
 assert.equal(d.action,'OPEN');assert.match(d.reason,/slot 1\/7/);assert.deepEqual(b.ustec.map(p=>p.side),['BUY']);
});

test('slots: a close that is not confirmed stops the flip before any new open',async()=>{
 const b=fakeBroker([pos('50','SELL'),pos('51','SELL')]);
 let n=0;const orig=b.close;b.close=async(id,k)=>{n++;if(n===2){b.calls.push(['close',id,k]);return {ok:false,operationId:'2',status:'pending'};}return orig(id,k);};
 const deps=setup('live',b);await deps.store.write('nq-engine',{owned:['50','51'],handled:null});
 const d=await E.runCycle(deps);
 assert.equal(d.ok,false);assert.match(d.reason,/needs attention/);assert.deepEqual(names(b),['close','close']);
});

test('slots: dry-run keeps a virtual ladder (7 max), simulates flips and flattens it at the session end',async()=>{
 const b=fakeBroker(),deps=setup('dry',b);
 for(let i=0;i<7;i++)assert.equal((await E.runCycle({...deps,signal:barSignal(i)})).action,'OPEN');
 assert.deepEqual(await E.readSim(deps.store),{side:'BUY',n:7});
 assert.match((await E.runCycle({...deps,signal:barSignal(7)})).reason,/All 7 slots/);
 const flip=await E.runCycle({...deps,signal:barSignal(8,'SELL')});
 assert.match(flip.reason,/SELL.*slot 1\/7/);assert.deepEqual(await E.readSim(deps.store),{side:'SELL',n:1});
 const end=await E.runCycle({...deps,now:()=>OUTSIDE});
 assert.equal(end.action,'SIM_FLATTEN');assert.equal(await E.readSim(deps.store),null);assert.deepEqual(b.calls,[]);
});

test('slots: foreign USTEC positions still stop the ladder, other instruments never count as slots',async()=>{
 const b=fakeBroker([pos('77','BUY')],{other:7}); // 7 gold positions must not use up USTEC slots
 assert.match((await E.runCycle(setup('live',b))).reason,/not opened by this engine/);
 const g=fakeBroker([],{other:7});assert.equal((await E.runCycle(setup('live',g))).action,'OPEN');
});

test('operation errors: the readable reason wins over the numeric code',()=>{
 assert.equal(T.operationErrorCode({error_code:5001,error_message:'TRADING_RULE_VOLUME_TOO_SMALL'}),'TRADING_RULE_VOLUME_TOO_SMALL');
 assert.equal(T.operationErrorCode({error_code:5001}),'5001');
 assert.equal(T.operationErrorCode({error_code:'EXECUTION_REJECTED'}),'EXECUTION_REJECTED');
 assert.equal(T.operationErrorCode({}),undefined);
});

test('autopilot: arms by itself, respects admin disarm / kill switch, resumes the next New York day after a loss halt',async()=>{
 E.resetEngine();
 const deps={...setup('off',fakeBroker()),settings:SETTINGS};
 E.engine().mode='off';
 assert.match(E.superviseTick('live',deps),/Armed automatically \(live\)/);
 assert.equal(E.engine().mode,'live');
 assert.match(E.superviseTick('live',deps),/Running/);
 E.disarm();assert.match(E.superviseTick('live',deps),/paused/);assert.equal(E.engine().mode,'off');
 // an arm() call (admin re-arm) lifts the pause
 E.resetEngine();
 const e=E.engine();e.mode='off';e.haltDay='2026-12-08';
 assert.match(E.superviseTick('live',{...deps,now:()=>NOW}),/Halted for today/);
 assert.match(E.superviseTick('live',{...deps,now:()=>NOW+24*3600_000}),/Armed automatically/);
 E.kill();assert.match(E.superviseTick('live',deps),/Kill switch/);
 E.resetEngine();
 // blocked while required settings are missing
 const blocked=E.superviseTick('live',{...deps,settings:{...SETTINGS,liveAllowed:false}});
 assert.match(blocked,/Blocked: missing NQ_LIVE_ENABLED/);
 E.resetEngine();
});

test('autopilot: a daily-loss halt marks the day, then the supervisor stays off until tomorrow',async()=>{
 E.resetEngine();
 const b=fakeBroker([],{equity:3500}),deps=setup('live',b,{settings:{maxDailyLoss:20}});
 await E.runCycle(deps);b.equity=3470;b.ustec=[];
 const d=await E.runCycle({...deps,signal:signal('SELL',{at:NOW-120_000})});
 assert.equal(d.action,'HALT');
 assert.match(E.superviseTick('live',deps),/Halted for today/);
 assert.match(E.superviseTick('live',{...deps,now:()=>NOW+24*3600_000}),/Armed automatically/);
 E.resetEngine();
});

test('autopilot start-up is a no-op unless NQ_AUTOSTART is live or dry',async()=>{
 const L=await load('nq-live');
 assert.deepEqual(L.startAutopilot({}),{started:false,reason:'NQ_AUTOSTART is not set'});
 assert.equal(L.startAutopilot({NQ_AUTOSTART:'yes'}).started,false);
});

// ---------------------------------------------------------------- manual "Open trade" (opens the ladder only on click)
test('manual open: engine OFF opens exactly maxSlots positions, each with a stop, and adopts them',async()=>{
 const b=fakeBroker(),d=setup('off',b);
 const r=await E.openNow(d,'BUY');
 assert.equal(r.ok,true);assert.equal(r.action,'OPEN_MANUAL');
 assert.deepEqual(names(b),Array(7).fill('open'));
 for(const c of b.calls){assert.equal(c[1].side,'BUY');assert.equal(c[1].lots,0.1);assert.equal(c[1].stopLoss,24950);}
 assert.equal(new Set(b.calls.map(c=>c[1].key)).size,7,'distinct idempotency keys');
 assert.equal(E.engine().mode,'off','does not arm the engine');
 assert.equal((await E.readOwned(d.store)).length,7);
});
test('manual open SELL puts the stop above the ask',async()=>{
 const b=fakeBroker(),d=setup('off',b);await E.openNow(d,'SELL');
 assert.ok(b.calls.every(c=>c[1].side==='SELL'&&c[1].stopLoss===25051));
});
test('manual open only tops up to the slot limit, same side only',async()=>{
 const b=fakeBroker([pos('1','BUY'),pos('2','BUY')]),d=setup('off',b);await E.adoptPositions(d);
 const r=await E.openNow(d,'BUY');assert.equal(r.ok,true);assert.equal(names(b).length,5);
 const full=fakeBroker(Array.from({length:7},(_,i)=>pos(String(i+1),'BUY'))),d2=setup('off',full);await E.adoptPositions(d2);
 assert.equal((await E.openNow(d2,'BUY')).ok,false);assert.deepEqual(full.calls,[]);
 const opp=fakeBroker([pos('1','SELL')]),d3=setup('off',opp);await E.adoptPositions(d3);
 const x=await E.openNow(d3,'BUY');assert.equal(x.ok,false);assert.match(x.reason,/Opposite/);assert.deepEqual(opp.calls,[]);
});
test('manual open refuses (sending nothing) for: live disabled, no stop, kill switch, pending order, foreign position, no quote',async()=>{
 const cases=[
  ['live disabled',fakeBroker(),{settings:{liveAllowed:false}}],
  ['no stop',fakeBroker(),{settings:{stopPoints:null}}],
  ['pending order',fakeBroker([],{orders:1}),{}],
  ['foreign position',fakeBroker([pos('77','BUY')]),{}],
  ['no quote',fakeBroker(),{signal:signal('WAIT',{bid:null,ask:null,reason:'No fresh streamed Exness bid/ask'})}],
 ];
 for(const [name,b,o] of cases){const r=await E.openNow(setup('off',b,o),'BUY');assert.equal(r.ok,false,name);assert.deepEqual(b.calls,[],name);}
 const b=fakeBroker(),d=setup('off',b);E.engine().killed=true;assert.equal((await E.openNow(d,'BUY')).ok,false);assert.deepEqual(b.calls,[]);
 assert.equal((await E.openNow(setup('off',fakeBroker()),'HOLD')).ok,false);
});
test('manual open stops at the first failed order and reports it',async()=>{
 const b=fakeBroker([],{openFails:true}),d=setup('off',b);
 const r=await E.openNow(d,'BUY');assert.equal(r.ok,false);assert.equal(b.calls.length,1);assert.match(r.detail,/EXECUTION_REJECTED/);
});
test('a disarmed engine never opens on its own: cycles while OFF send nothing',async()=>{
 const b=fakeBroker(),d=setup('off',b);for(let i=0;i<3;i++)await E.runCycle(d);assert.deepEqual(b.calls,[]);
});
test('the control route requires the admin token and the OPEN confirmation for manual opening',async()=>{
 const {readFileSync}=await import('node:fs'),src=readFileSync('app/api/nq/control/route.ts','utf8');
 assert.match(src,/requireAdmin\(req\)/);assert.match(src,/confirm!=='OPEN'/);
});
