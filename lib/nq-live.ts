import {ExnessError,exnessConfig,type ExnessConfig} from './exness/client';
import {getExnessBars} from './exness/market';
import {exnessQuote} from './exness/quotes';
import {checkVolume,closeUstecPosition,openMarket,readConditions,readSnapshot,tradeInstrument} from './exness/trading';
import {nqSignal} from './nq-signal';
import {engine,readSettings,superviseTick,type Broker,type Deps,type SignalView} from './nq-exec';
import {store} from './storage';

/** Wires the NQ engine to the real Exness account. Server-side only. */
export function exnessBroker(cfg:ExnessConfig):Broker{
 let digits:{v:number;at:number}|undefined;
 return {
  snapshot:()=>readSnapshot(cfg),
  async pointDigits(){
   if(digits&&Date.now()-digits.at<3600_000)return digits.v;
   const c=await readConditions(cfg);digits={v:c.pointDigits,at:Date.now()};return c.pointDigits;
  },
  async open(a){
   const c=await readConditions(cfg);
   if(c.tradeMode!=='enabled')throw new ExnessError('order',null,'MARKET_TRADE_DISABLED','Instrument trading is not enabled');
   checkVolume(a.lots,c);
   return openMarket(cfg,{instrument:tradeInstrument(),side:a.side,lots:a.lots,stopLoss:a.stopLoss,pointDigits:a.pointDigits,key:a.key});
  },
  close:(id,key)=>closeUstecPosition(cfg,id,key),
 };
}

/** EMA signal from closed Exness USTEC 5-minute bars, valid only with a live streamed bid and ask no older than 15 s. */
export async function liveSignal(gap:number|null,now=Date.now()):Promise<SignalView>{
 const wait=(reason:string,extra:Partial<SignalView>={}):SignalView=>({direction:'WAIT',reason,at:null,bid:null,ask:null,fresh:false,...extra});
 let bars;try{bars=(await getExnessBars('USTEC','M5')).bars.filter(b=>b.closed).map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close}));}catch{return wait('Exness candles unavailable');}
 let q;try{q=await exnessQuote('USTEC');}catch{return wait('Exness quote unavailable');}
 if(q.stale||q.via!=='stream'||q.ask===null||q.ageMs>15_000)return wait('No fresh streamed Exness bid/ask');
 const sig=nqSignal(bars,gap,now);
 const fresh=sig.at!==null&&now-sig.at<=600_000&&now-sig.at>=300_000;
 return {direction:sig.direction as SignalView['direction'],reason:sig.reason,at:sig.at,bid:q.bid,ask:q.ask,fresh};
}

/** Real dependencies for the engine, or null when the Exness server configuration is missing. */
export function liveDeps():Deps|null{
 const cfg=exnessConfig();if(!cfg)return null;
 const settings=readSettings();
 return {broker:exnessBroker(cfg),settings,signal:()=>liveSignal(settings.gap)};
}

/**
 * Autopilot: with NQ_AUTOSTART=live|dry the server arms the engine by itself (after every start, and on each new New York day following a
 * daily-loss halt) and keeps it running - no menu clicks. An admin disarm or the kill switch pauses it. Live autopilot additionally needs
 * NQ_LIVE_ENABLED=true, the stop/loss limits, and persistent storage (LOCAL_JSON_WRITE=true) so open positions stay tracked across restarts.
 */
export function startAutopilot(env:Record<string,string|undefined>=process.env):{started:boolean;reason:string}{
 const want=env.NQ_AUTOSTART;
 if(want!=='live'&&want!=='dry')return {started:false,reason:'NQ_AUTOSTART is not set'};
 const G=globalThis as unknown as {__nqAutopilot?:ReturnType<typeof setInterval>};
 if(G.__nqAutopilot)return {started:true,reason:'already running'};
 const tick=()=>{
  const e=engine(),deps=liveDeps();
  if(!deps){e.autopilot={mode:want,status:'Exness server configuration missing'};return;}
  if(want==='live'&&store().mode!=='local-json'){e.autopilot={mode:want,status:'Live autopilot needs persistent storage (LOCAL_JSON_WRITE=true)'};return;}
  try{e.autopilot={mode:want,status:superviseTick(want,deps)};}catch{e.autopilot={mode:want,status:'Supervisor error'};}
 };
 setTimeout(tick,3000).unref?.();
 G.__nqAutopilot=setInterval(tick,60_000);G.__nqAutopilot.unref?.();
 return {started:true,reason:'started'};
}
