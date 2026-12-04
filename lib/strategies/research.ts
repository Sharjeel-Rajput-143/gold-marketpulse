import {swings} from './indicators';
import {chk,indFor,lineOverlay,num,runBuilt,type Point} from './engine';
import type {Check,Direction,EvalCtx,StrategyDef} from './types';

const NOTE='Research-based experimental implementation. It is a generic textbook method, not a proven profitable system, and its parameters are untested on this data.';
const P=(ctx:EvalCtx,k:string)=>Number(ctx.params[k]);

// ---------------------------------------------------------------- RS-01 EMA 20/50/200 alignment (trend filter)
export const rs01:StrategyDef={
 id:'rs-01-ema-alignment',name:'EMA 20/50/200 Trend Alignment',category:'Trend filter',family:'trend',platform:'Research',assets:['BTC','GOLD'],timeframes:['M15','M30','H1','H4','D1'],defaultTf:'H4',htfNeeded:[],
 defaults:{fast:20,mid:50,slow:200},bounds:{fast:[5,50],mid:[20,120],slow:[100,300]},verification:'proposed',sourceNote:NOTE,enabledByDefault:true,consensus:true,version:'1.0.0',
 rules:['Bullish regime: price > EMA 200 and EMA 20 > EMA 50 > EMA 200.','Bearish regime: price < EMA 200 and EMA 20 < EMA 50 < EMA 200.','Anything else is mixed/neutral.','A directional FILTER, not an entry trigger.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),a=I.ema(P(ctx,'fast')),m=I.ema(P(ctx,'mid')),s=I.ema(P(ctx,'slow')),c=I.close;
  return runBuilt(ctx,{warmup:P(ctx,'slow'),validBars:0,lifeBars:0,cooldown:0,stateOnly:true,riskModel:'Trend filter: no trade levels.',
   at:(i):Point=>{
    const bull=c[i]>s[i]!&&a[i]!>m[i]!&&m[i]!>s[i]!,bear=c[i]<s[i]!&&a[i]!<m[i]!&&m[i]!<s[i]!;
    const dir:Direction=bull?'BULLISH':bear?'BEARISH':'NEUTRAL',up=c[i]>s[i]!;
    const checks:Check[]=dir==='NEUTRAL'?[chk('Price vs EMA 200 agrees with the EMA order',false)]:[chk(`Price ${dir==='BULLISH'?'above':'below'} EMA ${P(ctx,'slow')}`,true),chk(`EMA ${P(ctx,'fast')} ${dir==='BULLISH'?'above':'below'} EMA ${P(ctx,'mid')}`,true),chk(`EMA ${P(ctx,'mid')} ${dir==='BULLISH'?'above':'below'} EMA ${P(ctx,'slow')}`,true)];
    void up;return {dir,checks,trigger:false};
   },
   indicators:i=>({close:c[i],ema_fast:num(a[i]),ema_mid:num(m[i]),ema_slow:num(s[i])}),
   overlays:[lineOverlay(ctx.bars,a,'EMA 20','#f7b955'),lineOverlay(ctx.bars,m,'EMA 50','#7cb7ff'),lineOverlay(ctx.bars,s,'EMA 200','#b58cff')]});
 },
};

// ---------------------------------------------------------------- RS-02 RSI + MACD momentum
export const rs02:StrategyDef={
 id:'rs-02-rsi-macd',name:'RSI + MACD Momentum Confirmation',category:'Momentum',family:'momentum',platform:'Research',assets:['BTC','GOLD'],timeframes:['M1','M2','M5','M15','M30','H1'],defaultTf:'M15',htfNeeded:[],
 defaults:{rsi:14,macdFast:12,macdSlow:26,macdSignal:9,cooldown:4},bounds:{rsi:[2,50],macdFast:[3,30],macdSlow:[10,60],macdSignal:[3,20],cooldown:[0,50]},verification:'proposed',sourceNote:NOTE+' RSI overbought/oversold readings are NOT treated as reversal signals.',enabledByDefault:true,consensus:true,version:'1.0.0',
 rules:['Bullish: RSI > 50, MACD line above its signal, histogram positive and rising, and a higher low (last 3 lows above the previous 3).','Bearish: the mirror image.','Fires on the transition into the setup, with a cooldown.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),r=I.rsi(P(ctx,'rsi')),M=I.macd(P(ctx,'macdFast'),P(ctx,'macdSlow'),P(ctx,'macdSignal')),a=I.atr(14),c=I.close,b=ctx.bars;
  const struct=(i:number,d:1|-1)=>{const lo=(x:number,y:number)=>Math.min(...b.slice(x,y).map(z=>d>0?z.low:-z.high));return lo(i-2,i+1)>lo(i-5,i-2);};
  const all=(i:number,d:1|-1)=>d*(r[i]!-50)>0&&d*M.hist[i]!>0&&d*(M.macd[i]!-M.signal[i]!)>0&&d*(M.hist[i]!-M.hist[i-1]!)>0&&struct(i,d);
  return runBuilt(ctx,{warmup:P(ctx,'macdSlow')+P(ctx,'macdSignal')+6,validBars:2,lifeBars:16,cooldown:P(ctx,'cooldown'),riskModel:'Risk model: generic (proposed).',
   at:(i):Point=>{
    const dir:Direction=r[i]!>50?'BULLISH':r[i]!<50?'BEARISH':'NEUTRAL';if(dir==='NEUTRAL')return {dir,checks:[],trigger:false};
    const d=dir==='BULLISH'?1:-1;
    const checks:Check[]=[chk(`RSI ${r[i]!.toFixed(0)} ${d>0?'above':'below'} 50`,true),chk(`MACD line ${d>0?'above':'below'} its signal`,d*(M.macd[i]!-M.signal[i]!)>0),chk(`MACD histogram ${d>0?'positive':'negative'} and ${d>0?'rising':'falling'}`,d*M.hist[i]!>0&&d*(M.hist[i]!-M.hist[i-1]!)>0),chk(`${d>0?'Higher low':'Lower high'} price structure`,struct(i,d),'confirm')];
    return {dir,checks,trigger:all(i,d)&&!all(i-1,d),atr:a[i]};
   },
   indicators:i=>({close:c[i],rsi:num(r[i]),macd:num(M.macd[i]),macd_signal:num(M.signal[i]),macd_hist:num(M.hist[i]),atr14:num(a[i])}),overlays:[]});
 },
};

// ---------------------------------------------------------------- RS-03 Supertrend + ADX
export const rs03:StrategyDef={
 id:'rs-03-supertrend-adx',name:'Supertrend + ADX',category:'Trend following',family:'trend',platform:'Research',assets:['BTC','GOLD'],timeframes:['M15','M30','H1','H4'],defaultTf:'H1',htfNeeded:[],
 defaults:{atrPeriod:10,mult:3,adxPeriod:14,adxMin:25,cooldown:4},bounds:{atrPeriod:[2,50],mult:[1,6],adxPeriod:[5,40],adxMin:[10,50],cooldown:[0,50]},verification:'proposed',sourceNote:NOTE,enabledByDefault:true,consensus:true,version:'1.0.0',
 rules:['Supertrend (ATR 10 × 3) gives direction; ADX (14) ≥ 25 means the trend is strong enough.','If ADX < 25 the trend is reported as weak and the direction is NEUTRAL.','A signal fires when Supertrend flips on a completed candle while ADX ≥ 25.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),st=I.st(P(ctx,'atrPeriod'),P(ctx,'mult')),X=I.adx(P(ctx,'adxPeriod')),a=I.atr(14),c=I.close,min=P(ctx,'adxMin');
  return runBuilt(ctx,{warmup:2*P(ctx,'adxPeriod')+2,validBars:2,lifeBars:16,cooldown:P(ctx,'cooldown'),stateOnly:true,riskModel:'Risk model: generic (proposed).',
   at:(i):Point=>{
    const d=st.dir[i]!,strong=X.adx[i]!>=min,flip=st.dir[i-1]!==null&&st.dir[i-1]!==d,dir:Direction=!strong?'NEUTRAL':d===1?'BULLISH':'BEARISH';
    const checks:Check[]=[chk(`Supertrend is ${d===1?'up':'down'}`,true),chk(`ADX ${X.adx[i]!.toFixed(0)} ${strong?'≥':'<'} ${min} (${strong?'strong':'weak'} trend)`,strong),chk('Supertrend flipped on this completed candle',flip,'confirm')];
    return {dir,checks,trigger:strong&&flip,atr:a[i]};
   },
   indicators:i=>({close:c[i],supertrend:num(st.line[i]),adx:num(X.adx[i]),plus_di:num(X.pdi[i]),minus_di:num(X.mdi[i])}),
   overlays:[lineOverlay(ctx.bars,st.line,'Supertrend','#45d6a1')]});
 },
};

// ---------------------------------------------------------------- RS-04 Donchian breakout
export const rs04:StrategyDef={
 id:'rs-04-donchian',name:'Donchian Channel Breakout',category:'Breakout',family:'breakout',platform:'Research',assets:['BTC','GOLD'],timeframes:['M15','M30','H1','H4','D1'],defaultTf:'H1',htfNeeded:[],
 defaults:{lookback:20,cooldown:5},bounds:{lookback:[5,100],cooldown:[0,50]},verification:'proposed',sourceNote:NOTE,enabledByDefault:true,consensus:true,version:'1.0.0',
 rules:['Bullish: the completed candle closes above the highest high of the PRECEDING 20 candles (the signal candle is excluded from the channel).','Bearish: closes below the lowest low of the preceding 20 candles.','Generic risk model (stop 1.5 ATR).'],
 evaluate(ctx){
  const I=indFor(ctx.bars),D=I.don(P(ctx,'lookback')),a=I.atr(14),c=I.close,b=ctx.bars;
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'lookback'),14)+1,validBars:2,lifeBars:16,cooldown:P(ctx,'cooldown'),riskModel:'Risk model: generic (proposed).',
   at:(i):Point=>{
    const up=c[i]>D.upper[i]!,dn=c[i]<D.lower[i]!,dir:Direction=up?'BULLISH':dn?'BEARISH':'NEUTRAL';
    const checks:Check[]=dir==='NEUTRAL'?[]:[chk(`Closed ${up?'above':'below'} the ${P(ctx,'lookback')}-candle ${up?'high':'low'} (signal candle excluded)`,true,'confirm')];
    return {dir,checks,trigger:dir!=='NEUTRAL',atr:a[i]};
   },
   indicators:i=>({close:c[i],channel_high:num(D.upper[i]),channel_low:num(D.lower[i]),atr14:num(a[i])}),
   overlays:[lineOverlay(b,D.upper,'Donchian high','#45d6a1'),lineOverlay(b,D.lower,'Donchian low','#ff7888')]});
 },
};
void swings;
export const RESEARCH:StrategyDef[]=[rs01,rs02,rs03,rs04];
