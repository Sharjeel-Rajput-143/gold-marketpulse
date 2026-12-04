import {outcome} from './engine';
import type {Bar,Params,StrategyResult,TF} from './types';

export type PaperSignal={key:string;strategyId:string;version:string;asset:'BTC'|'GOLD';tf:TF;direction:'BULLISH'|'BEARISH';signalTime:number;entry:number;stopLoss:number;takeProfit1:number;takeProfit2:number|null;
 params:Params;observedAt:number;/** seen more than 2 candles after it formed (nobody was watching) */observedLate:boolean;outcome:'open'|'tp'|'sl'|'expired';closedAt:number|null;r:number|null;dataSource:string};
export type Stats={closed:number;wins:number;losses:number;expired:number;open:number;avgR:number|null;expectancy:number|null;winRate:number|null;from:number|null;to:number|null;sufficient:boolean;note:string};
export const MIN_SAMPLE=30;
export const signalKey=(id:string,version:string,asset:string,tf:string,time:number)=>`${id}|${version}|${asset}|${tf}|${time}`;

/** Creates a record the FIRST time a confirmed signal is seen. Existing records are never rewritten, so history cannot change afterwards. */
export function recordNew(existing:PaperSignal[],r:StrategyResult,m:{strategyId:string;version:string;asset:'BTC'|'GOLD';tf:TF;params:Params;dataSource:string;tfMs:number},now:number):PaperSignal[]{
 if(!r.signalTime||!r.levels||(r.direction!=='BULLISH'&&r.direction!=='BEARISH'))return existing;
 if(!['confirmed','active-paper-signal','tp-reached','sl-reached'].includes(r.status))return existing;
 const key=signalKey(m.strategyId,m.version,m.asset,m.tf,r.signalTime);
 if(existing.some(s=>s.key===key))return existing;
 const rec:PaperSignal={key,strategyId:m.strategyId,version:m.version,asset:m.asset,tf:m.tf,direction:r.direction,signalTime:r.signalTime,entry:r.levels.entry,stopLoss:r.levels.stopLoss,takeProfit1:r.levels.takeProfit1,takeProfit2:r.levels.takeProfit2,params:m.params,observedAt:now,observedLate:now-(r.signalTime+m.tfMs)>2*m.tfMs,outcome:'open',closedAt:null,r:null,dataSource:m.dataSource};
 return [rec,...existing].slice(0,1000);
}
/** Resolves open paper signals against candles completed after the signal. TP and SL in the same candle counts as a loss. */
export function resolveOutcomes(list:PaperSignal[],barsFor:(asset:'BTC'|'GOLD',tf:TF)=>Bar[]|undefined,now:number,lifeBars=40,tfMs:(tf:TF)=>number):PaperSignal[]{
 return list.map(s=>{
  if(s.outcome!=='open')return s;
  const bars=barsFor(s.asset,s.tf);if(!bars)return s;
  const i=bars.findIndex(b=>b.timestamp===s.signalTime);if(i<0)return s;
  const o=outcome(bars,i,s.direction,s.stopLoss,s.takeProfit1),risk=Math.abs(s.entry-s.stopLoss);
  if(o.result==='tp')return {...s,outcome:'tp',closedAt:bars[o.index].timestamp,r:risk>0?+(Math.abs(s.takeProfit1-s.entry)/risk).toFixed(2):null};
  if(o.result==='sl')return {...s,outcome:'sl',closedAt:bars[o.index].timestamp,r:-1};
  if(now>s.signalTime+tfMs(s.tf)*lifeBars)return {...s,outcome:'expired',closedAt:now,r:null};
  return s;
 });
}
/** Honest statistics: a win rate is only reported with at least 30 closed trades, and every figure carries its sample and date range. */
export function stats(list:PaperSignal[]):Stats{
 const closed=list.filter(s=>s.outcome==='tp'||s.outcome==='sl'),wins=closed.filter(s=>s.outcome==='tp').length,losses=closed.length-wins;
 const rs=closed.map(s=>s.r!).filter(x=>x!==null),avgR=rs.length?+(rs.reduce((a,b)=>a+b,0)/rs.length).toFixed(2):null;
 const times=list.map(s=>s.signalTime),sufficient=closed.length>=MIN_SAMPLE;
 return {closed:closed.length,wins,losses,expired:list.filter(s=>s.outcome==='expired').length,open:list.filter(s=>s.outcome==='open').length,avgR,expectancy:avgR,
  winRate:sufficient?+(100*wins/closed.length).toFixed(1):null,from:times.length?Math.min(...times):null,to:times.length?Math.max(...times):null,sufficient,
  note:sufficient?'Paper (simulated) results; not a guarantee of future performance.':`Only ${closed.length} closed paper trade${closed.length===1?'':'s'}: too few to report a win rate (need ${MIN_SAMPLE}).`};
}
