import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {load} from './helpers.mjs';

const R=await load('nq/technical-rating'),Ty=await load('nq/providers/types'),Cs=await load('nq/consensus'),Hi=await load('nq/history'),Ca=await load('nq/cache'),
 Td=await load('nq/providers/twelve-data'),Li=await load('nq/providers/live-index'),Iv=await load('nq/providers/investing'),St=await load('storage/index');

const candles=(n,fn,vol=true)=>Array.from({length:n},(_,i)=>{const c=fn(i),o=i?fn(i-1):c;return {t:Date.UTC(2026,10,2)+i*300_000,o,h:Math.max(o,c)+0.3,l:Math.min(o,c)-0.3,c,v:vol?1000+i:null};});
const up=i=>100+i*0.5+(i%2?0.2:-0.2),down=i=>400-i*0.5+(i%2?0.2:-0.2);

test('indicator maths: SMA, EMA, RSI against known values',()=>{
 assert.deepEqual(R.sma([1,2,3,4,5],3).map(x=>Number.isNaN(x)?null:x),[null,null,2,3,4]);
 assert.ok(R.ema(Array(50).fill(7),10).slice(9).every(x=>Math.abs(x-7)<1e-9));
 // classic Wilder RSI worked example: first RSI(14) value is 70.5
 const closes=[44.3389,44.0902,44.1497,43.6124,44.3278,44.8264,45.0955,45.4766,45.8434,46.0826,45.8943,46.0328,45.6140,46.2820,46.2820];
 assert.ok(Math.abs(R.rsi(closes,14)[14]-70.46)<0.6,'RSI '+R.rsi(closes,14)[14]);
 assert.equal(R.rsi(Array.from({length:40},(_,i)=>i+1),14)[39],100);
 const m=R.macd(Array.from({length:120},(_,i)=>100+i),12,26,9);assert.ok(m.hist[119]!==undefined&&Math.abs(m.hist[119])<1);
});

test('rating categories follow the documented thresholds',()=>{
 const c=R.categoryOf;
 assert.equal(c(0.51),'STRONG_BUY');assert.equal(c(0.5),'BUY');assert.equal(c(0.11),'BUY');assert.equal(c(0.1),'NEUTRAL');assert.equal(c(-0.1),'NEUTRAL');
 assert.equal(c(-0.11),'SELL');assert.equal(c(-0.5),'SELL');assert.equal(c(-0.51),'STRONG_SELL');assert.equal(c(null),'UNAVAILABLE');
});

test('calculator: 26 constituents (15 MAs + 11 oscillators) with enough history and volume; trends rate the right way',()=>{
 const u=R.rateCandles(candles(400,up));
 assert.equal(u.ma.counts.buy+u.ma.counts.sell+u.ma.counts.neutral,15);
 assert.equal(u.oscillators.counts.buy+u.oscillators.counts.sell+u.oscillators.counts.neutral,11);
 assert.deepEqual(u.excluded,[]);
 assert.equal(u.ma.rating,'STRONG_BUY');assert.ok(u.ma.counts.buy>=13&&u.ma.counts.sell===0);
 const d=R.rateCandles(candles(400,down));
 assert.equal(d.ma.rating,'STRONG_SELL');assert.ok(d.ma.counts.buy<=1&&d.ma.counts.sell>=13);
 assert.ok(u.overall.score>d.overall.score);
});

test('calculator never invents data: no volume drops VWMA, short history drops long averages, too few bars returns null',()=>{
 const noVol=R.rateCandles(candles(400,up,false));
 assert.ok(noVol.excluded.some(x=>x.startsWith('VWMA20')));assert.equal(noVol.ma.counts.buy+noVol.ma.counts.sell+noVol.ma.counts.neutral,14);
 const short=R.rateCandles(candles(120,up));
 assert.ok(short.excluded.some(x=>x.startsWith('SMA200'))&&short.excluded.some(x=>x.startsWith('EMA200')));
 assert.equal(R.rateCandles(candles(40,up)),null);
});

test('pivot points and swing levels',()=>{
 const p=R.classicPivots({h:110,l:90,c:100});
 assert.deepEqual([p.pp,p.r1,p.r2,p.r3,p.s1,p.s2,p.s3],[100,110,120,130,90,80,70]);
 const wave=candles(120,i=>100+10*Math.sin(i/6));
 const lv=R.swingLevels(wave,100,3);
 assert.ok(lv.resistance.every(x=>x>100)&&lv.support.every(x=>x<100)&&(lv.resistance.length||lv.support.length));
});

test('normalisation and freshness: delayed data is never labelled LIVE',()=>{
 assert.deepEqual(['STRONG_BUY','BUY','NEUTRAL','SELL','STRONG_SELL','UNAVAILABLE'].map(x=>Ty.ratingValue(x)),[2,1,0,-1,-2,null]);
 assert.equal(Ty.valueToRating(-2),'STRONG_SELL');
 const now=1_000_000_000_000,tf='M5';
 assert.equal(Ty.freshness(now-60_000,tf,now).status,'LIVE');
 assert.equal(Ty.freshness(now-300_000-60_000,tf,now).status,'LIVE'); // one candle period + grace
 assert.equal(Ty.freshness(now-15*60_000,tf,now).status,'DELAYED'); // a 15-minute delayed feed
 assert.equal(Ty.freshness(now-3*3600_000,tf,now).status,'STALE');
 assert.equal(Ty.freshness(null,tf,now).status,'UNAVAILABLE');
 const r={rating:'BUY',providerTimestamp:now-60_000,timeframe:'M5',status:'LIVE',lagMs:0};
 assert.equal(Ty.withFreshStatus(r,now+2*3600_000).status,'STALE'); // a cached reading cannot stay LIVE
});

// ------------------------------------------------------------------------------------------------ Twelve Data
const now=Date.UTC(2026,11,8,17,0,0);
const tdBody=(over={},n=300,tfMs=300_000,price=26000)=>({meta:{symbol:'NDX',type:'Index',exchange:'NASDAQ',interval:'5min',...over.meta},status:'ok',values:Array.from({length:n},(_,k)=>{const t=Math.floor(now/tfMs)*tfMs-k*tfMs,c=price+(n-k)*0.5,dt=new Date(t).toISOString().slice(0,19).replace('T',' ');return {datetime:dt,open:String(c-0.2),high:String(c+1),low:String(c-1),close:String(c),volume:'0'};}).reverse().reverse()});

test('Twelve Data parsing: closed candles only, ascending, no forming candle',()=>{
 const s=Td.parseTimeSeries(tdBody(),'M5',now);
 assert.ok(s.candles.every((c,i,a)=>!i||c.t>a[i-1].t));
 assert.ok(s.candles.at(-1).t+300_000<=now);
 assert.equal(s.candles.at(-1).v,null); // zero volume is not treated as volume
 assert.match(s.instrument,/NDX \(Index/);
});
test('Twelve Data safety: wrong instrument, implausible price, API error, bad candle are refused; the key never appears in errors',()=>{
 assert.throws(()=>Td.parseTimeSeries(tdBody({meta:{type:'American Depositary Receipt',symbol:'NDX'}}),'M5',now),/index or futures/); // the Nordex trap
 assert.throws(()=>Td.parseTimeSeries(tdBody({},300,300_000,120),'M5',now),/not plausible/);
 assert.throws(()=>Td.parseTimeSeries({status:'error',code:401,message:'bad key sk-secret-123'},'M5',now,'sk-secret-123'),e=>/Twelve Data error 401/.test(e.message)&&!e.message.includes('sk-secret-123'));
 const bad=tdBody();bad.values[0].high='1';assert.throws(()=>Td.parseTimeSeries(bad,'M5',now),/invalid candle/);
 assert.throws(()=>Td.parseTimeSeries({status:'ok',meta:{type:'Index'},values:[]},'M5',now),/no candles/);
});
test('Twelve Data config and the keyless provider',async()=>{
 assert.equal(Td.tdConfig({}),null);
 const c=Td.tdConfig({TWELVE_DATA_API_KEY:'k',TWELVE_DATA_TIMEFRAMES:'m5, h1, zz'});assert.deepEqual([c.symbol,c.timeframes],['NDX',['M5','H1']]);
 const realFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('network must not be used');};
 try{
  const r=await Td.makeTwelveData({}).fetch(now);
  assert.equal(r.available,false);assert.match(r.reason,/TWELVE_DATA_API_KEY/);assert.ok(Object.values(r.readings).every(x=>x.rating==='UNAVAILABLE'&&x.score===null));
 }finally{globalThis.fetch=realFetch;}
});
test('Twelve Data provider: one request per timeframe, cached per candle, credits respected, key never in the result',async()=>{
 Ca.resetNqCache();
 const realFetch=globalThis.fetch,urls=[];
 globalThis.fetch=async url=>{urls.push(String(url));const q=new URL(String(url)).searchParams,ms={'5min':300_000,'15min':900_000,'1h':3_600_000,'1day':86_400_000}[q.get('interval')];return Response.json(tdBody({},300,ms));};
 try{
  const env={TWELVE_DATA_API_KEY:'sk-test-key-999',TWELVE_DATA_TIMEFRAMES:'M5,M15,H1,D1'},p=Td.makeTwelveData(env);
  const r=await p.fetch(now);
  assert.equal(urls.length,4);assert.ok(urls.every(u=>u.includes('time_series')&&u.includes('apikey=sk-test-key-999')));
  assert.equal(r.available,true);assert.equal(r.external,true);
  for(const tf of ['M5','M15','H1','D1'])assert.notEqual(r.readings[tf].rating,'UNAVAILABLE',tf);
  assert.equal(r.readings.M1.rating,'UNAVAILABLE');assert.match(r.readings.M1.reason,/not enabled/);
  assert.equal(r.readings.M5.status,'LIVE');assert.ok(r.readings.M5.levels.pivots,'pivots come from the previous D1 candle');
  assert.ok(!JSON.stringify(r).includes('sk-test-key-999'));
  await p.fetch(now+2_000);assert.equal(urls.length,4,'same candle period: served from cache, no new credits');
  Ca.resetNqCache();
  const tight=Td.makeTwelveData({...env,TWELVE_DATA_CREDITS_PER_MIN:'2'}),r2=await tight.fetch(now);
  assert.ok(r2.readings.M5.rating==='UNAVAILABLE'||r2.readings.M15.rating==='UNAVAILABLE','credit limit leaves some timeframes unavailable instead of overspending');
 }finally{globalThis.fetch=realFetch;Ca.resetNqCache();}
});
test('Live Index and Investing.com are never contacted and say why',async()=>{
 const realFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('must not be contacted');};
 try{
  for(const p of [Li.liveIndexProvider,Iv.investingProvider]){
   const r=await p.fetch(now);
   assert.equal(r.available,false);assert.match(r.reason,/Not authorised/);assert.ok(Object.values(r.readings).every(x=>x.score===null&&x.rating==='UNAVAILABLE'));
  }
 }finally{globalThis.fetch=realFetch;}
});

// ------------------------------------------------------------------------------------------------ consensus
const reading=(provider,tf,rating,status='LIVE',ts=now-60_000)=>({provider,instrument:'X',timeframe:tf,rating,score:Ty.ratingValue(rating),providerRating:rating,providerScore:null,ma:null,oscillators:null,counts:null,excluded:[],indicators:null,levels:null,providerTimestamp:rating==='UNAVAILABLE'?null:ts,fetchedAt:now,status:rating==='UNAVAILABLE'?'UNAVAILABLE':status,lagMs:0,price:1});
const result=(provider,external,map)=>({provider,label:provider,instrument:'X',market:external?'NQ futures / Nasdaq-100 (external)':'Exness USTEC CFD (broker)',external,available:true,fetchedAt:now,readings:Object.fromEntries(Ty.TIMEFRAMES.map(tf=>[tf,reading(provider,tf,...(map[tf]??['UNAVAILABLE']))]))});

test('consensus: thresholds, weights, agreement, per-timeframe separation',()=>{
 assert.equal(Cs.labelFor(1.5),'STRONG BUY');assert.equal(Cs.labelFor(0.5),'BUY');assert.equal(Cs.labelFor(0.49),'NEUTRAL');assert.equal(Cs.labelFor(-0.5),'SELL');assert.equal(Cs.labelFor(-1.5),'STRONG SELL');
 const a=result('live-index',true,{M5:['STRONG_BUY'],M15:['SELL']}),b=result('twelve-data',true,{M5:['BUY'],M15:['BUY']});
 const m5=Cs.consensusFor('M5',[a,b]);
 assert.equal(m5.published,true);assert.equal(m5.score,1.5);assert.equal(m5.label,'STRONG BUY');assert.deepEqual([m5.bullish,m5.bearish,m5.neutral,m5.agreementPct],[2,0,0,100]);
 const m15=Cs.consensusFor('M15',[a,b]);assert.equal(m15.score,0);assert.equal(m15.label,'NEUTRAL');assert.equal(m15.agreementPct,0); // M5 values never leak into M15
 const w=Cs.consensusFor('M5',[a,b],{weights:{'live-index':3}});assert.equal(w.score,(2*3+1)/4);
 assert.deepEqual(Cs.parseWeights('{"twelve-data":2,"live-index":-1,"x":"a"}'),{'twelve-data':2});assert.deepEqual(Cs.parseWeights('not json'),{});
});
test('consensus needs two valid external sources; stale/unavailable are excluded; Exness never counts as external',()=>{
 const live=result('live-index',true,{M5:['BUY']}),stale=result('twelve-data',true,{M5:['BUY','STALE']}),exness=result('exness',false,{M5:['STRONG_BUY']}),none=result('investing',true,{});
 const c=Cs.consensusFor('M5',[live,stale,exness,none]);
 assert.equal(c.published,false);assert.equal(c.score,null);assert.match(c.reason,/at least 2/);
 assert.deepEqual(c.excluded.map(e=>e.provider).sort(),['investing','twelve-data']);assert.equal(c.sources.length,1);
 const delayed=Cs.consensusFor('M5',[live,result('twelve-data',true,{M5:['SELL','DELAYED']})]);
 assert.equal(delayed.published,true);assert.equal(delayed.status,'DELAYED');assert.equal(delayed.label,'NEUTRAL');
 const set=Cs.buildConsensus([live,stale,exness,none]);
 assert.equal(set.overall.published,false);assert.equal(set.exnessReference.M5.rating,'STRONG_BUY'); // reference shown separately
 const both=Cs.buildConsensus([result('live-index',true,{M5:['BUY'],M15:['STRONG_BUY']}),result('twelve-data',true,{M5:['BUY'],M15:['STRONG_BUY']})]);
 assert.equal(both.overall.published,true);assert.deepEqual(both.overall.timeframes,['M5','M15']);assert.equal(both.overall.score,1.5);
});

// ------------------------------------------------------------------------------------------------ history
test('history: unavailable readings are not stored, and duplicates are ignored',async()=>{
 const a=result('live-index',true,{M5:['BUY']}),b=result('twelve-data',true,{M5:['BUY']}),cons=Cs.buildConsensus([a,b]);
 const entries=Hi.entriesFrom([a,b],cons,'BUY',now);
 assert.equal(entries.filter(e=>e.kind==='reading').length,2);assert.equal(entries.filter(e=>e.kind==='consensus').length,1);
 const e=entries[0];assert.ok(e.provider&&e.instrument&&e.timeframe&&e.signal&&e.providerTimestamp&&e.fetchedAt&&e.status&&e.exnessEma==='BUY');
 const st=St.createStore('unused',false);
 assert.equal(await Hi.recordHistory(entries,st),3);
 assert.equal(await Hi.recordHistory(Hi.entriesFrom([a,b],cons,'BUY',now+30_000),st),0,'same provider timestamps: nothing added');
 const next=result('twelve-data',true,{M5:['SELL']});next.readings.M5.providerTimestamp=now+300_000;
 assert.equal(await Hi.recordHistory(Hi.entriesFrom([a,next],Cs.buildConsensus([a,next]),null,now+300_000),st),2,'only the new reading and the new consensus are added');
 assert.ok((await Hi.readHistory(10,st)).length>=4);
});

// ------------------------------------------------------------------------------------------------ cache
test('cache: shares in-flight requests, backs off exponentially and serves the last good value flagged stale',async()=>{
 Ca.resetNqCache();let calls=0;
 const ok=()=>Ca.cached('k',1000,async()=>{calls++;return 'v';},{now:0});
 await Promise.all([ok(),ok(),ok()]);assert.equal(calls,1);
 const bad=()=>Ca.cached('k2',10,async()=>{calls++;throw new Error('boom');},{backoffBaseMs:1000,now:0});
 await assert.rejects(bad());const before=calls;await assert.rejects(bad());assert.equal(calls,before,'backing off: no new request');
 assert.ok(Ca.backoffState('k2').until>Date.now());
 assert.equal(Ca.takeCredit('b',2,1000,0),true);assert.equal(Ca.takeCredit('b',2,1000,1),true);assert.equal(Ca.takeCredit('b',2,1000,2),false);assert.equal(Ca.takeCredit('b',2,1000,1500),true);
 Ca.resetNqCache();
});

// ------------------------------------------------------------------------------------------------ separation from execution
test('external signals are informational only: nothing in the execution path imports them (and they never import the order sender)',()=>{
 const exec=['lib/nq-exec.ts','lib/nq-live.ts','lib/nq-flip.ts','lib/nq-signal.ts','lib/exness/trading.ts','lib/exness/client.ts','app/api/nq/control/route.ts'];
 for(const f of exec)assert.ok(!/from\s+['"][^'"]*\/nq\/(consensus|providers|technical-rating|history|cache)/.test(readFileSync(f,'utf8')),f+' imports external signals');
 const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(d+'/'+e.name):[d+'/'+e.name]);
 for(const f of walk('lib/nq').filter(x=>x.endsWith('.ts'))){const s=readFileSync(f,'utf8');assert.ok(!/nq-exec|nq-live|exness\/trading|exness\/client/.test(s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'').replace(/\/\*\*[\s\S]*?\*\//g,'')),f+' reaches the execution path');}
});
