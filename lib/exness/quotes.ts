import {exnessConfig,exnessGet,ExnessError,shared} from './client';
import {BASE_FOR_ASSET,getExnessBars,instrumentFor,exnessUsable,unavailableReason,change24h,type ExnessBase} from './market';
import {latestTick,type Tick} from './ticks';
import {TF_MS} from '../strategies/types';

/** The newest Exness price for an instrument, and where it came from. Bid = what the Exness Terminal charts. */
export type ExnessQuote={base:ExnessBase;bid:number;ask:number|null;spread:number|null;at:number;ageMs:number;via:'stream'|'1-second candle'|'1-minute candle';/** no new quote for 2+ minutes (market closed or feed idle) */stale:boolean};
const FRESH_TICK_MS=15_000,STALE_MS=120_000;

/** Pure selection order: live tick, else 1-second candle, else the last 1-minute candle; the age decides `stale`. */
export function pickQuote(base:ExnessBase,o:{tick:Tick|null;s1:{time:number;close:number}|null;m1:{time:number;close:number}|null},now=Date.now()):ExnessQuote|null{
 const mk=(bid:number,ask:number|null,at:number,via:ExnessQuote['via']):ExnessQuote=>({base,bid,ask,spread:ask===null?null:+(ask-bid).toFixed(6),at,ageMs:Math.max(0,now-at),via,stale:now-at>STALE_MS});
 if(o.tick&&now-o.tick.receivedAt<=FRESH_TICK_MS)return mk(o.tick.bid,o.tick.ask,o.tick.time,'stream');
 if(o.s1&&now-o.s1.time<=30_000+TF_MS.M1/2)return mk(o.s1.close,null,o.s1.time,'1-second candle');
 if(o.m1)return mk(o.m1.close,null,o.m1.time+TF_MS.M1,'1-minute candle'); // the minute's last known bid; time = when that minute ended
 return null;
}
const s1Cache=shared('s1',()=>new Map<ExnessBase,{at:number;v:{time:number;close:number}|null}>()),s1Pending=shared('s1Pending',()=>new Map<ExnessBase,Promise<{time:number;close:number}|null>>());
async function s1(base:ExnessBase){
 const hit=s1Cache.get(base);if(hit&&Date.now()-hit.at<3000)return hit.v;
 let p=s1Pending.get(base);
 if(!p){
  p=(async()=>{
   const cfg=exnessConfig();if(!cfg)return null;
   try{
    const ins=await instrumentFor(base,cfg),now=new Date().toISOString().replace(/\.\d+Z$/,'Z');
    const j=await exnessGet(cfg,`/v1/market-data/accounts/${cfg.accountId}/candles?instrument=${encodeURIComponent(ins)}&timeframe=S1&from=${encodeURIComponent(now)}&count=-1`,'candles') as {candles?:{time?:string;close?:unknown}[]};
    const c=j.candles?.at(-1),close=Number(c?.close),time=Date.parse(String(c?.time));
    return c&&Number.isFinite(close)&&Number.isFinite(time)?{time,close}:null;
   }catch{return null;} // closed market / no S1 history: the M1 candle is the next choice
  })().then(v=>{s1Cache.set(base,{at:Date.now(),v});return v;}).finally(()=>s1Pending.delete(base));
  s1Pending.set(base,p);
 }
 return p;
}
/** Throws when Exness cannot be used at all, so the caller can fall back to another source and say why. */
export async function exnessQuote(base:ExnessBase):Promise<ExnessQuote>{
 if(!exnessUsable())throw new ExnessError('config',null,undefined,unavailableReason());
 const tick=latestTick(base);
 let q=tick?pickQuote(base,{tick,s1:null,m1:null}):null;
 if(q)return q;
 const sec=await s1(base);
 q=pickQuote(base,{tick,s1:sec,m1:null});
 if(q)return q;
 const b=(await getExnessBars(base,'M1')).bars.at(-1); // a failure here keeps its own reason (e.g. AUTH_INVALID_SIGNATURE) for the caller's label
 if(b)return pickQuote(base,{tick,s1:sec,m1:{time:b.timestamp,close:b.close}})!;
 throw new ExnessError('quote',null,'MARKET_NO_QUOTES','No Exness quote available');
}
export async function exnessChange24h(base:ExnessBase,price:number){
 try{return change24h((await getExnessBars(base,'H1')).bars,price);}catch{return null;}
}
export {BASE_FOR_ASSET};
export const resetQuoteCache=()=>{s1Cache.clear();};
