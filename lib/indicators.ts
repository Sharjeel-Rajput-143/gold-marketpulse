import type {Asset,Candle,TechSignal,Timeframe} from './types';

/** Exponential moving average; output has the same length as input. */
export function ema(values:number[],period:number):number[]{
 const k=2/(period+1);const out:number[]=[];
 for(let i=0;i<values.length;i++)out.push(i===0?values[0]:values[i]*k+out[i-1]*(1-k));
 return out;
}

/** Wilder RSI of the latest close, or null when there is not enough data. */
export function rsi(closes:number[],period=14):number|null{
 if(closes.length<=period)return null;
 let gain=0,loss=0;
 for(let i=1;i<=period;i++){const d=closes[i]-closes[i-1];if(d>=0)gain+=d;else loss-=d;}
 gain/=period;loss/=period;
 for(let i=period+1;i<closes.length;i++){const d=closes[i]-closes[i-1];gain=(gain*(period-1)+Math.max(d,0))/period;loss=(loss*(period-1)+Math.max(-d,0))/period;}
 if(loss===0)return gain===0?50:100;
 return 100-100/(1+gain/loss);
}

/** MACD(12,26,9) histogram of the latest candle. */
export function macdHistogram(closes:number[]):number{
 const fast=ema(closes,12),slow=ema(closes,26);
 const line=closes.map((_,i)=>fast[i]-slow[i]);
 const signal=ema(line,9);
 return line[line.length-1]-signal[signal.length-1];
}

export const MIN_CANDLES=60;

/**
 * Transparent rule-based technical signal. Three votes of ±1:
 * EMA20 vs EMA50 trend, RSI momentum (>55 / <45), MACD histogram sign.
 * Score ≥ +2 is bullish, ≤ −2 bearish. Not a validated forecast.
 */
export function techSignal(asset:Asset,tf:Timeframe,candles:Candle[],provider:string,now=Date.now()):TechSignal{
 if(candles.length<MIN_CANDLES)throw Error(`Need ${MIN_CANDLES} candles, got ${candles.length}`);
 const duration:Record<Timeframe,number>={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000};
 const closed=candles.filter(c=>c.t+duration[tf]<=now).sort((a,b)=>a.t-b.t);
 if(closed.length<MIN_CANDLES)throw Error('Insufficient closed candles');
 const closes=closed.map(c=>c.c);
 const emaFast=ema(closes,20).at(-1)!,emaSlow=ema(closes,50).at(-1)!;
 const r=rsi(closes),hist=macdHistogram(closes),price=closes.at(-1)!;
 const notes:string[]=[];let score=0;
 if(emaFast>emaSlow){score++;notes.push('+ EMA20 above EMA50');}else if(emaFast<emaSlow){score--;notes.push('− EMA20 below EMA50');}
 if(r!==null){
  if(r>55){score++;notes.push(`+ RSI ${r.toFixed(0)} (bullish momentum)`);}
  else if(r<45){score--;notes.push(`− RSI ${r.toFixed(0)} (bearish momentum)`);}
  else notes.push(`· RSI ${r.toFixed(0)} (neutral)`);
  if(r>=70)notes.push('! RSI overbought, reversal risk');
  if(r<=30)notes.push('! RSI oversold, reversal risk');
 }
 if(hist>0){score++;notes.push('+ MACD histogram positive');}else if(hist<0){score--;notes.push('− MACD histogram negative');}
 const recent=closed.slice(-21,-1),last=closed.at(-1)!;
 const atr=closed.slice(-14).reduce((sum,c,i,arr)=>sum+Math.max(c.h-c.l,i?Math.abs(c.h-arr[i-1].c):0,i?Math.abs(c.l-arr[i-1].c):0),0)/14;
 const resistance=Math.max(...recent.map(c=>c.h)),support=Math.min(...recent.map(c=>c.l));
 const fresh=now-(last.t+duration[tf])<duration[tf]*2;
 const bullish=score===3&&price>resistance&&r!==null&&r<75&&atr>0&&fresh;
 const bearish=score===-3&&price<support&&r!==null&&r>25&&atr>0&&fresh;
 notes.push('Closed candles only; breakout and momentum confirmation required.');
 if(!fresh)notes.push('! Stale candles: no directional setup.');
 if(!bullish&&!bearish)notes.push('WAIT: no confirmed breakout with aligned momentum.');
 return {asset,tf,direction:bullish?'BULLISH':bearish?'BEARISH':'NEUTRAL',score,strength:Math.round(Math.abs(score)/3*100),price,rsi:r,emaFast,emaSlow,macdHist:hist,closes:closes.slice(-48),candles:candles.slice(-48),provider,at:new Date(now).toISOString(),notes};
}
