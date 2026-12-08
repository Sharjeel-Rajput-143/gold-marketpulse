import WebSocket from 'ws';
import {loadPrivateKey,signedHeaders} from './signing';
import {ExnessError,accessPoint,exnessConfig,assertExnessHost} from './client';
import {EXNESS_BASES,instrumentFor,markFailure,markOk,type ExnessBase} from './market';

/**
 * Live Exness bid/ask ticks over the official WebSocket (server-side only: the handshake is signed with the API key, which never reaches a
 * browser). One shared connection serves every visitor. It starts on first use, reconnects with back-off, and closes itself after 2 idle
 * minutes. Exness may throttle ticks to one per 500 ms per instrument. Where a long-lived process is not available (serverless hosting) the
 * quote logic falls back to REST candles.
 */
export type Tick={bid:number;ask:number;time:number;receivedAt:number};
/** {instrument, bid, ask, timestamp} → Tick, or null for anything else (acknowledgements, errors). */
export function parseTick(raw:string,now=Date.now()):{instrument:string;tick:Tick}|null{
 let m:{instrument?:unknown;bid?:unknown;ask?:unknown;timestamp?:unknown};
 try{m=JSON.parse(raw);}catch{return null;}
 const bid=Number(m.bid),ask=Number(m.ask),t=Date.parse(String(m.timestamp));
 if(typeof m.instrument!=='string'||!Number.isFinite(bid)||!Number.isFinite(ask)||bid<=0||ask<bid||!Number.isFinite(t))return null; // ask below bid = corrupt
 return {instrument:m.instrument,tick:{bid,ask,time:t,receivedAt:now}};
}

type Feed={ws:WebSocket|null;state:'idle'|'connecting'|'open'|'backoff';ticks:Map<string,Tick>;names:Map<string,ExnessBase>;lastTouch:number;attempt:number;timer:NodeJS.Timeout|null;idle:NodeJS.Timeout|null;lastError:string;connectedAt:number};
const g=globalThis as unknown as {__exnessFeed?:Feed};
const feed:Feed=g.__exnessFeed??={ws:null,state:'idle',ticks:new Map(),names:new Map(),lastTouch:0,attempt:0,timer:null,idle:null,lastError:'',connectedAt:0};
const IDLE_MS=120_000;

function stop(){
 if(feed.timer){clearTimeout(feed.timer);feed.timer=null;}
 if(feed.idle){clearInterval(feed.idle);feed.idle=null;}
 const w=feed.ws;feed.ws=null;feed.state='idle';
 if(w){w.removeAllListeners();w.on('error',()=>{});try{w.close();}catch{/* already closed */}}
}
function schedule(){
 if(feed.state==='idle')return;
 feed.state='backoff';feed.attempt++;
 const wait=Math.min(30_000,2000*2**Math.min(feed.attempt-1,4)); // 2s, 4s, 8s, 16s, 30s: stay clear of the server's strike limit
 feed.timer=setTimeout(()=>{void connect();},wait);feed.timer.unref?.();
}
async function connect(){
 const cfg=exnessConfig();if(!cfg){feed.lastError='not configured';return stop();}
 if(Date.now()-feed.lastTouch>IDLE_MS)return stop();
 feed.state='connecting';
 try{
  const host=new URL(await accessPoint(cfg)).host,path=`/v1/server-events/accounts/${cfg.accountId}/ws/ticks`;
  assertExnessHost('https://'+host);
  const names=new Map<string,ExnessBase>();
  for(const b of EXNESS_BASES){try{names.set(await instrumentFor(b,cfg),b);}catch{/* instrument not on this account */}}
  if(!names.size)throw new ExnessError('instruments',null,'MARKET_INSTRUMENT_NOT_FOUND','No supported instrument on this account');
  feed.names=names;
  // the handshake is signed as a GET for the exact path; the server requires its own subprotocol
  const ws=new WebSocket('wss://'+host+path,['exness-ws-protocol'],{headers:signedHeaders({apiKey:cfg.apiKey,key:loadPrivateKey(cfg.secret),method:'GET',pathWithQuery:path}),handshakeTimeout:10_000});
  feed.ws=ws;
  ws.on('open',()=>{
   feed.state='open';feed.connectedAt=Date.now();
   ws.send(JSON.stringify({id:'marketpulse-ticks-'+Date.now(),subscribe:{event:'ticks',instruments:[...names.keys()]}}));
  });
  ws.on('message',d=>{
   const p=parseTick(String(d));
   if(p){const base=feed.names.get(p.instrument);if(base){feed.ticks.set(base,p.tick);feed.attempt=0;markOk();}}
  });
  ws.on('unexpected-response',(_q,r)=>{feed.lastError=`handshake HTTP ${r.statusCode}`;});
  ws.on('error',e=>{feed.lastError=String(e.message||'socket error').slice(0,80);});
  ws.on('close',()=>{if(feed.ws===ws){feed.ws=null;if(feed.lastError.startsWith('handshake HTTP 401'))markFailure(new ExnessError('stream',401,'AUTH_INVALID_SIGNATURE'));schedule();}});
 }catch(e){feed.lastError=e instanceof ExnessError?(e.code??e.message):'connect failed';schedule();}
}
/** Marks the feed as wanted (starting it if needed). Returns the newest tick for a base, or null if none yet. */
export function latestTick(base:ExnessBase):Tick|null{
 feed.lastTouch=Date.now();
 // EXNESS_DISABLE_STREAM=true turns the WebSocket off (e.g. serverless hosting); prices then come from REST candles
 if(feed.state==='idle'&&exnessConfig()&&process.env.EXNESS_DISABLE_STREAM!=='true'){
  feed.attempt=0;void connect();
  feed.idle??=setInterval(()=>{if(Date.now()-feed.lastTouch>IDLE_MS)stop();},30_000);
  feed.idle.unref?.();
 }
 return feed.ticks.get(base)??null;
}
export const feedStatus=()=>({state:feed.state,instruments:[...feed.names.values()],ticks:Object.fromEntries([...feed.ticks].map(([b,t])=>[b,{ageMs:Date.now()-t.receivedAt}])),lastError:feed.lastError||null,connectedSince:feed.state==='open'?new Date(feed.connectedAt).toISOString():null});
export const stopFeed=stop;
