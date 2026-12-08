import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {generateKeyPairSync,verify} from 'node:crypto';
import {load} from './helpers.mjs';
const SIG=await load('exness/signing'),CL=await load('exness/client'),MK=await load('exness/market'),TK=await load('exness/ticks'),QT=await load('exness/quotes'),PR=await load('prices');

// a throwaway Ed25519 key in Exness's 128-hex format (32-byte seed + 32-byte public half)
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const seed=privateKey.export({format:'der',type:'pkcs8'}).subarray(-32),pub=publicKey.export({format:'der',type:'spki'}).subarray(-32);
const SECRET=seed.toString('hex')+pub.toString('hex');
const ENV={EXNESS_LIVE_API_KEY:'exnsk-test',EXNESS_LIVE_API_SECRET:SECRET,EXNESS_LIVE_ACCOUNT_ID:'123456',EXNESS_GATEWAY_URL:'https://gw.exness-api.com'};

// ---------------------------------------------------------------- signing
test('signing: the signature verifies with the public key and signs the exact method, path and empty-body hash',()=>{
 const key=SIG.loadPrivateKey(SECRET),path='/v1/market-data/accounts/123456/candles?instrument=XAUUSD&timeframe=M1&from=2026-12-08T10%3A00%3A00Z&count=-5';
 const h=SIG.signedHeaders({apiKey:'exnsk-test',key,method:'GET',pathWithQuery:path,timestamp:1773656070123});
 const payload=Buffer.from(h['EXN-DATA'],'base64url'),p=JSON.parse(payload.toString());
 assert.equal(p.method,'GET');assert.equal(p.path,path);assert.equal(p.api_key,'exnsk-test');assert.equal(p.timestamp,1773656070123);assert.equal(p.sign_version,1);
 assert.equal(p.body_hash,'47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU'); // sha256("") base64url
 assert.equal(verify(null,payload,publicKey,Buffer.from(h['EXN-SIGN'],'base64url')),true);
 assert.equal(h['EXN-SIGN-VERSION'],'1');assert.equal(h['EXN-API-KEY'],'exnsk-test');
});
test('signing: a wrong public half, a non-Ed25519 key and a bad path are all refused',()=>{
 assert.throws(()=>SIG.loadPrivateKey(seed.toString('hex')+'00'.repeat(32)),/public half/);
 const rsa=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'});
 assert.throws(()=>SIG.loadPrivateKey(rsa),/Ed25519/);
 assert.throws(()=>SIG.signedHeaders({apiKey:'k',key:SIG.loadPrivateKey(SECRET),method:'GET',pathWithQuery:'v1/x'}),/start with/);
 const pem=privateKey.export({format:'pem',type:'pkcs8'});assert.ok(SIG.loadPrivateKey(pem));
});

// ---------------------------------------------------------------- read-only guarantee
test('client allows only read-only configuration / market-data GET paths, and only for the configured account',()=>{
 const ok=p=>CL.isReadOnlyPath(p,'123456'),a='/v1/configuration/accounts/123456';
 assert.ok(ok('/v1/trading/access-point?account_id=123456'));assert.ok(ok(a+'/account'));assert.ok(ok(a+'/instruments'));assert.ok(ok(a+'/limits'));
 assert.ok(ok(a+'/instruments/XAUUSD/conditions'));assert.ok(ok('/v1/trading/accounts/123456/snapshot'));assert.ok(ok('/v1/trading/accounts/123456/operations/42'));assert.ok(ok('/v1/market-data/accounts/123456/candles?instrument=XAUUSD&timeframe=M1'));
 for(const bad of ['/v1/trading/accounts/123456/orders','/v1/trading/accounts/123456/positions','/v1/trading/accounts/123456/positions/9','/v1/trading/accounts/123456/snapshot?x=1','/v1/trading/accounts/999/snapshot','/v1/trading/accounts/123456/operations/9?x=1','/v1/trading/accounts/123456/operations/abc',
  '/v1/history/accounts/123456/deals','/v1/server-events/accounts/123456/ws/events','/v1/configuration/accounts/999/account','/v1/market-data/accounts/999/candles?x=1',
  '/v1/trading/access-point?account_id=999',a+'/account?x=1',a+'/instruments/../orders/conditions','/v1/configuration/accounts/123456/../orders'])assert.equal(ok(bad),false,bad);
 assert.equal(CL.isReadOnlyPath('/v1/configuration/accounts/12 34/account','12 34'),false);
});
test('only lib/exness/trading.ts can send an order, and it can only open/close positions',()=>{
 for(const f of readdirSync('lib/exness')){
  const src=readFileSync('lib/exness/'+f,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  assert.ok(!/\/orders/.test(src),f+' references the orders endpoints (pending/SLTP/modify are never used)');
  if(f==='trading.ts'){
   assert.ok(!/['"](PUT|PATCH)['"]/.test(src),'trading.ts uses PUT/PATCH');
   assert.deepEqual([...new Set([...src.matchAll(/['"](POST|DELETE)['"]/g)].map(m=>m[1]))].sort(),['DELETE','POST']);
   continue;
  }
  assert.ok(!/method:\s*['"](POST|PUT|PATCH|DELETE)/i.test(src),f+' uses a write method');
  assert.ok(!/\/positions/.test(src),f+' references the positions endpoint');
 }
});
test('the order sender is imported only by the NQ wiring, the owner state route and the visitor desk',()=>{
 const found=[];
 const walk=d=>{for(const f of readdirSync(d,{withFileTypes:true})){if(['node_modules','.next','.test-build','.git'].includes(f.name))continue;const p=d+'/'+f.name;if(f.isDirectory())walk(p);else if(/\.(ts|tsx)$/.test(f.name)&&/from\s+['"][^'"]*exness\/trading['"]|import\(['"][^'"]*exness\/trading['"]\)/.test(readFileSync(p,'utf8')))found.push(p);}};
 walk('lib');walk('app');
 assert.deepEqual(found.sort(),['app/api/nq/state/route.ts','lib/nq-live.ts','lib/nq-visitor.ts']);
});
test('host allowlist: https exness hosts only, no credentials or ports',()=>{
 assert.equal(CL.assertExnessHost('https://ap-1.exness.com').hostname,'ap-1.exness.com');assert.equal(CL.assertExnessHost('gw.exness-api.com').protocol,'https:');
 for(const bad of ['http://ap.exness.com','https://evil.com','https://exness.com.evil.com','https://u:p@ap.exness.com','https://ap.exness.com:8443','https://notexness.com'])assert.throws(()=>CL.assertExnessHost(bad),/not allowed|Invalid/,bad);
});
test('config: all four variables are required and missing ones are named without values',()=>{
 assert.equal(CL.exnessConfig({}),null);assert.deepEqual(CL.missingConfig({EXNESS_LIVE_API_KEY:'x'}),['EXNESS_LIVE_API_SECRET','EXNESS_LIVE_ACCOUNT_ID','EXNESS_GATEWAY_URL']);
 const c=CL.exnessConfig(ENV);assert.equal(c.accountId,'123456');assert.equal(CL.exnessConfig({...ENV,EXNESS_LIVE_ACCOUNT_ID:'  '}),null);
});

// ---------------------------------------------------------------- candles / instruments / ticks
const NOW=Date.parse('2026-12-08T14:32:28Z');
test('candles: bid rows become bars: ascending, de-duplicated, volume empty, forming bar open',()=>{
 const json={candles:[{time:'2026-12-08T14:32:00+00:00',open:2,high:3,low:1,close:2.5,volume:99},{time:'2026-12-08T14:31:00+00:00',open:1,high:2,low:1,close:2,volume:5},{time:'2026-12-08T14:31:00+00:00',open:1,high:2.5,low:0.9,close:2.2,volume:6}]};
 const b=MK.parseCandles(json,'M1',NOW);
 assert.deepEqual(b.map(x=>[x.timestamp,x.closed]),[[Date.parse('2026-12-08T14:31:00Z'),true],[Date.parse('2026-12-08T14:32:00Z'),false]]);
 assert.equal(b[0].high,2.5);assert.ok(b.every(x=>x.volume===null));
});
test('candles: price_type=both uses the bid side; malformed data is rejected',()=>{
 const b=MK.parseCandles({candles:[{time:'2026-12-08T14:00:00+00:00',bid:{open:10,high:12,low:9,close:11},ask:{open:10.2,high:12.2,low:9.2,close:11.2},volume:1}]},'H1',NOW);
 assert.deepEqual([b[0].open,b[0].close],[10,11]);
 assert.throws(()=>MK.parseCandles({},'M1',NOW),/No candles/);
 assert.throws(()=>MK.parseCandles({candles:[{time:'nope',open:1,high:1,low:1,close:1}]},'M1',NOW),/time/);
 assert.throws(()=>MK.parseCandles({candles:[{time:'2026-12-08T14:00:00Z',open:1,high:'x',low:1,close:1}]},'M1',NOW),/Invalid/);
 assert.throws(()=>MK.parseCandles({candles:[{time:'2026-12-08T14:00:00Z',open:0,high:1,low:0,close:1}]},'M1',NOW),/Invalid/);
});
test('weekly candles keep Exness native Sunday opens and the closed flag follows the week length',()=>{
 const b=MK.parseCandles({candles:[{time:'2026-11-29T00:00:00+00:00',open:1,high:2,low:1,close:2},{time:'2026-12-06T00:00:00+00:00',open:2,high:3,low:2,close:3}]},'W1',NOW);
 assert.deepEqual(b.map(x=>x.closed),[true,false]);assert.equal(new Date(b[0].timestamp).getUTCDay(),0);
});
test('instrument resolution: exact name, suffix variant, env override, or none',()=>{
 const names=['BTCUSD','BTCUSDT','XAUUSDm','XAGUSD','EURUSD'];
 assert.equal(MK.resolveInstrument('BTCUSD',names),'BTCUSD');assert.equal(MK.resolveInstrument('XAUUSD',names),'XAUUSDm');assert.equal(MK.resolveInstrument('XAGUSD',names),'XAGUSD');
 assert.equal(MK.resolveInstrument('XAUUSD',['XAUUSD','XAUUSDm'],'XAUUSDm'),'XAUUSDm');assert.equal(MK.resolveInstrument('XAUUSD',['XAUUSDTOOLONG']),null);assert.equal(MK.resolveInstrument('XAUUSD',['EURUSD']),null);
});
test('ticks: valid tick parsed; acknowledgements, junk and crossed quotes ignored',()=>{
 const t=TK.parseTick('{"instrument":"XAUUSD","bid":3785.068,"ask":3785.268,"timestamp":"2026-12-08T14:33:31.647Z"}',NOW);
 assert.equal(t.instrument,'XAUUSD');assert.equal(t.tick.bid,3785.068);assert.equal(t.tick.time,Date.parse('2026-12-08T14:33:31.647Z'));
 assert.equal(TK.parseTick('{"id":"x","code":200}'),null);assert.equal(TK.parseTick('not json'),null);
 assert.equal(TK.parseTick('{"instrument":"X","bid":2,"ask":1,"timestamp":"2026-12-08T14:33:31Z"}'),null);assert.equal(TK.parseTick('{"instrument":"X","bid":-1,"ask":1,"timestamp":"2026-12-08T14:33:31Z"}'),null);
});
test('quote choice: fresh tick, then 1-second candle, then last 1-minute candle; stale and spread flags',()=>{
 const tick={bid:100,ask:100.2,time:NOW-300,receivedAt:NOW-300};
 let q=QT.pickQuote('XAUUSD',{tick,s1:{time:NOW-1000,close:99},m1:{time:NOW-60000,close:98}},NOW);assert.equal(q.via,'stream');assert.equal(q.bid,100);assert.equal(q.spread,0.2);assert.equal(q.stale,false);
 q=QT.pickQuote('XAUUSD',{tick:{...tick,receivedAt:NOW-60000},s1:{time:NOW-2000,close:99},m1:null},NOW);assert.equal(q.via,'1-second candle');assert.equal(q.ask,null);assert.equal(q.spread,null);
 q=QT.pickQuote('XAUUSD',{tick:null,s1:null,m1:{time:NOW-3600000,close:98}},NOW);assert.equal(q.via,'1-minute candle');assert.equal(q.stale,true);
 assert.equal(QT.pickQuote('XAUUSD',{tick:null,s1:null,m1:null},NOW),null);
});
test('24h change is measured on Exness H1 bars and is null when there is no old-enough bar',()=>{
 const H=3600000,bars=Array.from({length:30},(_,i)=>({timestamp:NOW-(30-i)*H,open:100,high:101,low:99,close:100+i,volume:null,closed:true}));
 const v=MK.change24h(bars,130,NOW);assert.ok(v>0&&v<60,String(v));assert.equal(MK.change24h(bars.slice(-5),130,NOW),null);
});
test('health: an auth failure cools Exness down for 10 minutes, a network failure for 30 seconds; reasons carry no secrets',()=>{
 Object.assign(process.env,ENV);MK.resetHealth();assert.equal(MK.exnessUsable(),true);
 MK.markFailure(new CL.ExnessError('discovery',401,'AUTH_INVALID_SIGNATURE'),NOW);assert.equal(MK.exnessUsable(NOW+60_000),false);assert.equal(MK.exnessUsable(NOW+601_000),true);
 assert.match(MK.exnessHealth().reason,/AUTH_INVALID_SIGNATURE \(HTTP 401\)/);
 MK.resetHealth();MK.markFailure(new CL.ExnessError('candles',null,'NETWORK'),NOW);assert.equal(MK.exnessUsable(NOW+31_000),true);assert.equal(MK.exnessUsable(NOW+10_000),false);
 const dump=JSON.stringify(MK.exnessHealth())+MK.unavailableReason();for(const v of Object.values(ENV))assert.ok(!dump.includes(v));
 MK.resetHealth();for(const k of Object.keys(ENV))delete process.env[k];assert.equal(MK.exnessUsable(),false);assert.match(MK.unavailableReason(),/not configured/);
});

// ---------------------------------------------------------------- price chain with the network stubbed
const realFetch=globalThis.fetch;
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json'}});
function stub(routes){globalThis.fetch=async(url,init)=>{const u=String(url);for(const [m,fn] of routes)if(u.includes(m))return fn(u,init);return json({error:'unrouted '+u},500);};}
const PUBLIC=[
 ['api.kraken.com/0/public/Ticker',()=>json({error:[],result:{XXBTZUSD:{c:['60485.6','1'],o:'60000'}}})],
 ['data-api.binance.vision/api/v3/ticker/24hr',()=>json([{symbol:'BTCUSDT',lastPrice:'60543.56',priceChangePercent:'1.5'},{symbol:'PAXGUSDT',lastPrice:'3609.41',priceChangePercent:'0.4'}])],
 ['api.gold-api.com',()=>json({price:3614.81,updatedAt:new Date().toISOString()})],
];
after(()=>{globalThis.fetch=realFetch;TK.stopFeed();});
test('prices: without Exness configured, public sources are used and labelled as a fallback with the reason',async()=>{
 for(const k of Object.keys(ENV))delete process.env[k];MK.resetHealth();MK.resetMarketCache();QT.resetQuoteCache();stub(PUBLIC);
 const r=await PR.livePrices();
 assert.match(r.prices.BTC.source,/Kraken BTC\/USD \(fallback\)/);assert.match(r.prices.BTC.fallbackFrom,/not configured/);assert.match(r.prices.BTC.note,/Not an Exness price/);
 assert.match(r.prices.GOLD.source,/Gold API XAU\/USD spot \(fallback\)/);assert.ok(r.prices.GOLD.fallbackFrom);
});
test('prices: a rejected Exness key falls back, says why, and does not retry in a loop',async()=>{
 Object.assign(process.env,ENV,{EXNESS_DISABLE_STREAM:'true'});MK.resetHealth();MK.resetMarketCache();QT.resetQuoteCache();CL.resetAccessPoint();let exnessCalls=0;
 stub([['gw.exness-api.com',()=>{exnessCalls++;return json({code:1001},401);}],...PUBLIC]);
 const r=await PR.livePrices();
 assert.match(r.prices.BTC.fallbackFrom,/AUTH_INVALID_SIGNATURE/);assert.match(r.prices.BTC.source,/fallback/);
 const before=exnessCalls;await PR.livePrices();await PR.livePrices();assert.equal(exnessCalls,before,'cool-down: no further Exness calls');
 assert.ok(!JSON.stringify(r).includes(SECRET)&&!JSON.stringify(r).includes('exnsk-test'),'credentials never reach a response');
});
test('prices: with a working Exness connection, Exness is the price source with real bid/ask context and public sources are not used',async()=>{
 Object.assign(process.env,ENV,{EXNESS_DISABLE_STREAM:'true'});MK.resetHealth();MK.resetMarketCache();QT.resetQuoteCache();CL.resetAccessPoint();
 const t=new Date(Date.now()-1000).toISOString().replace(/\.\d+Z$/,'Z');let publicCalls=0;
 const bars=Array.from({length:40},(_,i)=>({time:new Date(Date.now()-(40-i)*3600000).toISOString(),open:47000,high:47100,low:46900,close:47000+i*10,volume:1}));
 stub([
  ['/v1/trading/access-point',()=>json({access_point:'ap-test.exness-api.com'})],
  ['/instruments',()=>json({instruments:['BTCUSD','XAUUSD','XAGUSD']})],
  ['timeframe=S1',()=>json({candles:[{time:t,open:47380,high:47390,low:47370,close:47385.5,volume:7}]})],
  ['timeframe=H1',()=>json({candles:bars})],
  ['kraken',()=>{publicCalls++;return json({});}],['binance',()=>{publicCalls++;return json({});}],['gold-api',()=>{publicCalls++;return json({});}],
 ]);
 const r=await PR.livePrices();
 assert.equal(r.prices.BTC.price,47385.5);assert.match(r.prices.BTC.source,/^Exness BTCUSD \(bid, 1-second candle\)$/);assert.equal(r.prices.BTC.fallbackFrom,undefined);
 assert.ok(r.prices.BTC.changePct24h>0);assert.equal(r.prices.GOLD.source.startsWith('Exness XAUUSD'),true);assert.equal(publicCalls,0,'no public source is consulted when Exness works');
});
test('strategy candles: Exness first with the Exness label; fallback label when Exness is down',async()=>{
 const DATA=await load('strategies/data');
 const rows=Array.from({length:60},(_,i)=>({time:new Date(Date.UTC(2026,11,8,10,0)+i*60000).toISOString(),open:3780,high:3781,low:3779,close:3780.5,volume:3}));
 Object.assign(process.env,ENV,{EXNESS_DISABLE_STREAM:'true'});MK.resetHealth();MK.resetMarketCache();QT.resetQuoteCache();CL.resetAccessPoint();
 stub([['/v1/trading/access-point',()=>json({access_point:'ap-test.exness-api.com'})],['/instruments',()=>json({instruments:['XAUUSD','BTCUSD']})],['timeframe=M5',()=>json({candles:rows})]]);
 const ok=await DATA.getCandles('GOLD','M5');
 assert.equal(ok.source,'Exness XAUUSD (bid candles)');assert.equal(ok.volume,'none');assert.ok(ok.bars.every(b=>b.volume===null));assert.equal(ok.needsBasis,undefined);assert.match(ok.note,/BID candles/);
 for(const k of Object.keys(ENV))delete process.env[k];MK.resetHealth();MK.resetMarketCache();
 stub([['data-api.binance.vision/api/v3/klines',()=>json([[Date.now()-600000,'3600','3601','3599','3600.5','10',Date.now()-540001,'0',1,'0','0','0']])],...PUBLIC]);
 const fb=await DATA.getCandles('GOLD','M15');
 assert.match(fb.source,/FALLBACK: Exness unavailable \(Exness is not configured\)/);assert.match(fb.note,/Not Exness data/);
});
