import {percentileRank} from './indicators';
import {chk,fmtP,htfIndex,indFor,lineOverlay,num,outcome,runBuilt,unavailable,type Built,type Point} from './engine';
import {zonedToUtc} from '../calendar';
import {TF_MS,type Check,type EvalCtx,type StrategyDef,type StrategyResult} from './types';

const SRC_PROPOSED='Original Indie/Pine source is not in this project, so this is a PROPOSED implementation of the rules described in the specification. Parity with the original has NOT been verified.';
const bullC=(b:{open:number;close:number})=>b.close>b.open;
const body=(b:{open:number;high:number;low:number;close:number})=>b.high===b.low?0:Math.abs(b.close-b.open)/(b.high-b.low);
const P=(ctx:EvalCtx,k:string)=>Number(ctx.params[k]);

// ---------------------------------------------------------------- EX-01
export const ex01:StrategyDef={
 id:'ex-01-ema-9-21',name:'EMA 9/21 Crossover',category:'Trend following',family:'trend',platform:'Exness Indie',assets:['BTC','GOLD'],timeframes:['M1','M5','M15','H1'],defaultTf:'M15',htfNeeded:[],
 defaults:{fast:9,slow:21,cooldown:3},bounds:{fast:[2,50],slow:[5,200],cooldown:[0,50]},
 verification:'proposed',sourceNote:SRC_PROPOSED,enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['Bullish: EMA 9 crosses above EMA 21 on a completed candle that closes above both averages.','Bearish: the mirror image.','Only the crossover candle triggers, so an existing trend never repeats the alert.','Exits are not defined in the spec: a generic risk model is used (stop 1.5 ATR, targets 1.5R / 3R).'],
 evaluate(ctx){
  const I=indFor(ctx.bars),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),a=I.atr(14),c=I.close;
  const b:Built={warmup:Math.max(P(ctx,'slow'),14)+1,validBars:2,lifeBars:12,cooldown:P(ctx,'cooldown'),riskModel:'Risk model: generic (proposed).',stateOnly:false,
   at:(i):Point=>{
    const fu=f[i]!>s[i]!,fd=f[i]!<s[i]!,crossUp=f[i-1]!<=s[i-1]!&&fu,crossDn=f[i-1]!>=s[i-1]!&&fd;
    const dir=fu?'BULLISH':fd?'BEARISH':'NEUTRAL';
    const checks:Check[]=dir==='BULLISH'?[chk('EMA 9 is above EMA 21',true),chk('Crossover happened on this completed candle',crossUp,'confirm'),chk('Candle closed above both averages',c[i]>f[i]!&&c[i]>s[i]!,'confirm')]
     :dir==='BEARISH'?[chk('EMA 9 is below EMA 21',true),chk('Crossover happened on this completed candle',crossDn,'confirm'),chk('Candle closed below both averages',c[i]<f[i]!&&c[i]<s[i]!,'confirm')]:[];
    return {dir,checks,trigger:(dir==='BULLISH'&&crossUp&&c[i]>f[i]!&&c[i]>s[i]!)||(dir==='BEARISH'&&crossDn&&c[i]<f[i]!&&c[i]<s[i]!),atr:a[i]};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_slow:num(s[i]),atr14:num(a[i])}),
   overlays:[lineOverlay(ctx.bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(ctx.bars,s,`EMA ${P(ctx,'slow')}`,'#7cb7ff')]};
  return runBuilt(ctx,b);
 },
};

// ---------------------------------------------------------------- EX-04 (G16 Gold M1 momentum)
export const ex04:StrategyDef={
 id:'ex-04-g16-momentum',name:'G16 Gold M1 Momentum Scalper',category:'Momentum / trend continuation',family:'momentum',platform:'Exness Indie',assets:['GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:[],
 defaults:{fast:9,slow:21,rsiPeriod:14,atrPeriod:14,slAtr:1.0,tpR:1.5,cooldown:5},bounds:{fast:[2,50],slow:[5,100],rsiPeriod:[2,50],atrPeriod:[2,50],slAtr:[0.3,5],tpR:[0.5,5],cooldown:[0,50]},
 verification:'proposed',sourceNote:SRC_PROPOSED+' RSI period 14, ATR period 14 and the 1.0×ATR stop multiplier are assumptions: they are not stated in the specification.',enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['Bullish: EMA 9 > EMA 21, a completed candle reclaims EMA 9 (closes back above it), RSI between 50 and 75.','Bearish: EMA 9 < EMA 21, candle loses EMA 9, RSI between 25 and 50.','Stop = ATR × multiplier; target = 1.5R; five-candle cooldown between signals.','Runs on PAXG M1 candles, a gold token, not XAU/USD spot.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),r=I.rsi(P(ctx,'rsiPeriod')),a=I.atr(P(ctx,'atrPeriod')),c=I.close,sl=P(ctx,'slAtr'),tr=P(ctx,'tpR');
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),P(ctx,'rsiPeriod'),P(ctx,'atrPeriod'))+2,validBars:2,lifeBars:20,cooldown:P(ctx,'cooldown'),riskModel:`Risk model: stop ${sl}×ATR, target ${tr}R (multiplier assumed).`,
   at:(i):Point=>{
    const up=f[i]!>s[i]!,dn=f[i]!<s[i]!,rs=r[i]!,reclaimUp=c[i]>f[i]!&&c[i-1]<=f[i-1]!,loseDn=c[i]<f[i]!&&c[i-1]>=f[i-1]!;
    const dir=up?'BULLISH':dn?'BEARISH':'NEUTRAL';
    const checks:Check[]=dir==='BULLISH'?[chk('EMA 9 above EMA 21',true),chk(`RSI ${rs.toFixed(0)} within 50–75`,rs>=50&&rs<=75),chk('Candle reclaimed EMA 9 (closed back above)',reclaimUp,'confirm')]
     :dir==='BEARISH'?[chk('EMA 9 below EMA 21',true),chk(`RSI ${rs.toFixed(0)} within 25–50`,rs>=25&&rs<=50),chk('Candle lost EMA 9 (closed back below)',loseDn,'confirm')]:[];
    const trig=checks.length>0&&checks.every(x=>x.ok),risk=sl*a[i]!,e=c[i],sgn=dir==='BULLISH'?1:-1;
    return {dir,checks,trigger:trig,atr:a[i],stop:e-sgn*risk,tp1:e+sgn*tr*risk,tp2:e+sgn*2*tr*risk};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_slow:num(s[i]),rsi:num(r[i]),atr:num(a[i])}),
   overlays:[lineOverlay(ctx.bars,f,'EMA 9','#f7b955'),lineOverlay(ctx.bars,s,'EMA 21','#7cb7ff')]});
 },
};

// ---------------------------------------------------------------- EX-05 (G19 v2 Gold M15 trend + false breakout)
export const ex05:StrategyDef={
 id:'ex-05-g19v2-trend',name:'G19 v2 Gold M15 Trend & False Breakout',category:'Trend continuation / false breakout',family:'trend',platform:'Exness Indie',assets:['GOLD'],timeframes:['M15'],defaultTf:'M15',htfNeeded:['H1'],
 defaults:{fast:9,slow:21,htfEma:50,rsiBull:53,rsiBear:47,pullbackLook:4,bodyMin:0.6,slAtr:1.2,tpAtr:1.8,cooldown:4},bounds:{fast:[2,50],slow:[5,100],htfEma:[10,200],rsiBull:[50,70],rsiBear:[30,50],pullbackLook:[1,10],bodyMin:[0.3,0.95],slAtr:[0.3,5],tpAtr:[0.3,8],cooldown:[0,50]},
 verification:'proposed',sourceNote:SRC_PROPOSED+' The "strong candle" definition (body ≥ 60% of range, closing beyond EMA 9) and the false-breakout definition below are assumptions.',enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['M15: EMA 9 vs EMA 21 sets direction; H1 close vs completed-H1 EMA 50 must agree.','RSI above 53 (bull) or below 47 (bear).','Pullback: within the last 4 candles price closed on the wrong side of EMA 9; then a completed strong candle (body ≥ 60% of range) closes back beyond EMA 9.','Stop 1.2 ATR, target 1.8 ATR (as specified).','False-breakout warning: in the last 3 candles price broke the prior 20-candle high/low intrabar but closed back inside (a trap).'],
 evaluate(ctx){
  const h1=ctx.htf.H1;if(!h1||h1.length<P(ctx,'htfEma')+2)return unavailable('insufficient-data','Needs completed H1 candles for the higher-timeframe filter.');
  const I=indFor(ctx.bars),H=indFor(h1),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),r=I.rsi(14),a=I.atr(14),c=I.close,he=H.ema(P(ctx,'htfEma')),bars=ctx.bars;
  const hAt=(i:number)=>htfIndex(bars,i,ctx.tf,h1,'H1');
  const trap=(i:number):'none'|'bull-trap'|'bear-trap'=>{
   for(let j=i;j>=Math.max(21,i-2);j--){let hh=-Infinity,ll=Infinity;for(let k=j-20;k<j;k++){hh=Math.max(hh,bars[k].high);ll=Math.min(ll,bars[k].low);}
    if(bars[j].high>hh&&bars[j].close<=hh)return 'bull-trap';if(bars[j].low<ll&&bars[j].close>=ll)return 'bear-trap';}
   return 'none';
  };
  const sl=P(ctx,'slAtr'),tp=P(ctx,'tpAtr'),look=P(ctx,'pullbackLook'),bm=P(ctx,'bodyMin');
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),21)+look+2,validBars:2,lifeBars:16,cooldown:P(ctx,'cooldown'),riskModel:`Risk model: stop ${sl}×ATR, target ${tp}×ATR (as specified).`,falseBreakout:trap,
   at:(i):Point=>{
    const j=hAt(i),hOk=j>=0&&he[j]!==null,hBull=hOk&&h1[j].close>he[j]!,hBear=hOk&&h1[j].close<he[j]!;
    const up=f[i]!>s[i]!,dn=f[i]!<s[i]!,dir=up?'BULLISH':dn?'BEARISH':'NEUTRAL',rs=r[i]!;
    let pull=false;for(let k=1;k<=look;k++)pull=pull||(dir==='BULLISH'?c[i-k]<f[i-k]!:c[i-k]>f[i-k]!);
    const strong=body(bars[i])>=bm&&(dir==='BULLISH'?bullC(bars[i])&&c[i]>f[i]!:!bullC(bars[i])&&c[i]<f[i]!);
    const checks:Check[]=dir==='BULLISH'?[chk('M15 EMA 9 above EMA 21',true),chk('H1 trend supports longs (close above H1 EMA 50)',hBull),chk(`RSI ${rs.toFixed(0)} above ${P(ctx,'rsiBull')}`,rs>P(ctx,'rsiBull')),chk('Recent pullback below EMA 9',pull),chk('Completed strong bullish candle back above EMA 9',strong,'confirm')]
     :dir==='BEARISH'?[chk('M15 EMA 9 below EMA 21',true),chk('H1 trend supports shorts (close below H1 EMA 50)',hBear),chk(`RSI ${rs.toFixed(0)} below ${P(ctx,'rsiBear')}`,rs<P(ctx,'rsiBear')),chk('Recent pullback above EMA 9',pull),chk('Completed strong bearish candle back below EMA 9',strong,'confirm')]:[];
    const sgn=dir==='BULLISH'?1:-1;
    return {dir,checks,trigger:checks.length>0&&checks.every(x=>x.ok),atr:a[i],stop:c[i]-sgn*sl*a[i]!,tp1:c[i]+sgn*tp*a[i]!};
   },
   indicators:i=>{const j=hAt(i);return {close:c[i],ema_fast:num(f[i]),ema_slow:num(s[i]),rsi:num(r[i]),atr:num(a[i]),h1_close:j>=0?h1[j].close:null,h1_ema50:j>=0?num(he[j]):null};},
   overlays:[lineOverlay(bars,f,'EMA 9','#f7b955'),lineOverlay(bars,s,'EMA 21','#7cb7ff')]});
 },
};

// ---------------------------------------------------------------- TV-01 (BTC EMA 9/20, 2-bar confirm, no open bias)
export const tv01:StrategyDef={
 id:'tv-01-btc-ema-9-20-confirm',name:'BTC EMA 9/20 (2-bar confirm, no open bias)',category:'Confirmed EMA crossover',family:'trend',platform:'TradingView',assets:['BTC'],timeframes:['M5','M15','M30','H1','H4'],defaultTf:'M15',htfNeeded:[],
 defaults:{fast:9,slow:20,confirmBars:2,cooldown:6},bounds:{fast:[2,50],slow:[5,100],confirmBars:[1,5],cooldown:[0,50]},
 verification:'proposed',sourceNote:SRC_PROPOSED+' "No open bias" is interpreted as: never signal merely because the scanner started inside an existing trend. The original timeframe is unknown, so it is configurable.',enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['A fresh cross of EMA 9 over EMA 20 starts a candidate.','Two consecutive completed candles must close on the new side of BOTH averages; the signal fires on the second.','No signal while already inside an older trend: only fresh crosses count.','Generic risk model (stop 1.5 ATR, 1.5R / 3R) since exits are not specified.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),a=I.atr(14),c=I.close,k=P(ctx,'confirmBars');
  const side=(i:number,d:1|-1)=>d*(f[i]!-s[i]!)>0&&d*(c[i]-f[i]!)>0&&d*(c[i]-s[i]!)>0;
  return runBuilt(ctx,{warmup:Math.max(P(ctx,'slow'),14)+k+1,validBars:2,lifeBars:12,cooldown:P(ctx,'cooldown'),riskModel:'Risk model: generic (proposed).',
   at:(i):Point=>{
    const dir=f[i]!>s[i]!?'BULLISH':f[i]!<s[i]!?'BEARISH':'NEUTRAL';if(dir==='NEUTRAL')return {dir,checks:[],trigger:false};
    const d=dir==='BULLISH'?1:-1;let all=true;for(let j=0;j<k;j++)all=all&&side(i-j,d);
    const fresh=d*(f[i-k]!-s[i-k]!)<=0;
    const checks:Check[]=[chk(`EMA ${P(ctx,'fast')} ${d>0?'above':'below'} EMA ${P(ctx,'slow')}`,true),chk('The cross is fresh (not an older trend)',fresh),chk(`${k} consecutive completed candles closed on the new side of both EMAs`,all,'confirm')];
    return {dir,checks,trigger:fresh&&all,atr:a[i]};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_slow:num(s[i]),atr14:num(a[i])}),
   overlays:[lineOverlay(ctx.bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(ctx.bars,s,`EMA ${P(ctx,'slow')}`,'#7cb7ff')]});
 },
};

// ---------------------------------------------------------------- TV-02 (BTC EMA 9/20 + 200 trend & ATR filter)
export const tv02:StrategyDef={
 id:'tv-02-btc-ema-200-atr',name:'BTC EMA 9/20 + 200 Trend & ATR Filter',category:'Trend-filtered momentum',family:'trend',platform:'TradingView',assets:['BTC'],timeframes:['M15','M30','H1','H4'],defaultTf:'H1',htfNeeded:[],
 defaults:{fast:9,slow:20,trend:200,atrRankMin:30,slAtr:1.5,tpR:2,cooldown:6},bounds:{fast:[2,50],slow:[5,100],trend:[50,300],atrRankMin:[0,95],slAtr:[0.3,5],tpR:[0.5,6],cooldown:[0,50]},
 verification:'proposed',sourceNote:SRC_PROPOSED+' The ATR filter (ATR must rank at or above the 30th percentile of the last 100 candles) and the stop/target multiples are assumptions.',enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['Bullish: EMA 9 > EMA 20, price above EMA 200, ATR passes the volatility filter, completed bullish candle closing above EMA 9.','Bearish: the mirror image.','Signals fire only on the transition into the setup, with a cooldown, so they do not repeat.','Stop 1.5×ATR, target 2R.'],
 evaluate(ctx){
  const I=indFor(ctx.bars),f=I.ema(P(ctx,'fast')),s=I.ema(P(ctx,'slow')),t=I.ema(P(ctx,'trend')),a=I.atr(14),c=I.close,bars=ctx.bars,sl=P(ctx,'slAtr'),tr=P(ctx,'tpR');
  const cond=(i:number,d:1|-1)=>d*(f[i]!-s[i]!)>0&&d*(c[i]-t[i]!)>0&&(percentileRank(a,i,100)??0)>=P(ctx,'atrRankMin')&&d*(bars[i].close-bars[i].open)>0&&d*(c[i]-f[i]!)>0;
  return runBuilt(ctx,{warmup:P(ctx,'trend')+2,validBars:2,lifeBars:16,cooldown:P(ctx,'cooldown'),riskModel:`Risk model: stop ${sl}×ATR, target ${tr}R (assumed).`,
   at:(i):Point=>{
    const dir=f[i]!>s[i]!&&c[i]>t[i]!?'BULLISH':f[i]!<s[i]!&&c[i]<t[i]!?'BEARISH':'NEUTRAL';if(dir==='NEUTRAL')return {dir,checks:[],trigger:false};
    const d=dir==='BULLISH'?1:-1,rank=percentileRank(a,i,100);
    const checks:Check[]=[chk(`EMA ${P(ctx,'fast')} ${d>0?'above':'below'} EMA ${P(ctx,'slow')}`,true),chk(`Price ${d>0?'above':'below'} EMA ${P(ctx,'trend')}`,true),chk(`ATR volatility filter passes (rank ${rank===null?'n/a':rank.toFixed(0)} ≥ ${P(ctx,'atrRankMin')})`,rank!==null&&rank>=P(ctx,'atrRankMin')),chk(`Completed ${d>0?'bullish':'bearish'} candle closing ${d>0?'above':'below'} EMA ${P(ctx,'fast')}`,d*(bars[i].close-bars[i].open)>0&&d*(c[i]-f[i]!)>0,'confirm')];
    const risk=sl*a[i]!;
    return {dir,checks,trigger:cond(i,d)&&!cond(i-1,d),atr:a[i],stop:c[i]-d*risk,tp1:c[i]+d*tr*risk,tp2:c[i]+d*2*tr*risk};
   },
   indicators:i=>({close:c[i],ema_fast:num(f[i]),ema_slow:num(s[i]),ema_trend:num(t[i]),atr14:num(a[i]),atr_rank:num(percentileRank(a,i,100))}),
   overlays:[lineOverlay(bars,f,`EMA ${P(ctx,'fast')}`,'#f7b955'),lineOverlay(bars,s,`EMA ${P(ctx,'slow')}`,'#7cb7ff'),lineOverlay(bars,t,`EMA ${P(ctx,'trend')}`,'#b58cff')]});
 },
};

// ---------------------------------------------------------------- EX-03 (G15 Gold M1 opening-range scalper, New York)
const nyParts=(ms:number)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',weekday:'short'}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return {y:+p.year,m:+p.month,d:+p.day,wd:p.weekday};};
export function evaluateG15(ctx:EvalCtx):StrategyResult{
 const bars=ctx.bars,now=ctx.now,{y,m,d,wd}=nyParts(now);
 const orStart=zonedToUtc(y,m,d,9,30),orEnd=orStart+60_000,winEnd=zonedToUtc(y,m,d,10,0);
 const ind={seconds_to_open:Math.round((orStart-now)/1000)};
 if(wd==='Sat'||wd==='Sun')return {...unavailable('market-closed','US equity session reference is closed at weekends (America/New_York).'),indicators:ind};
 if(now<orStart)return {...unavailable('monitoring',`Waiting for the 09:30 New York opening candle (in ${Math.floor((orStart-now)/60000)} min).`),indicators:ind};
 if(now<orEnd)return unavailable('warming-up','The 09:30–09:31 opening candle is still forming.');
 const or=bars.find(b=>b.timestamp===orStart);
 if(!or)return unavailable('insufficient-data','The 09:30 New York M1 candle is not in the loaded history.');
 const hi=or.high,lo=or.low;
 const overlays:StrategyResult['overlays']=[{kind:'zone',label:'Opening range',fromTime:orStart,top:hi,bottom:lo,tone:'range'},{kind:'level',label:'Range high',price:hi,color:'#45d6a1'},{kind:'level',label:'Range low',price:lo,color:'#ff7888'}];
 const window=bars.filter(b=>b.timestamp>=orEnd&&b.timestamp<winEnd);
 const brk=window.findIndex(b=>b.close>hi||b.close<lo);
 const base={indicators:{...ind,range_high:hi,range_low:lo,range_width:num(hi-lo)},overlays,history:[] as StrategyResult['history'],invalidations:[] as string[],conflicts:[] as string[],reasons:[] as string[]};
 const note='Reference session: 09:30 New York (US equities), not the official Gold market open. Maximum one setup per day. Runs on PAXG candles, not XAU/USD spot.';
 if(brk<0){
  const open=now<winEnd;
  return {...base,status:open?'monitoring':'expired',direction:'NEUTRAL',strength:null,levels:null,checks:[chk('Opening candle captured',true),chk('Completed close beyond the range (09:31–09:59 NY)',false,'confirm')],signalTime:null,expiresAt:winEnd,note:open?`Watching for the first confirmed breakout until 10:00 New York. ${note}`:`No confirmed breakout before 10:00 New York, so no setup today. ${note}`};
 }
 const b=window[brk],dir=b.close>hi?'BULLISH':'BEARISH',entry=b.close,stop=dir==='BULLISH'?lo:hi,R=Math.abs(entry-stop);
 if(R<=0)return {...base,status:'invalidated',direction:dir,strength:null,levels:null,checks:[],signalTime:b.timestamp,expiresAt:null,note:'Breakout candle closed with no usable risk distance.'};
 const sgn=dir==='BULLISH'?1:-1,tp1=entry+sgn*R,tp2=entry+sgn*2*R,idx=bars.indexOf(b),o=outcome(bars,idx,dir,stop,tp1);
 const status=o.result==='tp'?'tp-reached':o.result==='sl'?'sl-reached':(bars.length-1-idx)<=2?'confirmed':'active-paper-signal';
 overlays.push({kind:'zone',label:'Take-profit zone (1R–2R)',fromTime:b.timestamp,top:Math.max(entry,tp2),bottom:Math.min(entry,tp2),tone:'tp'},{kind:'zone',label:'Stop-loss zone',fromTime:b.timestamp,top:Math.max(entry,stop),bottom:Math.min(entry,stop),tone:'sl'},{kind:'marker',time:b.timestamp,position:dir==='BULLISH'?'below':'above',text:dir==='BULLISH'?'Breakout ↑':'Breakout ↓',tone:dir==='BULLISH'?'up':'down'});
 return {...base,status,direction:dir,strength:100,levels:{entry:num(entry)!,stopLoss:num(stop)!,takeProfit1:num(tp1)!,takeProfit2:num(tp2),takeProfit3:null,riskReward:1},
  checks:[chk('Opening candle captured',true),chk('Completed close beyond the range inside the 09:31–09:59 window',true,'confirm')],reasons:['Opening candle captured','First confirmed close beyond the opening range'],signalTime:b.timestamp,expiresAt:winEnd+3_600_000,
  history:[{time:b.timestamp,direction:dir,entry,stopLoss:stop,takeProfit1:tp1}],invalidations:[`Price ${dir==='BULLISH'?'falls back to':'rises back to'} ${fmtP(stop)}, the opposite side of the opening range`],note};
}
export const ex03:StrategyDef={
 id:'ex-03-g15-opening-range',name:'G15 Gold M1 Opening Range Scalper',category:'New York opening-range breakout',family:'session',platform:'Exness Indie',assets:['GOLD'],timeframes:['M1'],defaultTf:'M1',htfNeeded:[],
 defaults:{},bounds:{},verification:'proposed',sourceNote:SRC_PROPOSED+' Rules are those "previously discussed" in the specification.',enabledByDefault:true,consensus:true,version:'1.0.0-proposed',
 rules:['Opening candle = the 09:30–09:31 America/New_York M1 candle (DST handled automatically); record its high and low.','Watch 09:31–09:59 NY for the FIRST completed close above the high (bullish) or below the low (bearish).','Hypothetical stop on the opposite side of the range; targets at 1R and 2R.','Maximum one setup per day.'],
 evaluate:evaluateG15,
};
export const CUSTOM:StrategyDef[]=[ex01,ex03,ex04,ex05,tv01,tv02];
void TF_MS;
