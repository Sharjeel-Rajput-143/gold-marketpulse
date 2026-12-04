import {indFor} from './engine';
import {percentileRank,swings} from './indicators';
import type {Bar,Direction} from './types';

export type Regime='Strong uptrend'|'Weak uptrend'|'Strong downtrend'|'Weak downtrend'|'Sideways'|'Breakout phase'|'High volatility'|'Low volatility'|'Transitional'|'Insufficient data';
export type RegimeInfo={regime:Regime;adx:number|null;atrRank:number|null;bandwidthRank:number|null;note:string};
export const REGIME_DEFAULTS={adxStrong:25,adxWeak:18,volHigh:90,volLow:10};

/** Shared regime classification from EMA alignment, ADX, ATR percentile, Bollinger bandwidth and Donchian breaks. Heuristic, not exact. */
export function classifyRegime(bars:Bar[],cfg=REGIME_DEFAULTS):RegimeInfo{
 if(bars.length<80)return {regime:'Insufficient data',adx:null,atrRank:null,bandwidthRank:null,note:`Needs 80+ completed candles, have ${bars.length}.`};
 const I=indFor(bars),i=bars.length-1,c=bars[i].close,e20=I.ema(20)[i],e50=I.ema(50)[i],ad=I.adx(14).adx[i],atrRank=percentileRank(I.atr(14),i,100),bwRank=percentileRank(I.bb(20,2).bandwidth,i,100),don=I.don(20);
 if(e20===null||e50===null||ad===null)return {regime:'Insufficient data',adx:ad,atrRank,bandwidthRank:bwRank,note:'Indicators are still warming up.'};
 const up=e20>e50&&c>e50,dn=e20<e50&&c<e50,info=(regime:Regime,note:string):RegimeInfo=>({regime,adx:+ad.toFixed(1),atrRank:atrRank===null?null:+atrRank.toFixed(0),bandwidthRank:bwRank===null?null:+bwRank.toFixed(0),note});
 const broke=don.upper[i]!==null&&(c>don.upper[i]!||c<don.lower[i]!),bwPrev=percentileRank(I.bb(20,2).bandwidth,i-1,100);
 if(broke&&bwRank!==null&&bwPrev!==null&&bwRank>bwPrev&&(atrRank??0)>=60)return info('Breakout phase','Price closed beyond the 20-candle range while volatility is expanding.');
 if(atrRank!==null&&atrRank>=cfg.volHigh&&ad<cfg.adxWeak)return info('High volatility','ATR is in the top decile with no directional trend.');
 if(atrRank!==null&&atrRank<=cfg.volLow&&bwRank!==null&&bwRank<=cfg.volLow)return info('Low volatility','ATR and Bollinger bandwidth are both at multi-candle lows.');
 if(ad>=cfg.adxStrong)return up?info('Strong uptrend',`ADX ${ad.toFixed(0)} with EMA 20 above EMA 50.`):dn?info('Strong downtrend',`ADX ${ad.toFixed(0)} with EMA 20 below EMA 50.`):info('Transitional','Strong ADX but price and the EMAs disagree.');
 if(ad>=cfg.adxWeak)return up?info('Weak uptrend','Moderate ADX with bullish EMA order.'):dn?info('Weak downtrend','Moderate ADX with bearish EMA order.'):info('Transitional','Trend strength is moderate but the EMAs are mixed.');
 return info('Sideways',`ADX ${ad.toFixed(0)} is below ${cfg.adxWeak}: no meaningful trend.`);
}

export type TfAnalysis={tf:string;trend:Direction;emaAlignment:string;momentum:Direction;structure:'Higher highs/lows'|'Lower highs/lows'|'Range'|'Unclear';structureDir:Direction;volatility:'Low'|'Normal'|'High'|'n/a';overall:Direction;regime:Regime;bars:number};
const sign=(d:Direction)=>d==='BULLISH'?1:d==='BEARISH'?-1:0;
const fromSign=(s:number):Direction=>s>0?'BULLISH':s<0?'BEARISH':'NEUTRAL';

/** One heatmap row: trend (EMA order), momentum (RSI + MACD), structure (confirmed swings) and volatility for a single timeframe. */
export function analyzeTimeframe(tf:string,bars:Bar[]):TfAnalysis{
 const empty:TfAnalysis={tf,trend:'NEUTRAL',emaAlignment:'n/a',momentum:'NEUTRAL',structure:'Unclear',structureDir:'NEUTRAL',volatility:'n/a',overall:'NEUTRAL',regime:'Insufficient data',bars:bars.length};
 if(bars.length<60)return empty;
 const I=indFor(bars),i=bars.length-1,c=bars[i].close,e20=I.ema(20)[i],e50=I.ema(50)[i],e200=bars.length>=200?I.ema(200)[i]:null;
 if(e20===null||e50===null)return empty;
 const bull=e20>e50&&(e200===null||(c>e200&&e50>e200)),bear=e20<e50&&(e200===null||(c<e200&&e50<e200));
 const trend:Direction=bull?'BULLISH':bear?'BEARISH':'NEUTRAL';
 const emaAlignment=e200===null?(e20>e50?'20 > 50 (no EMA 200 yet)':'20 < 50 (no EMA 200 yet)'):bull?'20 > 50 > 200':bear?'20 < 50 < 200':'Mixed';
 const r=I.rsi(14)[i],M=I.macd();const h=M.hist[i];
 const momentum:Direction=r!==null&&h!==null?(r>50&&h>0?'BULLISH':r<50&&h<0?'BEARISH':'NEUTRAL'):'NEUTRAL';
 const sw=swings(bars,2,2),h2=sw.highs.slice(-2),l2=sw.lows.slice(-2);
 let structure:TfAnalysis['structure']='Unclear',structureDir:Direction='NEUTRAL';
 if(h2.length===2&&l2.length===2){
  const hh=h2[1].price>h2[0].price,hl=l2[1].price>l2[0].price,lh=h2[1].price<h2[0].price,ll=l2[1].price<l2[0].price;
  if(hh&&hl){structure='Higher highs/lows';structureDir='BULLISH';}else if(lh&&ll){structure='Lower highs/lows';structureDir='BEARISH';}else structure='Range';
 }
 const rank=percentileRank(I.atr(14),i,100),volatility:TfAnalysis['volatility']=rank===null?'n/a':rank<25?'Low':rank>75?'High':'Normal';
 const total=sign(trend)+sign(momentum)+sign(structureDir),overall=total>=2?'BULLISH':total<=-2?'BEARISH':'NEUTRAL';
 return {tf,trend,emaAlignment,momentum,structure,structureDir,volatility,overall:overall as Direction,regime:classifyRegime(bars).regime,bars:bars.length};
}
export {fromSign,sign};
