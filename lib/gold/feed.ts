import {coversClose,getExnessBars} from '../exness/market';
import {latestTick} from '../exness/ticks';
import {analyzeGold} from './analysis';
import {pressure,type Quote,type Signal} from './scalper';
import type {FrameNote} from './decisions';

export const FRAMES=['M1','M5','M15'] as const;
/** The longest one engine cycle waits for candles. A slower request carries on and is picked up by a later cycle. */
export const CANDLE_WAIT_MS=2500;
/** DATA_PENDING: the M1 candle (by close time) that cannot be judged yet, and the timeframes still missing. */
export type Pending={candle:number;missing:string[]};
export type ScalperFeed={signal:(Signal&{frames?:FrameNote[];pending?:Pending})|null;quote:Quote|null;symbol?:string;live:false};

const within=<T>(p:Promise<T>,ms:number)=>new Promise<T|null>(done=>{
 const t=setTimeout(()=>done(null),ms);
 p.then(v=>{clearTimeout(t);done(v);},()=>{clearTimeout(t);done(null);});
});
/** The streamed price on its own: it does not depend on candle requests or on their error cool-down. */
function liveQuote(now:number):Quote|null{
 const t=latestTick('XAUUSD');
 return t&&now-t.receivedAt<=15000&&now-t.time<=10000&&t.time<=now+1000?{bid:t.bid,ask:t.ask,at:t.time}:null;
}
/** Read-only market inputs for the paper scalper: closed candles and a fresh streamed quote. Never places orders. */
export async function scalperFeed(waitMs=CANDLE_WAIT_MS):Promise<ScalperFeed>{
 try{
  latestTick('XAUUSD'); // start the stream before waiting for candles
  const closedThrough=Math.floor(Date.now()/60000)*60000;
  const sets=await Promise.all(FRAMES.map(tf=>within(getExnessBars('XAUUSD',tf,{closedThrough}),waitMs)));
  const now=Date.now(),quote=liveQuote(now),candle=Math.floor(now/60000)*60000; // read after the wait, so both are current
  const [a,b,c]=FRAMES.map((tf,i)=>analyzeGold(sets[i]?.bars??[],tf,now));
  const frames=[a,b,c].map(x=>({tf:x.tf,bias:x.bias,reason:x.reason,buyVotes:x.votes.filter(v=>v.direction==='BUY').length,sellVotes:x.votes.filter(v=>v.direction==='SELL').length}));
  const buyer=sets[0]?pressure(sets[0].bars,now):null,symbol=sets[0]?.instrument;
  const missing=FRAMES.filter((_,i)=>{const s=sets[i];return !s||!coversClose(s,candle);});
  // closedAt 0 is never "fresh" to the engine, so a pending candle is not used up and can still be judged when its data arrives.
  if(missing.length)return {signal:{frames,direction:'WAIT',closedAt:0,buyer,reason:`DATA_PENDING: waiting for the closed ${missing.join(', ')} candle`,pending:{candle,missing}},quote,symbol,live:false};
  const direction=a.status==='RECENT'&&b.status==='RECENT'&&c.status==='RECENT'&&a.bias===b.bias&&a.bias===c.bias?a.bias:'WAIT';
  return {signal:{frames,direction:direction as Signal['direction'],closedAt:a.closedAt??0,buyer,reason:direction==='WAIT'?'Timeframes or anti-trap filters not aligned':a.reason},quote,symbol,live:false};
 }catch{return {signal:null,quote:null,live:false};}
}
