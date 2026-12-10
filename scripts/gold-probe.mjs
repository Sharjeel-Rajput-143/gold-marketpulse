// Read-only: measures how soon Exness serves each newly closed XAUUSD candle, and request latency. Usage: node scripts/gold-probe.mjs <minutes>
import {appendFileSync,readFileSync} from 'node:fs';
import {load} from '../tests/helpers.mjs';
for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m)process.env[m[1]]??=m[2].trim().replace(/^["']|["']$/g,'');}
const C=await load('exness/client'),M=await load('exness/market');
const cfg=C.exnessConfig(),ins=await M.instrumentFor('XAUUSD',cfg),out='data/gold-scalper.json.probe.jsonl';
const TF={M1:60000,M5:300000,M15:900000},GAP=1200,sleep=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
const iso=t=>new Date(t).toISOString().replace(/\.\d+Z$/,'Z');
async function candles(tf){
 const t0=Date.now();
 const j=await C.exnessGet(cfg,`/v1/market-data/accounts/${cfg.accountId}/candles?instrument=${ins}&timeframe=${tf}&from=${encodeURIComponent(iso(t0))}&count=-3`,'candles');
 return {bars:M.parseCandles(j,tf),ms:Date.now()-t0};
}
const end=Date.now()+Number(process.argv[2]??12)*60000;
while(Date.now()<end){
 const T=Math.ceil((Date.now()+500)/60000)*60000;
 await sleep(T-Date.now()+200);
 const waiting=Object.keys(TF).filter(tf=>T%TF[tf]===0),seen={},tries={};
 while(waiting.length&&Date.now()-T<45000){
  const tf=waiting.shift(),started=Date.now();
  try{
   const {bars,ms}=await candles(tf);tries[tf]=(tries[tf]??0)+1;
   const next=bars.some(b=>b.timestamp>=T),prev=bars.find(b=>b.timestamp===T-TF[tf]);
   appendFileSync(out,JSON.stringify({kind:'request',tf,boundary:T,afterMs:Date.now()-T,latencyMs:ms,nextBar:next,closedBar:!!prev})+'\n');
   if(next&&prev)seen[tf]={afterMs:Date.now()-T,ohlc:[prev.open,prev.high,prev.low,prev.close]};else waiting.push(tf);
  }catch(e){appendFileSync(out,JSON.stringify({kind:'error',tf,boundary:T,code:e.code??e.stage??'error'})+'\n');waiting.push(tf);}
  await sleep(GAP-(Date.now()-started));
 }
 // did the closed candle change after it first appeared?
 await sleep(T+50000-Date.now());
 for(const tf of Object.keys(seen)){
  try{const {bars}=await candles(tf),p=bars.find(b=>b.timestamp===T-TF[tf]);
   appendFileSync(out,JSON.stringify({kind:'boundary',tf,boundary:T,availableAfterMs:seen[tf].afterMs,requests:tries[tf],revisedLater:!!p&&JSON.stringify([p.open,p.high,p.low,p.close])!==JSON.stringify(seen[tf].ohlc)})+'\n');}catch{/* next boundary */}
  await sleep(GAP);
 }
 for(const tf of waiting)appendFileSync(out,JSON.stringify({kind:'boundary',tf,boundary:T,availableAfterMs:null,requests:tries[tf]??0})+'\n');
}
console.log('probe finished');
