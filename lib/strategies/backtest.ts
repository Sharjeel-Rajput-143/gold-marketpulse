import {indFor,outcome} from './engine';
import {classifyRegime} from './regime';
import {MIN_SAMPLE} from './forwardtest';
import {TF_MS,type Bar,type EvalCtx,type StrategyDef,type TF} from './types';

export type BtTrade={time:number;direction:'BULLISH'|'BEARISH';entry:number;stop:number;target:number;result:'tp'|'sl'|'exit'|'open';exitIndex:number;r:number;rNet:number;holdBars:number;session:string;regime:string};
export type BtStats={signals:number;closed:number;wins:number;losses:number;open:number;winRate:number|null;avgR:number|null;expectancy:number|null;netExpectancy:number|null;profitFactor:number|null;maxDrawdownR:number|null;avgHoldBars:number|null;sufficient:boolean};
export type Backtest={
 strategyId:string;strategyVersion:string;asset:string;tf:TF;variant:'fixed-target'|'trailing-exit';
 period:{from:number|null;to:number|null;candles:number};costAtr:number;
 overall:BtStats;inSample:BtStats;outOfSample:BtStats;byDirection:Record<string,BtStats>;bySession:Record<string,BtStats>;byRegime:Record<string,BtStats>;
 validation:'UNTESTED'|'BACKTESTED';notes:string[];
};
/** UTC-hour buckets: a rough proxy for trading sessions (they are not exact exchange hours). */
export const sessionOf=(ms:number)=>{const h=new Date(ms).getUTCHours();return h<7?'Asia (00–07 UTC)':h<13?'London (07–13 UTC)':h<21?'New York (13–21 UTC)':'Late (21–24 UTC)';};

const r2=(x:number)=>+x.toFixed(2);
export function statsOf(trades:BtTrade[]):BtStats{
 const closed=trades.filter(t=>t.result!=='open'),wins=closed.filter(t=>t.rNet>0).length,sufficient=closed.length>=MIN_SAMPLE;
 const sum=(f:(t:BtTrade)=>number)=>closed.reduce((a,t)=>a+f(t),0),avg=(f:(t:BtTrade)=>number)=>closed.length?r2(sum(f)/closed.length):null;
 const gain=closed.filter(t=>t.rNet>0).reduce((a,t)=>a+t.rNet,0),loss=-closed.filter(t=>t.rNet<=0).reduce((a,t)=>a+t.rNet,0);
 let peak=0,eq=0,dd=0;for(const t of [...closed].sort((a,b)=>a.exitIndex-b.exitIndex)){eq+=t.rNet;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);}
 return {signals:trades.length,closed:closed.length,wins,losses:closed.length-wins,open:trades.length-closed.length,
  winRate:sufficient?+(100*wins/closed.length).toFixed(1):null,avgR:avg(t=>t.r),expectancy:avg(t=>t.r),netExpectancy:avg(t=>t.rNet),
  profitFactor:closed.length&&loss>0?r2(gain/loss):null,maxDrawdownR:closed.length?r2(dd):null,avgHoldBars:avg(t=>t.holdBars),sufficient};
}
const groupBy=(ts:BtTrade[],k:(t:BtTrade)=>string)=>{const m=new Map<string,BtTrade[]>();for(const t of ts){const g=m.get(k(t));g?g.push(t):m.set(k(t),[t]);}return Object.fromEntries([...m].map(([a,b])=>[a,statsOf(b)]));};

/**
 * Replays a strategy over the supplied completed candles. Signals come from the live (non-repainting) engine, so a backtest
 * and a live evaluation can never disagree about whether a signal existed. Fills are assumed at the signal candle's close
 * (optimistic), TP and SL in the same candle count as a loss, and a SIMULATED cost (a fraction of ATR) is deducted to give a
 * cost-adjusted result. The cost is an assumption, not the real Exness spread.
 *
 * `variant: 'trailing-exit'` closes the trade when the strategy's own exit rule fires (Supertrend flip, Donchian exit
 * channel) instead of at a fixed target, so the two exit styles can be compared separately.
 */
export function backtest(def:StrategyDef,ctx:EvalCtx,o:{costAtr?:number;variant?:Backtest['variant'];oosShare?:number}={}):Backtest{
 const bars=ctx.bars,variant=o.variant??'fixed-target',costAtr=o.costAtr??Number(ctx.params.costAtr??0.1);
 const base:Omit<Backtest,'overall'|'inSample'|'outOfSample'|'byDirection'|'bySession'|'byRegime'|'notes'|'validation'>={strategyId:def.id,strategyVersion:def.version,asset:ctx.asset,tf:ctx.tf,variant,period:{from:bars[0]?.timestamp??null,to:bars.length?bars[bars.length-1].timestamp+TF_MS[ctx.tf]:null,candles:bars.length},costAtr};
 const empty=statsOf([]);
 const res=def.evaluate?.({...ctx,fullHistory:true});
 if(!res||res.status==='insufficient-data'||res.status==='disabled')return {...base,overall:empty,inSample:empty,outOfSample:empty,byDirection:{},bySession:{},byRegime:{},validation:'UNTESTED',notes:[res?.note??'Strategy cannot run on this data.']};
 const a=indFor(bars).atr(14),exitRule=variant==='trailing-exit'?def.exit?.(ctx):undefined;
 const trades:BtTrade[]=[];
 for(const h of res.history){
  const i=bars.findIndex(b=>b.timestamp===h.time);if(i<0)continue;
  const dir=h.direction==='BULLISH'?1:-1,risk=Math.abs(h.entry-h.stopLoss);if(!(risk>0))continue;
  const costR=(costAtr*(a[i]??0))/risk;
  let result:BtTrade['result']='open',exitIndex=bars.length-1,r=0;
  if(exitRule){
   for(let j=i+1;j<bars.length;j++){
    const stopHit=dir>0?bars[j].low<=h.stopLoss:bars[j].high>=h.stopLoss;
    if(stopHit){result='sl';exitIndex=j;r=-1;break;}
    if(dir>0?exitRule.long(j):exitRule.short(j)){result='exit';exitIndex=j;r=dir*(bars[j].close-h.entry)/risk;break;}
   }
  }else{
   const out=outcome(bars,i,h.direction,h.stopLoss,h.takeProfit1);
   result=out.result;exitIndex=out.index;r=result==='tp'?Math.abs(h.takeProfit1-h.entry)/risk:result==='sl'?-1:0;
  }
  trades.push({time:h.time,direction:h.direction,entry:h.entry,stop:h.stopLoss,target:h.takeProfit1,result,exitIndex,r:r2(r),rNet:result==='open'?0:r2(r-costR),holdBars:exitIndex-i,session:sessionOf(h.time),regime:'n/a'});
 }
 // regime at the moment of each signal, from candles that existed then (capped: classification re-computes indicators)
 for(const t of trades.slice(-150)){const i=bars.findIndex(b=>b.timestamp===t.time);if(i>=80)t.regime=classifyRegime(bars.slice(0,i+1)).regime;}
 const k=Math.floor(trades.length*(o.oosShare===undefined?0.7:1-o.oosShare)),ins=trades.slice(0,k),oos=trades.slice(k);
 const notes=[
  `Replayed on ${bars.length} loaded completed candles only (${new Date(base.period.from??0).toISOString().slice(0,10)} to ${new Date(base.period.to??0).toISOString().slice(0,10)}). Longer history needs a data archive, which is not loaded here.`,
  'Fills are assumed at the signal candle close (optimistic). TP and SL inside one candle count as a loss.',
  `Costs: a simulated ${costAtr} ATR per trade is deducted for the cost-adjusted figures. It is an assumption, not the real Exness spread. Commissions, slippage and execution delay are not modelled.`,
  'Out-of-sample = the most recent 30% of signals, never used to choose parameters here. Parameters have not been optimised.',
  'Sessions are UTC-hour buckets (approximate). News-condition splits are not available. False-breakout rate is not computed.',
  statsOf(trades).sufficient?'Sample size is above the 30-trade minimum for reporting a win rate, but still small for any statistical conclusion.':`Fewer than ${MIN_SAMPLE} closed trades: a win rate is withheld because it would be misleading.`,
 ];
 return {...base,overall:statsOf(trades),inSample:statsOf(ins),outOfSample:statsOf(oos),byDirection:groupBy(trades,t=>t.direction==='BULLISH'?'Bullish':'Bearish'),bySession:groupBy(trades,t=>t.session),byRegime:groupBy(trades,t=>t.regime),validation:trades.length?'BACKTESTED':'UNTESTED',notes};
}
void (null as unknown as Bar);
