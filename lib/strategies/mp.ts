import {keltner,stochastic,swings,vwap,volumeSma,type Series} from './indicators';
import {chk,fmtP,htfIndex,indFor,lineOverlay,num,runBuilt,unavailable,type Point} from './engine';
import {zonedToUtc} from '../calendar';
import {TF_MS,type Bar,type Check,type Direction,type EvalCtx,type Overlay,type StrategyDef,type StrategyResult,type TF} from './types';

/**
 * MarketPulse M1 and M3 strategies (MP-M1-01…04, MP-M3-01…04).
 * They are PROPOSED rule sets from the project specification. None is backtested or shown to be profitable, and every
 * threshold below is an experimental, configurable default.
 */
const NOTE='MarketPulse research implementation of the specification rules. Experimental: the parameters are untested on this data, and nothing here is evidence of profitability.';
const COST_NOTE='No bid/ask feed is available, so the real Exness spread is UNKNOWN. A simulated cost (a fraction of ATR) is used as a documented research assumption; it is not the live Exness spread.';
const COST={costAtr:0.1,maxCostRisk:0.25};
const COST_B:Record<string,[number,number]>={costAtr:[0,2],maxCostRisk:[0.05,1]};
const P=(ctx:EvalCtx,k:string)=>Number(ctx.params[k]);
const ref=(label:string,url:string)=>({label,url});
const dirName=(d:number)=>d>0?'bullish':'bearish';
const dirOf=(d:number):Direction=>d>0?'BULLISH':d<0?'BEARISH':'NEUTRAL';
const pktTime=(ms:number)=>new Date(ms).toLocaleString('en-GB',{timeZone:'Asia/Karachi',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false})+' PKT';

/** Completed higher-timeframe side (above / below its EMA), looked up without look-ahead. */
function htfSide(ctx:EvalCtx,tf:TF,emaLen:number){
 const h=ctx.htf[tf];if(!h||h.length<emaLen+2)return null;
 const e=indFor(h).ema(emaLen);
 return (i:number)=>{const j=htfIndex(ctx.bars,i,ctx.tf,h,tf);if(j<0||e[j]===null)return null;const c=h[j].close;return {j,close:c,ema:e[j]!,dir:c>e[j]!?1:c<e[j]!?-1:0};};
}
/** Simulated research cost versus the trade's risk. The cost is an assumption, never the real spread. */
function costCheck(ctx:EvalCtx,risk:number,a:number):Check{
 const cost=P(ctx,'costAtr')*a,cap=P(ctx,'maxCostRisk')*risk;
 return chk(`Simulated cost ${fmtP(cost)} is within ${Math.round(P(ctx,'maxCostRisk')*100)}% of the risk (assumed, not the live Exness spread)`,risk>0&&cost<=cap);
}
/** Nearest confirmed swing beyond `price` (by at least `minDist`) that was already confirmed when candle `i` closed. */
function nearestSwing(arr:{i:number;price:number}[],right:number,i:number,price:number,minDist:number,dir:1|-1,lookback=200):number|null{
 let best:number|null=null;
 for(let k=arr.length-1;k>=0;k--){
  const s=arr[k];if(s.i+right>i)continue;if(i-s.i>lookback)break;
  if(dir>0?s.price>price+minDist:s.price<price-minDist){if(best===null||(dir>0?s.price<best:s.price>best))best=s.price;}
 }
 return best;
}
const costDetail=(ctx:EvalCtx)=>({label:'Spread / costs',value:`Unknown (no bid/ask feed). Simulated research cost ${P(ctx,'costAtr')} ATR.`});
const goldNote=(ctx:EvalCtx)=>ctx.asset==='GOLD'?[{label:'Gold data',value:'Candles are PAXG/USDT, a gold-backed token. This is NOT XAU/USD spot or an Exness CFD.'}]:[];

// ================================================================ MP-M1-01 EMA 8/13/21 pullback scalper
export const m101:StrategyDef={
 id:'mp-m1-01-ema-pullback',name:'EMA 8/13/21 Pullback Scalper',category:'Trend continuation scalping',family:'trend',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:['M5','M15'],
 defaults:{fast:8,mid:13,slow:21,rsiMin:50,rsiMax:75,htfEma:50,atrBuffer:0.2,pullbackLook:5,minSpreadAtr:0.15,minRoomR:1,cooldown:5,...COST},
 bounds:{fast:[3,20],mid:[5,40],slow:[10,80],rsiMin:[40,60],rsiMax:[60,90],htfEma:[20,100],atrBuffer:[0,2],pullbackLook:[2,10],minSpreadAtr:[0,2],minRoomR:[0,5],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE}`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('One-minute VWAP and EMA pullback methodology','https://therighttrader.com/learn/trading-strategies/one-minute-scalping'),ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Bullish: M5 close above its EMA 50; M1 EMA 8 > EMA 13 > EMA 21; price pulled back to EMA 13 within the last 5 candles and dipped under EMA 8; a completed bullish candle closes back above EMA 8; RSI 50–75.','Bearish: the mirror image (RSI 25–50).','Rejected when EMA 8 and EMA 21 are compressed (< 0.15 ATR apart), when the next opposing confirmed swing leaves less than 1R of room, or when the simulated cost eats too much of the risk.','Stop beyond the pullback extreme + 0.2 ATR. TP1 1R, TP2 1.5R, TP3 2R. Five-candle cooldown; one signal per pullback.','Entry is the confirmation close. A real fill would be the next executable price, which can be worse.'],
 evaluate(ctx){
  const m5=htfSide(ctx,'M5',P(ctx,'htfEma')),m15=htfSide(ctx,'M15',P(ctx,'htfEma'));
  if(!m5)return unavailable('insufficient-data','Needs completed M5 candles for the higher-timeframe filter.');
  const bars=ctx.bars,I=indFor(bars),f=I.ema(P(ctx,'fast')),m=I.ema(P(ctx,'mid')),s=I.ema(P(ctx,'slow')),r=I.rsi(14),a=I.atr(14),c=I.close,look=P(ctx,'pullbackLook');
  const sw=swings(bars,3,3);
  const core=(i:number)=>{
   const up=f[i]!>m[i]!&&m[i]!>s[i]!,dn=f[i]!<m[i]!&&m[i]!<s[i]!;
   if(!up&&!dn)return {dir:0 as 0|1|-1,ok:false,checks:[] as Check[]};
   const d:1|-1=up?1:-1,h5=m5(i),h15=m15?m15(i):null;
   let touched=false,dipped=false;
   for(let k=1;k<=look;k++){const j=i-k;touched=touched||(d>0?bars[j].low<=m[j]!+0.1*a[j]!:bars[j].high>=m[j]!-0.1*a[j]!);dipped=dipped||(d>0?c[j]<=f[j]!:c[j]>=f[j]!);}
   const rs=r[i]!,rsOk=d>0?rs>=P(ctx,'rsiMin')&&rs<=P(ctx,'rsiMax'):rs<=100-P(ctx,'rsiMin')&&rs>=100-P(ctx,'rsiMax');
   const candle=d>0?c[i]>bars[i].open:c[i]<bars[i].open,back=d*(c[i]-f[i]!)>0&&dipped,spread=d*(f[i]!-s[i]!)>=P(ctx,'minSpreadAtr')*a[i]!;
   let ext=d>0?Infinity:-Infinity;for(let j=i-look;j<=i;j++)ext=d>0?Math.min(ext,bars[j].low):Math.max(ext,bars[j].high);
   const stop=ext-d*P(ctx,'atrBuffer')*a[i]!,entry=c[i],risk=Math.abs(entry-stop);
   const nxt=nearestSwing(d>0?sw.highs:sw.lows,3,i,entry,0,d),room=nxt===null?Infinity:Math.abs(nxt-entry)/(risk||1);
   const checks:Check[]=[
    chk(`M5 close ${d>0?'above':'below'} its EMA ${P(ctx,'htfEma')}`,!!h5&&h5.dir===d),
    chk(`M1 EMA ${P(ctx,'fast')} ${d>0?'>':'<'} ${P(ctx,'mid')} ${d>0?'>':'<'} ${P(ctx,'slow')}`,true),
    chk(`Price pulled back to EMA ${P(ctx,'mid')} within ${look} candles`,touched),
    chk(`RSI ${rs.toFixed(0)} in the ${d>0?`${P(ctx,'rsiMin')}–${P(ctx,'rsiMax')}`:`${100-P(ctx,'rsiMax')}–${100-P(ctx,'rsiMin')}`} band`,rsOk),
    chk('EMAs are not compressed',spread),
    chk(`Room to the next opposing swing is at least ${P(ctx,'minRoomR')}R`,room>=P(ctx,'minRoomR')),
    costCheck(ctx,risk,a[i]!),
    chk(`Completed ${dirName(d)} candle closed back ${d>0?'above':'below'} EMA ${P(ctx,'fast')} after dipping through it`,candle&&back,'confirm'),
    ...(h15?[chk(`M15 close ${d>0?'above':'below'} its EMA ${P(ctx,'htfEma')} (informational)`,h15.dir===d)]:[]),
   ];
   const req=checks.filter((_,k)=>k<8).every(x=>x.ok);
   return {dir:d,ok:req,checks,stop,entry,risk};
  };
  const cd=P(ctx,'cooldown');
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),14)+look+3,validBars:2,lifeBars:10,cooldown:cd,transitions:true,riskModel:'Risk model: pullback extreme + 0.2 ATR; TP 1R / 1.5R / 2R.',note:COST_NOTE,
   at:(i):Point=>{
    const x=core(i);if(!x.dir)return {dir:'NEUTRAL',checks:[],trigger:false};
    const fresh=x.ok&&!core(i-1).ok,R=x.risk!,e=x.entry!;
    return {dir:dirOf(x.dir),checks:x.checks,trigger:fresh,atr:a[i],stop:x.stop,tp1:e+x.dir*R,tp2:e+x.dir*1.5*R,tp3:e+x.dir*2*R};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_mid:num(m[i]),ema_slow:num(s[i]),rsi14:num(r[i]),atr14:num(a[i]),m5_close:num(m5(i)?.close),m5_ema50:num(m5(i)?.ema)}),
   details:()=>[costDetail(ctx),...goldNote(ctx)],
   overlays:[lineOverlay(bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(bars,m,`EMA ${P(ctx,'mid')}`,'#7cb7ff'),lineOverlay(bars,s,`EMA ${P(ctx,'slow')}`,'#b58cff')]});
 },
};

// ================================================================ MP-M1-02 VWAP reclaim scalper
export const m102:StrategyDef={
 id:'mp-m1-02-vwap-reclaim',name:'VWAP Reclaim Scalper',category:'Intraday momentum',family:'momentum',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:['M5'],needsVolume:true,
 defaults:{fast:9,slow:20,rsiMid:50,holdBars:1,belowLook:10,useVolume:1,volMult:1.2,atrBuffer:0.2,minSession:30,cooldown:5,...COST},
 bounds:{fast:[3,30],slow:[5,60],rsiMid:[40,60],holdBars:[1,3],belowLook:[3,30],useVolume:[0,1],volMult:[1,5],atrBuffer:[0,2],minSession:[10,200],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE} Needs real traded volume: the strategy switches itself off when candles carry none. The M5 confirmation rule (price vs M5 EMA 20) is a MarketPulse choice because the spec names M5 but gives no rule.`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('One-minute VWAP and EMA pullback methodology','https://therighttrader.com/learn/trading-strategies/one-minute-scalping'),ref('VWAP opening-range pullback (TradingView, reference only)','https://www.tradingview.com/script/75epRRh2-VWAP-ORB-Pullback-Strategy/')],
 rules:['VWAP resets at 00:00 UTC. It is calculated only from candles that carry traded volume.','Bullish: price closed below VWAP within the last 10 candles, then closes back above it; the next completed candle holds above VWAP; EMA 9 > EMA 20; RSI > 50; M5 close above its EMA 20.','Optional volume filter: confirmation volume > 1.2× the previous 20-candle average (experimental).','Stop beyond the reclaim extreme + 0.2 ATR. TP1 1R, TP2 2R.','Bearish is the mirror image. Unavailable when volume data is missing.'],
 evaluate(ctx){
  const bars=ctx.bars;
  if(!bars.length||bars.some(b=>b.volume===null))return unavailable('insufficient-data','Strategy unavailable — reliable traded-volume data is not available.');
  const m5=htfSide(ctx,'M5',20);if(!m5)return unavailable('insufficient-data','Needs completed M5 candles for confirmation.');
  const I=indFor(bars),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),r=I.rsi(14),a=I.atr(14),c=I.close,V=vwap(bars),vs=volumeSma(bars,20);
  const dayOf=(i:number)=>Math.floor(bars[i].timestamp/86_400_000);
  const sessStart:number[]=[];for(let i=0;i<bars.length;i++)sessStart[i]=i>0&&dayOf(i)===dayOf(i-1)?sessStart[i-1]:i;
  // a VWAP is only a SESSION VWAP when the loaded history includes the session's first candle (00:00 UTC)
  const sessionOk=(i:number)=>bars[sessStart[i]].timestamp%86_400_000===0&&i-sessStart[i]+1>=P(ctx,'minSession');
  const hold=P(ctx,'holdBars'),below=P(ctx,'belowLook');
  const core=(i:number)=>{
   if(V[i]===null||!sessionOk(i))return {dir:0 as 0|1|-1,ok:false,checks:[] as Check[]};
   const rc=i-hold;if(V[rc]===null)return {dir:0 as 0|1|-1,ok:false,checks:[] as Check[]};
   const d:1|-1=c[rc]>V[rc]!?1:-1;
   let crossed=false;for(let q=rc-below;q<rc;q++)if(q>=0&&V[q]!==null)crossed=crossed||(d>0?c[q]<V[q]!:c[q]>V[q]!);
   let held=true;for(let q=rc;q<=i;q++)held=held&&V[q]!==null&&d*(c[q]-V[q]!)>0;
   held=held&&d*(bars[i].low*(d>0?1:0)+bars[i].high*(d>0?0:1)-V[i]!)>=-0.1*a[i]!;
   const h=m5(i),rs=r[i]!,trend=d*(f[i]!-s[i]!)>0,rsOk=d*(rs-P(ctx,'rsiMid'))>0;
   const volOk=!P(ctx,'useVolume')||(vs[i-1]!==null&&bars[i].volume!>P(ctx,'volMult')*vs[i-1]!);
   let ext=d>0?Infinity:-Infinity;for(let q=Math.max(0,rc-below);q<=i;q++)ext=d>0?Math.min(ext,bars[q].low):Math.max(ext,bars[q].high);
   const stop=ext-d*P(ctx,'atrBuffer')*a[i]!,entry=c[i],risk=Math.abs(entry-stop);
   const checks:Check[]=[
    chk(`Price had closed ${d>0?'below':'above'} VWAP in the last ${below} candles`,crossed),
    chk(`EMA ${P(ctx,'fast')} ${d>0?'above':'below'} EMA ${P(ctx,'slow')}`,trend),
    chk(`RSI ${rs.toFixed(0)} ${d>0?'above':'below'} ${P(ctx,'rsiMid')}`,rsOk),
    chk(`M5 close ${d>0?'above':'below'} its EMA 20`,!!h&&h.dir===d),
    chk(`Volume above ${P(ctx,'volMult')}× the previous 20-candle average${P(ctx,'useVolume')?'':' (filter off)'}`,volOk),
    costCheck(ctx,risk,a[i]!),
    chk(`Closed back ${d>0?'above':'below'} VWAP and the next completed candle holds ${d>0?'above':'below'} it`,held,'confirm'),
   ];
   return {dir:d,ok:checks.every(x=>x.ok),checks,stop,entry,risk};
  };
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),14,below)+hold+22,validBars:2,lifeBars:6,cooldown:P(ctx,'cooldown'),transitions:true,riskModel:'Risk model: reclaim extreme + 0.2 ATR; TP 1R / 2R.',note:`${COST_NOTE} ${ctx.asset==='GOLD'?'Volume is PAXG exchange volume (a token), not XAU/USD spot or CFD tick volume.':'Volume is BTC/USDT exchange volume.'}`,
   at:(i):Point=>{
    const x=core(i);if(!x.dir)return {dir:'NEUTRAL',checks:[],trigger:false};
    return {dir:dirOf(x.dir),checks:x.checks,trigger:x.ok&&!core(i-1).ok,atr:a[i],stop:x.stop,tp1:x.entry!+x.dir*x.risk!,tp2:x.entry!+x.dir*2*x.risk!};
   },
   indicators:i=>({close:c[i],vwap:num(V[i]),ema_fast:num(f[i]),ema_slow:num(s[i]),rsi14:num(r[i]),volume:bars[i].volume,volume_avg20:num(vs[i-1])}),
   details:()=>[{label:'VWAP basis',value:ctx.asset==='GOLD'?'Session VWAP from PAXG exchange volume (a token). Not tick-volume or XAU/USD traded volume.':'Session VWAP from BTC/USDT exchange volume.'},costDetail(ctx),...goldNote(ctx)],
   overlays:[lineOverlay(bars,V,'Session VWAP','#e8e8e8'),lineOverlay(bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(bars,s,`EMA ${P(ctx,'slow')}`,'#7cb7ff')]});
 },
};

// ================================================================ MP-M1-03 RSI + stochastic range reversal
export const m103:StrategyDef={
 id:'mp-m1-03-range-reversal',name:'RSI & Stochastic Range Reversal',category:'Mean reversion',family:'mean-reversion',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:['M5'],
 defaults:{rsiLow:30,rsiHigh:70,stochOs:20,adxMax:20,look:4,atrBuffer:0.2,minRR:1,cooldown:5,...COST},
 bounds:{rsiLow:[10,40],rsiHigh:[60,90],stochOs:[5,30],adxMax:[10,35],look:[2,8],atrBuffer:[0,2],minRR:[0.3,5],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE}`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Only evaluated while the market is ranging: M5 ADX(14) below 20 (experimental).','Bullish: price tests or breaks the lower Bollinger Band (20, 2); RSI(14) reaches below 30; Stochastic (5,3,3) %K crosses above %D in or shortly after the oversold zone; price closes back inside the bands on a completed bullish candle.','Bearish: the mirror image at the upper band (RSI above 70).','Stop beyond the reversal extreme + 0.2 ATR. TP1 = Bollinger middle band, TP2 = opposite band when the range supports it. Targets are frozen when the paper signal is recorded.','Oversold/overbought alone is never an entry. Disabled by the news window around high-impact releases.'],
 evaluate(ctx){
  const h5=ctx.htf.M5;if(!h5||h5.length<40)return unavailable('insufficient-data','Needs completed M5 candles for the ranging-market filter.');
  const bars=ctx.bars,I=indFor(bars),B=I.bb(20,2),r=I.rsi(14),a=I.atr(14),c=I.close,S=stochastic(bars,5,3,3),X=indFor(h5).adx(14),look=P(ctx,'look');
  const m5adx=(i:number)=>{const j=htfIndex(bars,i,ctx.tf,h5,'M5');return j>=0?X.adx[j]:null;};
  const core=(i:number)=>{
   let dn=false,upT=false,lastDn=-1,lastUp=-1;
   for(let j=i-look;j<=i;j++){if(bars[j].low<=B.lower[j]!){dn=true;lastDn=j;}if(bars[j].high>=B.upper[j]!){upT=true;lastUp=j;}}
   if(!dn&&!upT)return {dir:0 as 0|1|-1,ok:false,checks:[] as Check[]};
   const d:1|-1=dn&&(!upT||lastDn>=lastUp)?1:-1;
   let rsiExt=d>0?100:0,cross=false,ext=d>0?Infinity:-Infinity;
   for(let j=i-look;j<=i;j++){
    rsiExt=d>0?Math.min(rsiExt,r[j]!):Math.max(rsiExt,r[j]!);ext=d>0?Math.min(ext,bars[j].low):Math.max(ext,bars[j].high);
    if(j>0&&S.k[j]!==null&&S.d[j]!==null&&S.k[j-1]!==null&&S.d[j-1]!==null){
     const x=d>0?S.k[j-1]!<=S.d[j-1]!&&S.k[j]!>S.d[j]!:S.k[j-1]!>=S.d[j-1]!&&S.k[j]!<S.d[j]!;
     let zone=false;for(let q=j-3;q<=j;q++)if(q>=0&&S.k[q]!==null)zone=zone||(d>0?S.k[q]!<=P(ctx,'stochOs'):S.k[q]!>=100-P(ctx,'stochOs'));
     cross=cross||(x&&zone);
    }
   }
   const adx5=m5adx(i),ranging=adx5!==null&&adx5<P(ctx,'adxMax');
   const inside=d>0?c[i]>B.lower[i]!:c[i]<B.upper[i]!,candle=d>0?c[i]>bars[i].open&&c[i]>c[i-1]:c[i]<bars[i].open&&c[i]<c[i-1];
   const stop=ext-d*P(ctx,'atrBuffer')*a[i]!,entry=c[i],risk=Math.abs(entry-stop),tp1=B.mid[i]!,reward=d*(tp1-entry),rr=risk>0?reward/risk:0;
   const checks:Check[]=[
    chk(`Market is ranging: M5 ADX ${adx5===null?'n/a':adx5.toFixed(0)} below ${P(ctx,'adxMax')}`,ranging),
    chk(`Price tested the ${d>0?'lower':'upper'} Bollinger Band`,true),
    chk(`RSI reached ${d>0?'below':'above'} ${d>0?P(ctx,'rsiLow'):P(ctx,'rsiHigh')} (extreme ${rsiExt.toFixed(0)})`,d>0?rsiExt<P(ctx,'rsiLow'):rsiExt>P(ctx,'rsiHigh')),
    chk(`Stochastic %K crossed ${d>0?'above':'below'} %D in or just after the ${d>0?'oversold':'overbought'} zone`,cross),
    chk(`Reward to the middle band is at least ${P(ctx,'minRR')}× the risk`,rr>=P(ctx,'minRR')),
    costCheck(ctx,risk,a[i]!),
    chk(`Price closed back inside the bands on a completed ${dirName(d)} reversal candle`,inside&&candle,'confirm'),
   ];
   return {dir:d,ok:checks.every(x=>x.ok),checks,stop,entry,tp1,tp2:d>0?B.upper[i]!:B.lower[i]!};
  };
  return runBuilt(ctx,{warmup:30,validBars:2,lifeBars:15,cooldown:P(ctx,'cooldown'),transitions:true,riskModel:'Risk model: reversal extreme + 0.2 ATR; TP1 = Bollinger middle band, TP2 = opposite band.',note:COST_NOTE,
   at:(i):Point=>{
    const x=core(i);if(!x.dir)return {dir:'NEUTRAL',checks:[],trigger:false};
    const far=x.dir*(x.tp2!-x.tp1!)>0.25*Math.abs(x.tp1!-x.entry!);
    return {dir:dirOf(x.dir),checks:x.checks,trigger:x.ok&&!core(i-1).ok,atr:a[i],stop:x.stop,tp1:x.tp1,tp2:far?x.tp2:undefined};
   },
   indicators:i=>({close:c[i],bb_mid:num(B.mid[i]),bb_upper:num(B.upper[i]),bb_lower:num(B.lower[i]),rsi14:num(r[i]),stoch_k:num(S.k[i]),stoch_d:num(S.d[i]),m5_adx:num(m5adx(i)),atr14:num(a[i])}),
   details:()=>[{label:'Market regime',value:(m5adx(bars.length-1)??99)<P(ctx,'adxMax')?'Ranging (M5 ADX below the limit)':'Trending: strategy stays out'},costDetail(ctx),...goldNote(ctx)],
   overlays:[lineOverlay(bars,B.upper,'BB upper','#7cb7ff'),lineOverlay(bars,B.mid,'BB middle','#8a93a6'),lineOverlay(bars,B.lower,'BB lower','#7cb7ff')]});
 },
};

// ================================================================ MP-M1-04 micro liquidity sweep
export const m104:StrategyDef={
 id:'mp-m1-04-liquidity-sweep',name:'Micro Liquidity Sweep & Reversal',category:'Failed breakout / price action',family:'liquidity',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:['M5','M15'],
 defaults:{wickMin:0.4,confirmWithin:3,rangeLook:20,swingSide:3,atrBuffer:0.2,cooldown:5,...COST},
 bounds:{wickMin:[0.2,0.8],confirmWithin:[1,6],rangeLook:[5,60],swingSide:[2,6],atrBuffer:[0,2],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE} A price-action liquidity-sweep PATTERN only: candle data cannot prove institutional order activity.`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Bullish: price trades below a reference low (a confirmed swing low or the previous 20-candle low) and the candle closes back above it with a lower wick ≥ 40% of its range.','Within the next 3 completed candles one must close above the sweep candle high. Breaking the sweep low first, or no confirmation within 3 candles, cancels the setup.','Not taken when BOTH M5 and M15 trends strongly contradict it.','Stop beyond the sweep extreme + 0.2 ATR. TP1 1R, TP2 2R, TP3 = the next opposing structure when it lies beyond 2R.','Bearish is the mirror image. This is a price-action pattern, not proof of institutional order activity.'],
 evaluate(ctx){
  const m5=htfSide(ctx,'M5',50),m15=htfSide(ctx,'M15',50);if(!m5||!m15)return unavailable('insufficient-data','Needs completed M5 and M15 candles for the higher-timeframe check.');
  const bars=ctx.bars,I=indFor(bars),a=I.atr(14),c=I.close,e21=I.ema(21),rl=P(ctx,'rangeLook'),right=P(ctx,'swingSide'),sw=swings(bars,right,right),wMin=P(ctx,'wickMin'),within=P(ctx,'confirmWithin');
  type Sweep={d:1|-1;ref:number;label:string};
  const sweepAt=(s:number):Sweep|null=>{
   if(s<rl+1)return null;const b=bars[s],range=b.high-b.low;if(range<=0)return null;
   const lowW=(Math.min(b.open,b.close)-b.low)/range,upW=(b.high-Math.max(b.open,b.close))/range;
   const swLow=sw.lows.filter(x=>x.i+right<=s-1&&s-x.i<=120).map(x=>x.price),swHigh=sw.highs.filter(x=>x.i+right<=s-1&&s-x.i<=120).map(x=>x.price);
   let rLow=Infinity,rHigh=-Infinity;for(let j=s-rl;j<s;j++){rLow=Math.min(rLow,bars[j].low);rHigh=Math.max(rHigh,bars[j].high);}
   const lows:[number,string][]=[...swLow.map(p=>[p,'swing low'] as [number,string]),[rLow,`${rl}-candle low`]],highs:[number,string][]=[...swHigh.map(p=>[p,'swing high'] as [number,string]),[rHigh,`${rl}-candle high`]];
   const bull=lows.filter(([p])=>b.low<p&&b.close>p).sort((x,y)=>y[0]-x[0])[0],bear=highs.filter(([p])=>b.high>p&&b.close<p).sort((x,y)=>x[0]-y[0])[0];
   const okBull=!!bull&&lowW>=wMin,okBear=!!bear&&upW>=wMin;
   if(okBull&&(!okBear||lowW>=upW))return {d:1,ref:bull[0],label:bull[1]};
   if(okBear)return {d:-1,ref:bear[0],label:bear[1]};
   return null;
  };
  const find=(i:number)=>{
   for(let s=i;s>=i-within;s--){
    const sp=sweepAt(s);if(!sp)continue;
    let broke=false,early=false;
    for(let j=s+1;j<=i;j++){if(sp.d>0?bars[j].low<bars[s].low:bars[j].high>bars[s].high)broke=true;if(j<i&&(sp.d>0?c[j]>bars[s].high:c[j]<bars[s].low))early=true;}
    if(broke||early)continue;
    return {s,...sp,confirmed:s<i&&(sp.d>0?c[i]>bars[s].high:c[i]<bars[s].low)};
   }
   return null;
  };
  const lastSweeps:{s:number;d:number;ref:number;label:string}[]=[];
  for(let s=bars.length-1;s>=Math.max(rl+1,bars.length-60)&&lastSweeps.length<3;s--){const sp=sweepAt(s);if(sp)lastSweeps.push({s,...sp});}
  const overlays:Overlay[]=[lineOverlay(bars,e21,'EMA 21','#b58cff')];
  for(const x of lastSweeps)overlays.push({kind:'level',label:`Reference ${x.label} ${fmtP(x.ref)}`,price:x.ref,color:'#f7b955'},{kind:'marker',time:bars[x.s].timestamp,position:x.d>0?'below':'above',text:'Sweep',tone:'info'});
  return runBuilt(ctx,{warmup:rl+8,validBars:2,lifeBars:12,cooldown:P(ctx,'cooldown'),transitions:true,riskModel:'Risk model: sweep extreme + 0.2 ATR; TP 1R / 2R, TP3 = next structure.',note:`${COST_NOTE} Price-action pattern only; not proof of institutional activity.`,
   customEvent:i=>{const sp=sweepAt(i);return sp?{key:`sweep:${bars[i].timestamp}:${sp.d}`,title:`${dirName(sp.d)} liquidity sweep of a ${sp.label} detected (a price-action pattern; confirmation still needed)`,kind:'regime'}:null;},
   at:(i):Point=>{
    const x=find(i);if(!x)return {dir:'NEUTRAL',checks:[],trigger:false};
    const d=x.d,sb=bars[x.s],h5=m5(i),h15=m15(i);
    const contra=!!h5&&!!h15&&h5.dir===-d&&h15.dir===-d;
    const stop=d>0?sb.low-P(ctx,'atrBuffer')*a[i]!:sb.high+P(ctx,'atrBuffer')*a[i]!,entry=c[i],risk=Math.abs(entry-stop);
    const struct=nearestSwing(d>0?sw.highs:sw.lows,right,i,entry,2*risk,d);
    const range=sb.high-sb.low,wick=d>0?(Math.min(sb.open,sb.close)-sb.low)/range:(sb.high-Math.max(sb.open,sb.close))/range;
    const checks:Check[]=[
     chk(`Price swept ${d>0?'below':'above'} the ${x.label} at ${fmtP(x.ref)}`,true),
     chk(`${d>0?'Lower':'Upper'} wick is ${(wick*100).toFixed(0)}% of the candle (needs ≥ ${wMin*100}%)`,wick>=wMin),
     chk(`Sweep candle closed back ${d>0?'above':'below'} the level`,true),
     chk('M5 and M15 do not both strongly contradict',!contra),
     costCheck(ctx,risk,a[i]!),
     chk(`A completed candle closed ${d>0?'above the sweep high':'below the sweep low'} within ${within} candles`,x.confirmed,'confirm'),
    ];
    const ok=checks.every(k=>k.ok);
    return {dir:dirOf(d),checks,trigger:ok&&x.confirmed,atr:a[i],stop,tp1:entry+d*risk,tp2:entry+d*2*risk,tp3:struct??undefined};
   },
   indicators:i=>({close:c[i],ema21:num(e21[i]),atr14:num(a[i]),m5_close:num(m5(i)?.close),m15_close:num(m15(i)?.close)}),
   details:()=>[{label:'Pattern',value:'Price-action liquidity sweep. Not proof of institutional order activity.'},...(lastSweeps[0]?[{label:'Latest sweep',value:`${pktTime(bars[lastSweeps[0].s].timestamp)} · ${lastSweeps[0].label} ${fmtP(lastSweeps[0].ref)}`}]:[]),costDetail(ctx),...goldNote(ctx)],
   overlays});
 },
};

// ================================================================ MP-M3-01 EMA 9/20/50 momentum
export const m301:StrategyDef={
 id:'mp-m3-01-ema-momentum',name:'EMA 9/20/50 Momentum',category:'Momentum trend continuation',family:'momentum',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M3'],defaultTf:'M3',htfNeeded:['M15','H1'],
 defaults:{fast:9,mid:20,slow:50,slopeLook:5,rsiBull:52,pullbackLook:5,stopAtr:1.2,stopMode:0,h1AdxStrong:25,cooldown:3,...COST},
 bounds:{fast:[3,20],mid:[10,40],slow:[30,100],slopeLook:[2,15],rsiBull:[50,60],pullbackLook:[2,10],stopAtr:[0.5,4],stopMode:[0,1],h1AdxStrong:[15,50],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE}`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Bullish: EMA 9 > EMA 20 > EMA 50 with EMA 50 rising; price pulled back to EMA 9/20 within 5 candles; RSI > 52; MACD histogram positive; a completed bullish candle closes back above EMA 9; M15 supports (close above its EMA 50).','Rejected when H1 strongly contradicts (opposite trend with ADX ≥ 25).','Stop 1.2 ATR (or structure-based when stopMode = 1). TP1 1R, TP2 2R, TP3 3R. Three-candle cooldown; no repeat signals from unchanged EMA alignment.','Bearish is the mirror image (RSI < 48).'],
 evaluate(ctx){
  const m15=htfSide(ctx,'M15',50),h1=ctx.htf.H1;if(!m15||!h1||h1.length<60)return unavailable('insufficient-data','Needs completed M15 and H1 candles for confirmation.');
  const bars=ctx.bars,I=indFor(bars),f=I.ema(P(ctx,'fast')),m=I.ema(P(ctx,'mid')),s=I.ema(P(ctx,'slow')),r=I.rsi(14),M=I.macd(),a=I.atr(14),c=I.close,H=indFor(h1),h1e20=H.ema(20),h1e50=H.ema(50),h1x=H.adx(14),sl=P(ctx,'slopeLook'),look=P(ctx,'pullbackLook');
  const core=(i:number)=>{
   const up=f[i]!>m[i]!&&m[i]!>s[i]!,dn=f[i]!<m[i]!&&m[i]!<s[i]!;if(!up&&!dn)return {dir:0 as 0|1|-1,ok:false,checks:[] as Check[]};
   const d:1|-1=up?1:-1,slope=d*(s[i]!-s[i-sl]!)>0;
   let pull=false,dip=false;for(let k=1;k<=look;k++){const j=i-k;pull=pull||(d>0?bars[j].low<=f[j]!:bars[j].high>=f[j]!);dip=dip||(d>0?c[j]<=f[j]!:c[j]>=f[j]!);}
   const rs=r[i]!,rsOk=d>0?rs>P(ctx,'rsiBull'):rs<100-P(ctx,'rsiBull'),macdOk=d*M.hist[i]!>0,candle=(d>0?c[i]>bars[i].open:c[i]<bars[i].open)&&d*(c[i]-f[i]!)>0&&dip;
   const x15=m15(i),hj=htfIndex(bars,i,ctx.tf,h1,'H1'),h1Dir=hj>=0&&h1e50[hj]!==null?(h1e20[hj]!>h1e50[hj]!&&h1[hj].close>h1e50[hj]!?1:h1e20[hj]!<h1e50[hj]!&&h1[hj].close<h1e50[hj]!?-1:0):0;
   const h1Strong=hj>=0&&h1x.adx[hj]!==null&&h1x.adx[hj]!>=P(ctx,'h1AdxStrong'),h1Bad=h1Dir===-d&&h1Strong;
   let stop:number;
   if(P(ctx,'stopMode')===1){let ext=d>0?Infinity:-Infinity;for(let j=i-look;j<=i;j++)ext=d>0?Math.min(ext,bars[j].low):Math.max(ext,bars[j].high);stop=ext-d*0.2*a[i]!;}
   else stop=c[i]-d*P(ctx,'stopAtr')*a[i]!;
   const risk=Math.abs(c[i]-stop);
   const checks:Check[]=[
    chk(`EMA ${P(ctx,'fast')} ${d>0?'>':'<'} ${P(ctx,'mid')} ${d>0?'>':'<'} ${P(ctx,'slow')}`,true),
    chk(`EMA ${P(ctx,'slow')} slopes ${d>0?'up':'down'} over ${sl} candles`,slope),
    chk(`Price pulled back to EMA ${P(ctx,'fast')}/${P(ctx,'mid')} within ${look} candles`,pull),
    chk(`RSI ${rs.toFixed(0)} ${d>0?'above':'below'} ${d>0?P(ctx,'rsiBull'):100-P(ctx,'rsiBull')}`,rsOk),
    chk(`MACD histogram ${d>0?'positive':'negative'}`,macdOk),
    chk(`M15 close ${d>0?'above':'below'} its EMA 50`,!!x15&&x15.dir===d),
    chk('H1 does not strongly contradict',!h1Bad),
    costCheck(ctx,risk,a[i]!),
    chk(`Completed ${dirName(d)} candle closed back ${d>0?'above':'below'} EMA ${P(ctx,'fast')} after dipping through it`,candle,'confirm'),
   ];
   return {dir:d,ok:checks.every(k=>k.ok),checks,stop,risk};
  };
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),35)+sl+look+2,validBars:2,lifeBars:10,cooldown:P(ctx,'cooldown'),transitions:true,riskModel:`Risk model: ${P(ctx,'stopMode')===1?'structure stop':`${P(ctx,'stopAtr')} ATR stop`}; TP 1R / 2R / 3R.`,note:COST_NOTE,
   at:(i):Point=>{
    const x=core(i);if(!x.dir)return {dir:'NEUTRAL',checks:[],trigger:false};
    const e=c[i],R=x.risk!;
    return {dir:dirOf(x.dir),checks:x.checks,trigger:x.ok&&!core(i-1).ok,atr:a[i],stop:x.stop,tp1:e+x.dir*R,tp2:e+x.dir*2*R,tp3:e+x.dir*3*R};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_mid:num(m[i]),ema_slow:num(s[i]),rsi14:num(r[i]),macd_hist:num(M.hist[i]),atr14:num(a[i])}),
   details:()=>[costDetail(ctx),...goldNote(ctx)],
   overlays:[lineOverlay(bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(bars,m,`EMA ${P(ctx,'mid')}`,'#7cb7ff'),lineOverlay(bars,s,`EMA ${P(ctx,'slow')}`,'#b58cff')]});
 },
};

// ================================================================ MP-M3-02 three-minute opening range breakout
const TZ={london:'Europe/London',ny:'America/New_York'};
const ymd=(t:number,tz:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
/** Start (UTC ms) of today's session reference time in `tz`, or null on local weekends. Daylight saving is handled by zonedToUtc. */
export function sessionStart(t:number,tz:string,h:number,m:number):number|null{
 const [y,mo,d]=ymd(t,tz).split('-').map(Number),dow=new Date(Date.UTC(y,mo-1,d)).getUTCDay();
 if(dow===0||dow===6)return null;
 return zonedToUtc(y,mo,d,h,m,tz);
}
export const m302:StrategyDef={
 id:'mp-m3-02-opening-range',name:'3-Minute Opening Range Breakout',category:'Session breakout',family:'session',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M3'],defaultTf:'M3',htfNeeded:[],
 defaults:{londonHour:8,londonMin:0,nyHour:9,nyMin:30,sessions:0,entryMode:0,stopMode:0,windowMin:30,vwapFilter:0,volFilter:0,volMult:1.2,atrBuffer:0.2,...COST},
 bounds:{londonHour:[0,23],londonMin:[0,59],nyHour:[0,23],nyMin:[0,59],sessions:[0,2],entryMode:[0,1],stopMode:[0,1],windowMin:[6,120],vwapFilter:[0,1],volFilter:[0,1],volMult:[1,5],atrBuffer:[0,2],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE} London 08:00 (Europe/London) and New York 09:30 (America/New_York) are configurable REFERENCE times, not universal opening times for Bitcoin or Gold. Weekend sessions are skipped.`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('3-Minute ORB (TradingView, reference only)','https://www.tradingview.com/script/xgmdG3Gv-3-Minute-ORB/'),ref('VWAP opening-range pullback (TradingView, reference only)','https://www.tradingview.com/script/75epRRh2-VWAP-ORB-Pullback-Strategy/')],
 rules:['Opening range = the first completed M3 candle starting at the session reference time (London 08:00 / New York 09:30, IANA time zones, daylight saving handled).','Entry window: 30 minutes after the range completes. At most one confirmed setup per session.','Immediate mode: the first completed M3 candle closing beyond the range. Retest mode: after that, price returns to the broken boundary and a candle closes back beyond it.','Closing back inside the range before confirmation flags a false breakout.','Optional VWAP and volume filters. Stop: opposite side of the range, or the breakout/retest candle extreme + ATR buffer. TP1 1R, TP2 2R, TP3 3R.','All session times are shown in Pakistan Standard Time.'],
 evaluate(ctx){
  const bars=ctx.bars,I=indFor(bars),a=I.atr(14),c=I.close,V=bars.every(b=>b.volume!==null)?vwap(bars):bars.map(()=>null),vs=volumeSma(bars,20),step=TF_MS.M3;
  const sess=[{name:'London',tz:TZ.london,h:P(ctx,'londonHour'),m:P(ctx,'londonMin')},{name:'New York',tz:TZ.ny,h:P(ctx,'nyHour'),m:P(ctx,'nyMin')}].filter((_,k)=>P(ctx,'sessions')===0||P(ctx,'sessions')===k+1);
  const window=P(ctx,'windowMin')*60_000,mode=P(ctx,'entryMode');
  type Orb={name:string;st:number;idx:number;hi:number;lo:number};
  const orbAt=(i:number):Orb|null=>{
   const t=bars[i].timestamp;
   for(const s of sess){
    const st=sessionStart(t,s.tz,s.h,s.m);if(st===null||t<st||t>st+step+window)continue;
    const idx=i-(t-st)/step;if(!Number.isInteger(idx)||idx<0||bars[idx].timestamp!==st)continue;
    return {name:s.name,st,idx,hi:bars[idx].high,lo:bars[idx].low};
   }
   return null;
  };
  const volOk=(i:number)=>!P(ctx,'volFilter')||(vs[i-1]!==null&&bars[i].volume!==null&&bars[i].volume!>P(ctx,'volMult')*vs[i-1]!);
  const vwapOk=(i:number,d:1|-1)=>!P(ctx,'vwapFilter')||(V[i]!==null&&d*(c[i]-V[i]!)>0);
  /** All state of the current session's range at candle i. */
  const state=(i:number)=>{
   const o=orbAt(i);if(!o)return null;
   if(i<=o.idx)return {o,phase:'forming' as const};
   let first:{j:number;d:1|-1}|null=null;
   for(let j=o.idx+1;j<=i&&!first;j++){if(c[j]>o.hi)first={j,d:1};else if(c[j]<o.lo)first={j,d:-1};}
   if(!first)return {o,phase:'waiting' as const};
   const d=first.d;let falseB=false,retest=-1;
   for(let k=first.j+1;k<=i;k++){
    const inside=d>0?c[k]<=o.hi:c[k]>=o.lo;if(inside&&retest<0){falseB=true;break;}
    const tol=0.1*a[k]!,touch=d>0?bars[k].low<=o.hi+tol:bars[k].high>=o.lo-tol;
    if(retest<0&&touch&&(d>0?c[k]>o.hi:c[k]<o.lo))retest=k;
   }
   return {o,phase:'broken' as const,first,d,falseB,retest};
  };
  const lastOrb=(()=>{for(let i=bars.length-1;i>=Math.max(0,bars.length-400);i--){const o=orbAt(i);if(o)return o;}return null;})();
  const overlays:Overlay[]=[];
  if(lastOrb)overlays.push({kind:'zone',label:`${lastOrb.name} opening range`,fromTime:lastOrb.st,top:lastOrb.hi,bottom:lastOrb.lo,tone:'range'},{kind:'level',label:`OR high ${fmtP(lastOrb.hi)}`,price:lastOrb.hi,color:'#45d6a1'},{kind:'level',label:`OR low ${fmtP(lastOrb.lo)}`,price:lastOrb.lo,color:'#ff7888'});
  return runBuilt(ctx,{warmup:20,validBars:2,lifeBars:10,cooldown:0,transitions:true,riskModel:`Risk model: ${P(ctx,'stopMode')===1?'breakout/retest candle extreme + ATR buffer':'opposite side of the opening range'}; TP 1R / 2R / 3R.`,note:COST_NOTE,
   falseBreakout:i=>{const x=state(i);return x&&x.phase==='broken'&&x.falseB?(x.d>0?'bull-trap':'bear-trap'):'none';},
   customEvent:i=>{const x=state(i);if(!x||x.phase!=='broken')return null;
    if(x.falseB&&x.first.j<i)return {key:`orb-false:${x.o.st}`,title:`${x.o.name} opening-range false breakout: price closed back inside the range`,kind:'risk'};
    if(x.first.j===i)return {key:`orb-break:${x.o.st}`,title:`${x.o.name} opening-range breakout (${x.d>0?'above the high':'below the low'}), checking confirmation`,kind:x.d>0?'bull':'bear'};
    return null;},
   at:(i):Point=>{
    const x=state(i);
    if(!x)return {dir:'NEUTRAL',checks:[],trigger:false};
    if(x.phase==='forming'||x.phase==='waiting')return {dir:'NEUTRAL',checks:[chk(`${x.o.name} opening range ${fmtP(x.o.lo)}–${fmtP(x.o.hi)} is complete`,x.phase==='waiting'),chk('Waiting for a completed M3 candle to close beyond the range',false,'confirm')],trigger:false};
    const d=x.d,o=x.o,sig=mode===1?x.retest:x.first.j;
    const e=c[i],sb=sig>=0?sig:i;
    const stop=P(ctx,'stopMode')===1?(d>0?Math.min(bars[sb].low,bars[x.first.j].low):Math.max(bars[sb].high,bars[x.first.j].high))-d*P(ctx,'atrBuffer')*a[i]!:(d>0?o.lo:o.hi),risk=Math.abs(e-stop);
    const checks:Check[]=[
     chk(`${o.name} opening range ${fmtP(o.lo)}–${fmtP(o.hi)} is complete`,true),
     chk(`A completed M3 candle closed ${d>0?'above the range high':'below the range low'}`,true),
     chk('Price has not closed back inside the range',!x.falseB),
     chk(`VWAP supports the direction${P(ctx,'vwapFilter')?'':' (filter off)'}`,vwapOk(sig>=0?sig:i,d)),
     chk(`Volume confirms${P(ctx,'volFilter')?'':' (filter off)'}`,volOk(sig>=0?sig:i)),
     costCheck(ctx,risk,a[i]!),
     chk(mode===1?'Retest of the broken boundary confirmed continuation':'Breakout candle closed beyond the range',mode===1?x.retest>=0:true,'confirm'),
    ];
    const ok=checks.every(k=>k.ok)&&risk>0&&sig===i;
    return {dir:dirOf(d),checks,trigger:ok,atr:a[i],stop,tp1:e+d*risk,tp2:e+d*2*risk,tp3:e+d*3*risk};
   },
   indicators:i=>{const o=orbAt(i)??lastOrb;return {close:c[i],or_high:num(o?.hi),or_low:num(o?.lo),vwap:num(V[i]),atr14:num(a[i])};},
   details:i=>{
    const out=[{label:'Entry mode',value:mode===1?'Retest of the broken boundary':'Immediate (first confirmed breakout close)'},costDetail(ctx)];
    for(const s of sess){const st=sessionStart(bars[i].timestamp,s.tz,s.h,s.m);if(st!==null)out.push({label:`${s.name} reference time today`,value:`${pktTime(st)} (${s.h.toString().padStart(2,'0')}:${s.m.toString().padStart(2,'0')} ${s.tz})`});}
    const x=state(i);out.push({label:'Session state',value:!x?'Outside every entry window (watching for the next session)':x.phase==='forming'?'Opening range still forming':x.phase==='waiting'?'Range complete, waiting for a breakout':x.falseB?'False breakout (closed back inside the range)':`Breakout ${x.d>0?'above':'below'} confirmed ${mode===1&&x.retest<0?'(awaiting retest)':''}`});
    return [...out,...goldNote(ctx)];
   },
   overlays});
 },
};

// ================================================================ MP-M3-03 Supertrend + ADX momentum
export const m303:StrategyDef={
 id:'mp-m3-03-supertrend-adx',name:'Supertrend & ADX Momentum',category:'Trend following',family:'trend',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M3'],defaultTf:'M3',htfNeeded:['M15'],
 defaults:{atrPeriod:10,mult:3,adxPeriod:14,adxMin:25,emaLen:50,maxRiskAtr:4,holdBars:30,cooldown:3,...COST},
 bounds:{atrPeriod:[3,30],mult:[1,6],adxPeriod:[5,40],adxMin:[10,50],emaLen:[20,100],maxRiskAtr:[1,10],holdBars:[5,200],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE}`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Bullish: Supertrend (10, 3) flips from bearish to bullish on a completed candle; close above EMA 50; ADX(14) above 25; +DI above −DI; M15 trend bullish or neutral.','Stop: the confirmed Supertrend band. Rejected when the band is on the wrong side or farther than the risk limit (4 ATR).','TP1 1.5R, TP2 2R. Optional exit: the Supertrend flips back. The initial stop is never widened.','A signal expires after the configured holding time (30 candles).','Bearish is the mirror image.'],
 exit:ctx=>{const st=indFor(ctx.bars).st(P(ctx,'atrPeriod'),P(ctx,'mult'));return {long:i=>st.dir[i]===-1&&st.dir[i-1]===1,short:i=>st.dir[i]===1&&st.dir[i-1]===-1};},
 evaluate(ctx){
  const m15=ctx.htf.M15;if(!m15||m15.length<60)return unavailable('insufficient-data','Needs completed M15 candles for the trend check.');
  const bars=ctx.bars,I=indFor(bars),st=I.st(P(ctx,'atrPeriod'),P(ctx,'mult')),X=I.adx(P(ctx,'adxPeriod')),e=I.ema(P(ctx,'emaLen')),a=I.atr(14),c=I.close,H=indFor(m15),h20=H.ema(20),h50=H.ema(50);
  const m15dir=(i:number)=>{const j=htfIndex(bars,i,ctx.tf,m15,'M15');if(j<0||h50[j]===null)return null;return h20[j]!>h50[j]!&&m15[j].close>h50[j]!?1:h20[j]!<h50[j]!&&m15[j].close<h50[j]!?-1:0;};
  return runBuilt(ctx,{warmup:2*P(ctx,'adxPeriod')+P(ctx,'emaLen'),validBars:2,lifeBars:P(ctx,'holdBars'),cooldown:P(ctx,'cooldown'),transitions:true,riskModel:'Risk model: confirmed Supertrend band as the stop; TP 1.5R / 2R; optional exit on a Supertrend flip.',note:COST_NOTE,
   at:(i):Point=>{
    const sd=st.dir[i];if(sd===null)return {dir:'NEUTRAL',checks:[],trigger:false};
    const d:1|-1=sd===1?1:-1,flip=st.dir[i-1]!==null&&st.dir[i-1]!==sd,strong=X.adx[i]!>=P(ctx,'adxMin'),di=d>0?X.pdi[i]!>X.mdi[i]!:X.mdi[i]!>X.pdi[i]!,mt=m15dir(i);
    const stop=st.line[i]!,entry=c[i],risk=Math.abs(entry-stop),rightSide=d>0?stop<entry:stop>entry,inLimit=risk<=P(ctx,'maxRiskAtr')*a[i]!;
    const checks:Check[]=[
     chk(`Price ${d>0?'above':'below'} EMA ${P(ctx,'emaLen')}`,d*(c[i]-e[i]!)>0),
     chk(`ADX ${X.adx[i]!.toFixed(0)} above ${P(ctx,'adxMin')}`,strong),
     chk(`${d>0?'+DI above −DI':'−DI above +DI'}`,di),
     chk(`M15 trend is ${d>0?'bullish':'bearish'} or neutral`,mt!==null&&mt!==-d),
     chk('Supertrend band is on the correct side of price and within the risk limit',rightSide&&inLimit),
     costCheck(ctx,risk,a[i]!),
     chk(`Supertrend flipped ${d>0?'bullish':'bearish'} on this completed candle`,flip,'confirm'),
    ];
    return {dir:dirOf(d),checks,trigger:checks.every(k=>k.ok),atr:a[i],stop,tp1:entry+d*1.5*risk,tp2:entry+d*2*risk};
   },
   indicators:i=>({close:c[i],supertrend:num(st.line[i]),adx:num(X.adx[i]),plus_di:num(X.pdi[i]),minus_di:num(X.mdi[i]),ema50:num(e[i]),atr14:num(a[i])}),
   details:()=>[{label:'Optional exit',value:'Close the idea when Supertrend flips against it (measured separately in the backtest). The initial stop is never widened.'},costDetail(ctx),...goldNote(ctx)],
   overlays:[lineOverlay(bars,st.line,'Supertrend','#45d6a1'),lineOverlay(bars,e,`EMA ${P(ctx,'emaLen')}`,'#7cb7ff')]});
 },
};

// ================================================================ MP-M3-04 Bollinger / Keltner squeeze
export type SqueezeState='No squeeze'|'Squeeze developing'|'Squeeze active'|'Breakout pending'|'Bullish breakout confirmed'|'Bearish breakout confirmed'|'False breakout';
export const m304:StrategyDef={
 id:'mp-m3-04-volatility-squeeze',name:'Bollinger & Keltner Volatility Squeeze',category:'Volatility breakout',family:'breakout',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['M3'],defaultTf:'M3',htfNeeded:['M15','H1'],
 defaults:{minSqueeze:3,breakWindow:3,rsiBull:55,emaLen:50,useVolume:1,pendingAtr:0.5,atrBuffer:0.25,cooldown:5,...COST},
 bounds:{minSqueeze:[2,20],breakWindow:[1,8],rsiBull:[50,70],emaLen:[20,100],useVolume:[0,1],pendingAtr:[0.1,3],atrBuffer:[0,2],cooldown:[0,30],...COST_B},
 verification:'proposed',sourceNote:`${NOTE} ${COST_NOTE}`,enabledByDefault:true,consensus:false,version:'1.0.0',
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Squeeze: Bollinger Bands (20, 2) sit inside the Keltner Channel (EMA 20, ATR 20 × 1.5) for at least 3 consecutive completed candles.','Bullish: the squeeze ends and a candle closes above the consolidation high within 3 candles, with expanding bandwidth, RSI > 55, price above EMA 50 and (optionally) volume above its 20-candle average.','Closing back inside the consolidation before confirmation is a false breakout.','Stop beyond the opposite consolidation boundary + 0.25 ATR. TP1 1R, TP2 2R, TP3 3R. M15/H1 are informational context.','Bearish is the mirror image.'],
 evaluate(ctx){
  const bars=ctx.bars,I=indFor(bars),B=I.bb(20,2),K=keltner(bars,20,20,1.5),a=I.atr(14),r=I.rsi(14),e=I.ema(P(ctx,'emaLen')),c=I.close,vs=volumeSma(bars,20),hasVol=bars.every(b=>b.volume!==null),minSq=P(ctx,'minSqueeze'),win=P(ctx,'breakWindow');
  const sq=bars.map((_,i)=>B.upper[i]!==null&&K.upper[i]!==null&&B.upper[i]!<K.upper[i]!&&B.lower[i]!>K.lower[i]!);
  const runLen=(i:number)=>{let n=0;for(let j=i;j>=0&&sq[j];j--)n++;return n;};
  const rangeOf=(end:number,len:number)=>{let hi=-Infinity,lo=Infinity;for(let j=end-len+1;j<=end;j++){hi=Math.max(hi,bars[j].high);lo=Math.min(lo,bars[j].low);}return {hi,lo};};
  /** Everything about the squeeze at candle i. */
  const info=(i:number)=>{
   if(i<30)return {state:'No squeeze' as SqueezeState};
   if(sq[i]){const n=runLen(i),rg=rangeOf(i,n);
    if(n<minSq)return {state:'Squeeze developing' as SqueezeState,run:n};
    const near=Math.min(Math.abs(rg.hi-c[i]),Math.abs(c[i]-rg.lo))<=P(ctx,'pendingAtr')*a[i]!;
    return {state:(near?'Breakout pending':'Squeeze active') as SqueezeState,run:n,hi:rg.hi,lo:rg.lo};}
   // squeeze has ended: look for the run that ended within `win` candles
   for(let k=1;k<=win+1&&i-k>=0;k++){
    const p=i-k;if(!sq[p])continue;
    const n=runLen(p);if(n<minSq)return {state:'No squeeze' as SqueezeState};
    const rg=rangeOf(p,n),e0=p+1;
    for(let j=e0;j<=i;j++){
     const up=c[j]>rg.hi,dn=c[j]<rg.lo;if(!up&&!dn)continue;
     const d:1|-1=up?1:-1,bwUp=B.bandwidth[j]!>B.bandwidth[j-1]!,rs=d>0?r[j]!>P(ctx,'rsiBull'):r[j]!<100-P(ctx,'rsiBull'),trend=d*(c[j]-e[j]!)>0;
     const volOk=!P(ctx,'useVolume')||!hasVol||(vs[j-1]!==null&&bars[j].volume!>vs[j-1]!);
     const good=bwUp&&rs&&trend&&volOk;
     let back=false;for(let q=j+1;q<=i;q++)if(c[q]<=rg.hi&&c[q]>=rg.lo)back=true;
     if(good&&j===i)return {state:(d>0?'Bullish breakout confirmed':'Bearish breakout confirmed') as SqueezeState,run:n,hi:rg.hi,lo:rg.lo,d,j,fresh:true,checks:{bwUp,rs,trend,volOk}};
     if(good)return {state:(d>0?'Bullish breakout confirmed':'Bearish breakout confirmed') as SqueezeState,run:n,hi:rg.hi,lo:rg.lo,d,j,fresh:false,checks:{bwUp,rs,trend,volOk}};
     return {state:(back||(!good&&j<i&&c[i]<=rg.hi&&c[i]>=rg.lo)?'False breakout':'Breakout pending') as SqueezeState,run:n,hi:rg.hi,lo:rg.lo,d,j,fresh:false,checks:{bwUp,rs,trend,volOk}};
    }
    return {state:'Breakout pending' as SqueezeState,run:n,hi:rg.hi,lo:rg.lo,pending:true};
   }
   return {state:'No squeeze' as SqueezeState};
  };
  const h15=htfSide(ctx,'M15',50),h1=htfSide(ctx,'H1',50);
  return runBuilt(ctx,{warmup:40,validBars:2,lifeBars:10,cooldown:P(ctx,'cooldown'),transitions:false,riskModel:'Risk model: opposite consolidation boundary + 0.25 ATR; TP 1R / 2R / 3R.',note:COST_NOTE,
   falseBreakout:i=>{const x=info(i);return x.state==='False breakout'&&'d' in x&&x.d?(x.d>0?'bull-trap':'bear-trap'):'none';},
   customEvent:i=>{
    const x=info(i),prev=info(i-1);
    if(x.state==='Squeeze active'&&'run' in x&&x.run===minSq&&prev.state!=='Squeeze active'&&prev.state!=='Breakout pending')return {key:`squeeze:${bars[i].timestamp}`,title:'volatility squeeze is active (price is compressing; direction unknown)',kind:'regime'};
    if(x.state==='False breakout'&&prev.state!=='False breakout')return {key:`false:${bars[i].timestamp}`,title:'squeeze false breakout: price closed back inside the consolidation',kind:'risk'};
    return null;
   },
   at:(i):Point=>{
    const x=info(i);
    if(!('d' in x)||!x.d||x.state==='False breakout')return {dir:'NEUTRAL',checks:[],trigger:false};
    const d=x.d as 1|-1,ck=x.checks!,entry=c[i],stop=(d>0?x.lo!:x.hi!)-d*P(ctx,'atrBuffer')*a[i]!,risk=Math.abs(entry-stop);
    const checks:Check[]=[
     chk(`A squeeze of at least ${minSq} candles ended`,true),
     chk('Bollinger bandwidth is expanding',ck.bwUp),
     chk(`RSI ${d>0?'above':'below'} ${d>0?P(ctx,'rsiBull'):100-P(ctx,'rsiBull')}`,ck.rs),
     chk(`Price ${d>0?'above':'below'} EMA ${P(ctx,'emaLen')}`,ck.trend),
     chk(`Volume expansion${P(ctx,'useVolume')&&hasVol?'':' (not required)'}`,ck.volOk),
     costCheck(ctx,risk,a[i]!),
     chk(`Candle closed ${d>0?'above the consolidation high':'below the consolidation low'}`,true,'confirm'),
    ];
    return {dir:dirOf(d),checks,trigger:'fresh' in x&&!!x.fresh&&checks.every(k=>k.ok),atr:a[i],stop,tp1:entry+d*risk,tp2:entry+d*2*risk,tp3:entry+d*3*risk};
   },
   indicators:i=>({close:c[i],bb_bandwidth:num(B.bandwidth[i]),bb_upper:num(B.upper[i]),bb_lower:num(B.lower[i]),kc_upper:num(K.upper[i]),kc_lower:num(K.lower[i]),rsi14:num(r[i]),ema50:num(e[i]),squeeze_candles:sq[i]?runLen(i):0}),
   details:i=>{const x=info(i),h:{label:string;value:string}[]=[{label:'Squeeze state',value:x.state}];if('hi' in x&&x.hi!==undefined)h.push({label:'Consolidation range',value:`${fmtP(x.lo!)} – ${fmtP(x.hi!)}`});
    h.push({label:'M15 / H1 context (informational)',value:`${h15?.(i)?.dir===1?'M15 up':h15?.(i)?.dir===-1?'M15 down':'M15 n/a'} · ${h1?.(i)?.dir===1?'H1 up':h1?.(i)?.dir===-1?'H1 down':'H1 n/a'}`});
    return [...h,costDetail(ctx),...goldNote(ctx)];},
   overlays:[lineOverlay(bars,B.upper,'BB upper','#7cb7ff'),lineOverlay(bars,B.lower,'BB lower','#7cb7ff'),lineOverlay(bars,K.upper,'Keltner upper','#f7b955'),lineOverlay(bars,K.lower,'Keltner lower','#f7b955')]});
 },
};
export const MP_SHORT:StrategyDef[]=[m101,m102,m103,m104,m301,m302,m303,m304];
void (null as unknown as Series);void (null as unknown as StrategyResult);
