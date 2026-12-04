import {donchian,swings} from './indicators';
import {chk,fmtP,htfIndex,indFor,lineOverlay,num,runBuilt,unavailable,type Point} from './engine';
import {TF_MS,type Bar,type Check,type Direction,type EvalCtx,type StrategyDef} from './types';

/**
 * MarketPulse weekly strategies (MP-W1-01…04). They describe the MAJOR trend and structure, so they must never be mixed with
 * M1/M3 scalping entries, and a weekly candle that is still forming never produces a confirmed signal (the orchestrator only
 * passes completed candles). Every parameter is experimental.
 */
const NOTE='MarketPulse research implementation. Weekly signals are rare, so a meaningful evaluation needs years of history; nothing here is evidence of profitability.';
const P=(ctx:EvalCtx,k:string)=>Number(ctx.params[k]);
const ref=(label:string,url:string)=>({label,url});
const WEEK=TF_MS.W1;
const dateOf=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const pct=(x:number|null)=>x===null?'n/a':`${x>=0?'+':''}${(x*100).toFixed(1)}%`;
const dirName=(d:number)=>d>0?'bullish':'bearish';
const dirOf=(d:number):Direction=>d>0?'BULLISH':d<0?'BEARISH':'NEUTRAL';

// ---------------------------------------------------------------- Stage analysis state machine
export type Stage=1|2|3|4;
export const STAGE_NAME:Record<Stage,string>={1:'Stage 1 · Basing',2:'Stage 2 · Advancing',3:'Stage 3 · Topping risk',4:'Stage 4 · Declining'};
export const STAGE_BIAS:Record<Stage,string>={1:'Neutral / Basing',2:'Bullish / Advancing',3:'Neutral / Topping risk',4:'Bearish / Declining'};
export type StageParams={len:number;slopeLook:number;flat:number;near:number;baseMin:number};
export type StageRun={series:(Stage|null)[];sma:(number|null)[];slope:(number|null)[]};

/**
 * Weinstein-inspired 30-week stage classification as a STATE MACHINE. A flat average is read through the previous regime
 * (flat after an advance = topping, flat after a decline = basing) instead of being classified on its own.
 * The flat-slope threshold (±1%) is a MarketPulse proposal, not an original Weinstein rule.
 */
export function stageSeries(bars:Bar[],p:StageParams):StageRun{
 const n=bars.length,sma:(number|null)[]=Array(n).fill(null),slope:(number|null)[]=Array(n).fill(null),series:(Stage|null)[]=Array(n).fill(null);
 let sum=0;for(let i=0;i<n;i++){sum+=bars[i].close;if(i>=p.len)sum-=bars[i-p.len].close;if(i>=p.len-1)sma[i]=sum/p.len;}
 let cur:Stage|null=null,start=0;
 for(let i=p.len-1+p.slopeLook;i<n;i++){
  const m=sma[i]!,prev=sma[i-p.slopeLook]!;if(!prev)continue;
  const sl=m/prev-1;slope[i]=sl;
  const c=bars[i].close,above=c>m,below=c<m,up=sl>p.flat,down=sl<-p.flat,near=Math.abs(c/m-1)<=p.near;
  const from=Math.max(0,Math.min(start,i-p.baseMin));let hi=-Infinity,lo=Infinity;
  for(let j=from;j<i;j++){hi=Math.max(hi,bars[j].high);lo=Math.min(lo,bars[j].low);}
  let next:Stage|null=cur;
  if(cur===null){if(above&&up)next=2;else if(below&&down)next=4;}
  else if(cur===1){if(above&&up&&c>hi)next=2;else if(below&&down&&c<lo)next=4;}
  else if(cur===2){if(below&&down&&c<lo)next=4;else if(!up&&(near||below))next=3;}
  else if(cur===3){if(above&&up&&c>hi)next=2;else if(below&&down&&c<lo)next=4;}
  else if(!down&&(near||above))next=1;
  if(next!==cur){cur=next;start=i;}
  series[i]=cur;
 }
 return {series,sma,slope};
}
/** Current stage, previous stage, how long it has lasted and when it began. */
export function stageInfo(bars:Bar[],run:StageRun){
 const n=bars.length,cur=run.series[n-1];
 if(cur===null||cur===undefined)return null;
 let s=n-1;while(s>0&&run.series[s-1]===cur)s--;
 let prev:Stage|null=null;for(let j=s-1;j>=0;j--){if(run.series[j]!==null&&run.series[j]!==cur){prev=run.series[j];break;}}
 return {stage:cur,previous:prev,weeks:n-s,since:bars[s].timestamp,startIndex:s};
}
export function nextStageConditions(stage:Stage,bars:Bar[],run:StageRun,p:StageParams):string{
 const n=bars.length,info=stageInfo(bars,run)!,from=Math.max(0,Math.min(info.startIndex,n-p.baseMin));let hi=-Infinity,lo=Infinity;
 for(let j=from;j<n;j++){hi=Math.max(hi,bars[j].high);lo=Math.min(lo,bars[j].low);}
 const f=`${(p.flat*100).toFixed(0)}%`;
 if(stage===1)return `To Stage 2: a weekly close above ${fmtP(hi)} (the base high) with price above the ${p.len}-week SMA and its slope above +${f}. To Stage 4: a close below ${fmtP(lo)}, under the SMA, with slope below −${f}.`;
 if(stage===2)return `To Stage 3: the SMA slope falls to +${f} or less while price sits near or below it. To Stage 4: a close below ${fmtP(lo)}, under the SMA, with slope below −${f}.`;
 if(stage===3)return `To Stage 2: a weekly close above ${fmtP(hi)} (the topping-range high) with SMA slope above +${f}. To Stage 4: a close below ${fmtP(lo)}, under the SMA, with slope below −${f}.`;
 return `To Stage 1: the SMA slope stops falling (above −${f}) and price returns to within ${(p.near*100).toFixed(0)}% of it.`;
}

// ---------------------------------------------------------------- EMA 10/20/40 regime
export type EmaRegime=1|-1|0;
export function emaRegimeSeries(bars:Bar[],a:number,b:number,c:number,rsiLen:number,slopeLook=4){
 const I=indFor(bars),e1=I.ema(a),e2=I.ema(b),e3=I.ema(c),r=I.rsi(rsiLen),out:(EmaRegime|null)[]=Array(bars.length).fill(null);
 for(let i=c+slopeLook;i<bars.length;i++){
  if(e3[i]===null||e3[i-slopeLook]===null||r[i]===null)continue;
  const cl=bars[i].close;
  out[i]=cl>e1[i]!&&e1[i]!>e2[i]!&&e2[i]!>e3[i]!&&e3[i]!>e3[i-slopeLook]!&&r[i]!>50?1:cl<e1[i]!&&e1[i]!<e2[i]!&&e2[i]!<e3[i]!&&e3[i]!<e3[i-slopeLook]!&&r[i]!<50?-1:0;
 }
 return {regime:out,e1,e2,e3,rsi:r};
}

// ---------------------------------------------------------------- Time-series momentum
export type MomLabel='Strong bullish'|'Bullish'|'Neutral or mixed'|'Bearish'|'Strong bearish';
export function tsmom(bars:Bar[],i:number,o:{w:[number,number,number];n:[number,number,number];neutral:number}){
 if(i<o.n[2])return null;
 const rets=o.n.map(k=>bars[i].close/bars[i-k].close-1),dirs=rets.map(x=>Math.abs(x)<=o.neutral?0:x>0?1:-1);
 const tot=o.w[0]+o.w[1]+o.w[2],score=tot>0?(o.w[0]*dirs[0]+o.w[1]*dirs[1]+o.w[2]*dirs[2])/tot:0;
 const label:MomLabel=score>=0.999?'Strong bullish':score>=0.5?'Bullish':score<=-0.999?'Strong bearish':score<=-0.5?'Bearish':'Neutral or mixed';
 return {rets,dirs,score:+score.toFixed(4),label};
}
const momDir=(l:MomLabel):Direction=>l==='Strong bullish'||l==='Bullish'?'BULLISH':l==='Strong bearish'||l==='Bearish'?'BEARISH':'NEUTRAL';

/** Weekly candles are only trustworthy when no week is missing in the recent window. */
export function weeklyGapFree(bars:Bar[],look=60){
 for(let i=Math.max(1,bars.length-look);i<bars.length;i++)if(bars[i].timestamp-bars[i-1].timestamp!==WEEK)return false;
 return true;
}

const STAGE_DEFAULTS={len:30,slopeLook:4,flat:0.01,near:0.1,baseMin:10};
const STAGE_BOUNDS:Record<string,[number,number]>={len:[10,60],slopeLook:[2,12],flat:[0.002,0.05],near:[0.02,0.3],baseMin:[4,40]};
const stageP=(ctx:EvalCtx):StageParams=>({len:P(ctx,'len'),slopeLook:P(ctx,'slopeLook'),flat:P(ctx,'flat'),near:P(ctx,'near'),baseMin:P(ctx,'baseMin')});

// ================================================================ MP-W1-01 30-week stage analysis
export const w101:StrategyDef={
 id:'mp-w1-01-stage-analysis',name:'30-Week Stage Analysis',category:'Long-term market regime',family:'trend',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['W1'],defaultTf:'W1',htfNeeded:['D1'],
 defaults:STAGE_DEFAULTS,bounds:STAGE_BOUNDS,verification:'proposed',consensus:false,enabledByDefault:true,version:'1.0.0',
 sourceNote:`${NOTE} Inspired by Stan Weinstein's Stage Analysis, originally for stocks; the adaptation to Bitcoin and Gold needs independent testing. The ±1% flat-slope threshold is a MarketPulse proposal, not a Weinstein rule. Optional volume confirmation is not implemented.`,
 sources:[ref('Stan Weinstein Stage Analysis (Robert Brain)','https://www.robertbrain.com/technicalanalysis/weinstein.html'),ref('Weinstein Stage Analysis indicators (ChartMill)','https://www.chartmill.com/documentation/technical-analysis/indicators/92-Weinstein-Stage-Analysis-Indicators')],
 rules:['SMA of the last 30 weekly closes; slope = SMA now ÷ SMA four weeks ago − 1; flat = within ±1% (proposal).','Stage 1 Basing (neutral): price consolidates near a flat average after a decline.','Stage 2 Advancing (bullish): close above the base high, above the SMA, slope positive.','Stage 3 Topping risk (neutral): the advance loses momentum and price consolidates near a flattening SMA.','Stage 4 Declining (bearish): close below support and the SMA, slope negative.','A state machine decides the stage, so a flat SMA is read through the previous regime. Only completed weekly candles are used.'],
 evaluate(ctx){
  const bars=ctx.bars,p=stageP(ctx);
  if(bars.length<p.len+p.slopeLook+10)return unavailable('insufficient-data',`Needs at least ${p.len+p.slopeLook+10} completed weekly candles, have ${bars.length}.`);
  const run=stageSeries(bars,p),sw=swings(bars,3,3),a=indFor(bars).atr(14),c=indFor(bars).close;
  const stageOf=(i:number)=>run.series[i];
  const info=stageInfo(bars,run);
  const overlays=[lineOverlay(bars,run.sma,`SMA ${p.len}`,'#f7b955',500)];
  return runBuilt(ctx,{warmup:p.len+p.slopeLook+1,validBars:0,lifeBars:0,cooldown:0,stateOnly:true,riskModel:'Weekly regime classifier: no trade levels.',note:'A broad market-regime classification. No speculative entry, stop or target zones are drawn.',
   customEvent:i=>{
    const s=stageOf(i),q=stageOf(i-1);if(s===null||s===undefined||q===null||q===undefined||s===q)return null;
    return {key:`stage:${bars[i].timestamp}:${s}`,title:`weekly stage transition ${STAGE_NAME[q]} → ${STAGE_NAME[s]} (${STAGE_BIAS[s]})`,kind:s===2?'bull':s===4?'bear':'regime'};
   },
   at:(i):Point=>{
    const s=stageOf(i);
    if(s===null||s===undefined)return {dir:'NEUTRAL',checks:[chk('Stage not resolved yet: the average has not shown a clear direction in the loaded history',false)],trigger:false};
    const sl=run.slope[i]!,above=c[i]>run.sma[i]!;
    const checks:Check[]=[chk(`${STAGE_NAME[s]}: ${STAGE_BIAS[s]}`,true),chk(`Price ${above?'above':'below'} the ${p.len}-week SMA`,s===2?above:s===4?!above:true),chk(`SMA slope ${pct(sl)} over ${p.slopeLook} weeks (flat threshold ±${(p.flat*100).toFixed(0)}%)`,s===2?sl>p.flat:s===4?sl<-p.flat:true)];
    return {dir:s===2?'BULLISH':s===4?'BEARISH':'NEUTRAL',checks,trigger:false,atr:a[i]};
   },
   indicators:i=>({close:c[i],sma30:num(run.sma[i]),sma_slope_pct:run.slope[i]===null?null:num(run.slope[i]!*100),weekly_atr14:num(a[i]),stage:stageOf(i)??null}),
   details:()=>{
    if(!info)return [{label:'Stage',value:'Not resolved yet (the average has shown no clear direction in the loaded history)'}];
    const hi=sw.highs.slice(-1)[0],lo=sw.lows.slice(-1)[0];
    return [{label:'Current stage',value:`${STAGE_NAME[info.stage]} (${STAGE_BIAS[info.stage]})`},{label:'Previous stage',value:info.previous?STAGE_NAME[info.previous]:'none in the loaded history'},
     {label:'Stage duration',value:`${info.weeks} week${info.weeks===1?'':'s'}`},{label:'Latest confirmed transition',value:`week of ${dateOf(info.since)}`},
     {label:'Weekly trend',value:info.stage===2?'Bullish':info.stage===4?'Bearish':'Neutral'},
     {label:'Important resistance',value:hi?`${fmtP(hi.price)} (swing high, week of ${dateOf(bars[hi.i].timestamp)})`:'n/a'},{label:'Important support',value:lo?`${fmtP(lo.price)} (swing low, week of ${dateOf(bars[lo.i].timestamp)})`:'n/a'},
     {label:'Needed for the next transition',value:nextStageConditions(info.stage,bars,run,p)}];
   },
   overlays});
 },
};

// ================================================================ MP-W1-02 weekly EMA 10/20/40 alignment
export const w102:StrategyDef={
 id:'mp-w1-02-ema-alignment',name:'Weekly EMA 10/20/40 Trend Alignment',category:'Long-term trend following',family:'trend',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['W1'],defaultTf:'W1',htfNeeded:['D1'],
 defaults:{fast:10,mid:20,slow:40,pullLook:3,atrBuffer:0.5,structLook:6,cooldown:4},bounds:{fast:[5,20],mid:[10,40],slow:[20,100],pullLook:[1,6],atrBuffer:[0,3],structLook:[3,12],cooldown:[0,20]},
 verification:'proposed',consensus:false,enabledByDefault:true,version:'1.0.0',
 sourceNote:`${NOTE} Entry refinement uses the completed daily candle at the weekly close (D1 close vs its EMA 20), a simplification of intra-week daily timing.`,
 sources:[ref('Fidelity technical indicator guide','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide')],
 rules:['Bullish regime: weekly close > EMA 10 > EMA 20 > EMA 40, EMA 40 rising over 4 weeks, weekly RSI(14) > 50. Bearish is the mirror image; anything else is neutral.','The regime is context: it never creates a new entry every week.','Pullback setup (during a confirmed regime): within the last 3 weeks price touched EMA 10, the week closes back above it, and the completed D1 close is above its EMA 20.','Stop beyond the recent weekly structure + 0.5 weekly ATR. TP1 2R, TP2 3R. Optional weekly trailing exit.','Notifications fire only on a new regime, a regime loss, or a new pullback setup.'],
 evaluate(ctx){
  const bars=ctx.bars,f=P(ctx,'fast'),m=P(ctx,'mid'),s=P(ctx,'slow');
  if(bars.length<s+10)return unavailable('insufficient-data',`Needs at least ${s+10} completed weekly candles, have ${bars.length}.`);
  const E=emaRegimeSeries(bars,f,m,s,14),a=indFor(bars).atr(14),c=indFor(bars).close,d1=ctx.htf.D1,D=d1?indFor(d1):null,d1e=D?D.ema(20):null,look=P(ctx,'pullLook');
  const reg=(i:number)=>E.regime[i]??0;
  const d1ok=(i:number,d:number)=>{if(!d1||!d1e)return false;const j=htfIndex(bars,i,'W1',d1,'D1');return j>=0&&d1e[j]!==null&&d*(d1[j].close-d1e[j]!)>0;};
  const core=(i:number)=>{
   const d=reg(i);if(!d)return {d:0 as number,ok:false,checks:[] as Check[]};
   let touched=false;for(let k=0;k<=look;k++){const j=i-k;touched=touched||(d>0?bars[j].low<=E.e1[j]!:bars[j].high>=E.e1[j]!);}
   const dOk=d1ok(i,d),holds=d*(c[i]-E.e1[i]!)>0;
   let ext=d>0?Infinity:-Infinity;for(let j=i-P(ctx,'structLook');j<=i;j++)ext=d>0?Math.min(ext,bars[j].low):Math.max(ext,bars[j].high);
   const stop=ext-d*P(ctx,'atrBuffer')*a[i]!;
   const checks:Check[]=[
    chk(`Weekly close ${d>0?'above':'below'} EMA ${f} ${d>0?'>':'<'} EMA ${m} ${d>0?'>':'<'} EMA ${s}`,true),
    chk(`EMA ${s} ${d>0?'rising':'falling'} and weekly RSI ${E.rsi[i]!.toFixed(0)} ${d>0?'above':'below'} 50`,true),
    chk(`Price pulled back to EMA ${f} within ${look} weeks`,touched),
    chk(`Completed daily candle closed ${d>0?'above':'below'} its EMA 20`,dOk),
    chk(`Weekly close back ${d>0?'above':'below'} EMA ${f}`,holds,'confirm'),
   ];
   return {d,ok:checks.every(k=>k.ok),checks,stop};
  };
  return runBuilt(ctx,{warmup:s+8,validBars:1,lifeBars:8,cooldown:P(ctx,'cooldown'),stateOnly:true,transitions:false,riskModel:'Risk model: weekly structure + 0.5 weekly ATR; TP 2R / 3R. Optional weekly trailing exit.',note:'The weekly regime is long-term context. A setup appears only when a pullback completes inside a confirmed regime.',
   customEvent:i=>{
    const r=reg(i),q=reg(i-1);if(r===q)return null;
    if(r===1||r===-1)return {key:`ema-regime:${bars[i].timestamp}:${r}`,title:`major ${dirName(r)} weekly regime confirmed (EMA ${f}/${m}/${s} aligned)`,kind:r>0?'bull':'bear'};
    return {key:`ema-lost:${bars[i].timestamp}`,title:`major weekly ${dirName(q)} trend invalidated (EMA alignment lost)`,kind:'risk'};
   },
   at:(i):Point=>{
    const x=core(i);if(!x.d)return {dir:'NEUTRAL',checks:[chk('Weekly EMAs are mixed: no confirmed major regime',false)],trigger:false};
    const e=c[i],risk=Math.abs(e-x.stop!);
    return {dir:dirOf(x.d),checks:x.checks,trigger:x.ok&&!core(i-1).ok&&risk>0,atr:a[i],stop:x.stop,tp1:e+x.d*2*risk,tp2:e+x.d*3*risk};
   },
   indicators:i=>({close:c[i],ema_fast:num(E.e1[i]),ema_mid:num(E.e2[i]),ema_slow:num(E.e3[i]),weekly_rsi14:num(E.rsi[i]),weekly_atr14:num(a[i])}),
   details:i=>{const r=reg(i);return [{label:'Weekly regime',value:r>0?'Bullish (all five conditions met)':r<0?'Bearish (all five conditions met)':'Neutral / mixed'},{label:'Entry refinement',value:'Completed daily candle at the weekly close (D1 vs EMA 20)'},{label:'Important',value:'This describes the major trend. It does not produce a new entry every week.'}];},
   overlays:[lineOverlay(bars,E.e1,`EMA ${f}`,'#f7b955',500),lineOverlay(bars,E.e2,`EMA ${m}`,'#7cb7ff',500),lineOverlay(bars,E.e3,`EMA ${s}`,'#b58cff',500)]});
 },
};

// ================================================================ MP-W1-03 weekly Donchian breakout
export const w103:StrategyDef={
 id:'mp-w1-03-donchian-breakout',name:'Weekly Donchian Channel Breakout',category:'Major market breakout',family:'breakout',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['W1'],defaultTf:'W1',htfNeeded:[],
 defaults:{entry:20,exit:10,emaLen:40,stopAtr:2,cooldown:4},bounds:{entry:[5,60],exit:[3,40],emaLen:[10,80],stopAtr:[0.5,6],cooldown:[0,20]},
 verification:'proposed',consensus:false,enabledByDefault:true,version:'1.0.0',
 sourceNote:`${NOTE} Fixed-target and trailing-channel exits must be tested separately; the paper record measures the fixed TP1.`,
 sources:[ref('Donchian Channels (TradingView support)','https://www.tradingview.com/support/solutions/43000502253-donchian-channels-dc/')],
 rules:['Bullish: the completed weekly candle closes above the highest high of the PREVIOUS 20 completed weeks (the signal candle is excluded) and above the weekly EMA 40.','Bearish: closes below the previous 20-week low and below EMA 40.','Requires gap-free weekly data.','Initial stop 2 weekly ATR from entry. Exit: stop, or a weekly close back through the previous 10-week channel. Optional fixed targets: TP1 2R, TP2 3R.'],
 exit:ctx=>{const D=donchian(ctx.bars,P(ctx,'exit'));return {long:i=>D.lower[i]!==null&&ctx.bars[i].close<D.lower[i]!,short:i=>D.upper[i]!==null&&ctx.bars[i].close>D.upper[i]!};},
 evaluate(ctx){
  const bars=ctx.bars,en=P(ctx,'entry'),ex=P(ctx,'exit');
  if(bars.length<Math.max(en,P(ctx,'emaLen'))+16)return unavailable('insufficient-data',`Needs at least ${Math.max(en,P(ctx,'emaLen'))+16} completed weekly candles, have ${bars.length}.`);
  const I=indFor(bars),D=I.don(en),X=donchian(bars,ex),a=I.atr(14),e=I.ema(P(ctx,'emaLen')),c=I.close,n=bars.length,ok=weeklyGapFree(bars);
  const lastN=bars.slice(-en),res=Math.max(...lastN.map(b=>b.high)),sup=Math.min(...lastN.map(b=>b.low)),exitN=bars.slice(-ex),exH=Math.max(...exitN.map(b=>b.high)),exL=Math.min(...exitN.map(b=>b.low));
  return runBuilt(ctx,{warmup:Math.max(en,P(ctx,'emaLen'))+2,validBars:1,lifeBars:12,cooldown:P(ctx,'cooldown'),transitions:false,riskModel:`Risk model: ${P(ctx,'stopAtr')} weekly ATR stop; TP 2R / 3R; trailing channel exit measured separately.`,note:'Fixed-target and trailing-channel variants are evaluated separately.',
   at:(i):Point=>{
    const up=c[i]>D.upper[i]!,dn=c[i]<D.lower[i]!;if(!up&&!dn)return {dir:'NEUTRAL',checks:[],trigger:false};
    const d:1|-1=up?1:-1,entry=c[i],risk=P(ctx,'stopAtr')*a[i]!;
    const checks:Check[]=[chk(`Weekly close ${d>0?'above the previous 20-week high':'below the previous 20-week low'} (signal candle excluded)`,true,'confirm'),chk(`Price ${d>0?'above':'below'} the weekly EMA ${P(ctx,'emaLen')}`,d*(c[i]-e[i]!)>0),chk('Weekly data has no missing weeks',ok)];
    return {dir:dirOf(d),checks,trigger:checks.every(k=>k.ok),atr:a[i],stop:entry-d*risk,tp1:entry+d*2*risk,tp2:entry+d*3*risk};
   },
   indicators:i=>({close:c[i],channel_high:num(D.upper[i]),channel_low:num(D.lower[i]),exit_high:num(X.upper[i]),exit_low:num(X.lower[i]),weekly_atr14:num(a[i]),ema40:num(e[i])}),
   customEvent:i=>{const up=c[i]>D.upper[i]!,dn=c[i]<D.lower[i]!;return (up||dn)&&c[i-1]<=D.upper[i-1]!&&c[i-1]>=D.lower[i-1]!?{key:`don:${bars[i].timestamp}:${up?1:-1}`,title:`${en}-week ${up?'upside':'downside'} breakout closed on a completed weekly candle`,kind:up?'bull':'bear'}:null;},
   details:()=>{const d=c[n-1];return [{label:`${en}-week resistance`,value:`${fmtP(res)} (${pct(res/d-1)} from the last close)`},{label:`${en}-week support`,value:`${fmtP(sup)} (${pct(sup/d-1)} from the last close)`},
    {label:'Distance to a potential breakout',value:`up ${pct(res/d-1)} · down ${pct(sup/d-1)}`},{label:'Weekly ATR (14)',value:fmtP(a[n-1]!)},{label:`${ex}-week exit channel`,value:`${fmtP(exL)} – ${fmtP(exH)}`},
    {label:'Data quality',value:ok?'No missing weeks in the last 60':'Missing weeks detected: breakout signals are blocked'}];},
   overlays:[lineOverlay(bars,D.upper,`${en}-week high`,'#45d6a1',500),lineOverlay(bars,D.lower,`${en}-week low`,'#ff7888',500),lineOverlay(bars,e,`EMA ${P(ctx,'emaLen')}`,'#7cb7ff',500)]});
 },
};

// ================================================================ MP-W1-04 weekly time-series momentum
export const w104:StrategyDef={
 id:'mp-w1-04-time-series-momentum',name:'Weekly Time-Series Momentum',category:'Strategic momentum / long-term bias',family:'momentum',platform:'MarketPulse',assets:['BTC','GOLD'],timeframes:['W1'],defaultTf:'W1',htfNeeded:[],
 defaults:{w13:0.25,w26:0.25,w52:0.5,neutral:0},bounds:{w13:[0,1],w26:[0,1],w52:[0,1],neutral:[0,0.1]},
 verification:'proposed',consensus:false,enabledByDefault:true,version:'1.0.0',
 sourceNote:`${NOTE} A simplified price-return adaptation inspired by academic time-series momentum research; it does not reproduce the original futures strategy. Directional context only: it never produces entry, TP or SL levels.`,
 sources:[ref('Time-series momentum (AQR)','https://www.aqr.com/insights/research/journal-article/time-series-momentum'),ref('Bitcoin technical trading rules (ScienceDirect)','https://www.sciencedirect.com/science/article/abs/pii/S1544612319303770')],
 rules:['Return over N weeks = current weekly close ÷ close N weeks ago − 1, for 13, 26 and 52 weeks.','Each period scores +1 (positive), −1 (negative) or 0 (zero or inside the optional neutral band).','Weighted score = 25% × 13-week + 25% × 26-week + 50% × 52-week (experimental weights).','+1.0 strong bullish · +0.5 to below +1.0 bullish · between −0.5 and +0.5 neutral/mixed · above −1.0 to −0.5 bearish · −1.0 strong bearish.','Needs 53 completed weekly closes. Recalculated after each completed weekly candle.'],
 evaluate(ctx){
  const bars=ctx.bars,o={w:[P(ctx,'w13'),P(ctx,'w26'),P(ctx,'w52')] as [number,number,number],n:[13,26,52] as [number,number,number],neutral:P(ctx,'neutral')};
  if(bars.length<53)return unavailable('insufficient-data',`Needs 53 completed weekly closes, have ${bars.length}.`);
  const c=indFor(bars).close,at=(i:number)=>tsmom(bars,i,o),n=bars.length;
  const cur=at(n-1)!;
  let changeAt:number|null=null;for(let i=n-1;i>=53;i--){const x=at(i),y=at(i-1);if(x&&y&&momDir(x.label)!==momDir(y.label)){changeAt=bars[i].timestamp;break;}}
  const rets:number[]=[];for(let i=n-13;i<n;i++)rets.push(c[i]/c[i-1]-1);
  const mean=rets.reduce((a,b)=>a+b,0)/rets.length,vol=Math.sqrt(rets.reduce((a,b)=>a+(b-mean)**2,0)/rets.length);
  return runBuilt(ctx,{warmup:52,validBars:0,lifeBars:0,cooldown:0,stateOnly:true,riskModel:'Directional context only: no entry, stop or target levels are generated from the momentum score.',note:'Directional context only. No scalp entry, TP or SL is derived from this score.',
   customEvent:i=>{const x=at(i),y=at(i-1);if(!x||!y||momDir(x.label)===momDir(y.label))return null;return {key:`mom:${bars[i].timestamp}:${x.label}`,title:`weekly momentum direction changed to ${x.label.toLowerCase()} (score ${x.score})`,kind:momDir(x.label)==='BULLISH'?'bull':momDir(x.label)==='BEARISH'?'bear':'regime'};},
   at:(i):Point=>{
    const x=at(i);if(!x)return {dir:'NEUTRAL',checks:[],trigger:false};
    const checks:Check[]=o.n.map((k,j)=>chk(`${k}-week return ${pct(x.rets[j])} → ${x.dirs[j]>0?'+1':x.dirs[j]<0?'−1':'0'}`,x.dirs[j]!==0));
    return {dir:momDir(x.label),checks,trigger:false};
   },
   indicators:i=>{const x=at(i);return {close:c[i],return_13w_pct:x?num(x.rets[0]*100):null,return_26w_pct:x?num(x.rets[1]*100):null,return_52w_pct:x?num(x.rets[2]*100):null,momentum_score:x?x.score:null};},
   details:()=>[{label:'Three-month momentum (13 weeks)',value:pct(cur.rets[0])},{label:'Six-month momentum (26 weeks)',value:pct(cur.rets[1])},{label:'Twelve-month momentum (52 weeks)',value:pct(cur.rets[2])},
    {label:'Weighted momentum score',value:`${cur.score>0?'+':''}${cur.score} → ${cur.label}`},{label:'Weekly volatility (13-week stdev of returns)',value:`${(vol*100).toFixed(1)}%`},
    {label:'Major trend direction',value:momDir(cur.label)==='BULLISH'?'Bullish':momDir(cur.label)==='BEARISH'?'Bearish':'Neutral / mixed'},{label:'Last confirmed direction change',value:changeAt?`week of ${dateOf(changeAt)}`:'none in the loaded history'}],
   overlays:[]});
 },
};
export const MP_WEEKLY:StrategyDef[]=[w101,w102,w103,w104];

// ---------------------------------------------------------------- weekly outlook (dashboard section)
export type EventLite={title:string;time:string;impact:string;timePrecision:string;status:string};
export function weeklyOutlook(bars:Bar[],events:EventLite[],now=Date.now()){
 const n=bars.length;if(n<60)return {available:false as const,reason:`Needs 60+ completed weekly candles, have ${n}.`};
 const p:StageParams=STAGE_DEFAULTS,run=stageSeries(bars,p),info=stageInfo(bars,run),E=emaRegimeSeries(bars,10,20,40,14),c=bars.map(b=>b.close),lastC=c[n-1];
 const mom=tsmom(bars,n-1,{w:[0.25,0.25,0.5],n:[13,26,52],neutral:0}),sw=swings(bars,3,3),D=donchian(bars,20);
 const slice=bars.slice(-20),res20=Math.max(...slice.map(b=>b.high)),sup20=Math.min(...slice.map(b=>b.low));
 const changes:{date:string;what:string}[]=[];
 for(let i=n-1;i>=1&&changes.length<8;i--){
  const s=run.series[i],q=run.series[i-1];if(s&&q&&s!==q)changes.push({date:dateOf(bars[i].timestamp),what:`${STAGE_NAME[q]} → ${STAGE_NAME[s]}`});
  const r=E.regime[i],t=E.regime[i-1];if(r!==null&&t!==null&&r!==t)changes.push({date:dateOf(bars[i].timestamp),what:`EMA 10/20/40 regime: ${t>0?'bullish':t<0?'bearish':'neutral'} → ${r>0?'bullish':r<0?'bearish':'neutral'}`});
 }
 changes.sort((a,b)=>b.date.localeCompare(a.date));
 const prev=bars[n-1],lastR=E.regime[n-1]??0,stage=info?.stage??null;
 const trend:Direction=stage===2||lastR===1?(stage===4||lastR===-1?'NEUTRAL':'BULLISH'):stage===4||lastR===-1?'BEARISH':'NEUTRAL';
 const upcoming=events.filter(e=>e.impact==='HIGH'&&e.status==='upcoming'&&Date.parse(e.time)>now).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).slice(0,5);
 return {available:true as const,lastCompletedWeek:new Date(prev.timestamp).toISOString(),weeklyTrend:trend,close:lastC,
  stage:info?{stage:info.stage,name:STAGE_NAME[info.stage],bias:STAGE_BIAS[info.stage],previous:info.previous?STAGE_NAME[info.previous]:null,weeks:info.weeks,since:new Date(info.since).toISOString(),next:nextStageConditions(info.stage,bars,run,p)}:null,
  emaAlignment:{regime:lastR>0?'Bullish':lastR<0?'Bearish':'Neutral / mixed',ema10:E.e1[n-1],ema20:E.e2[n-1],ema40:E.e3[n-1],rsi:E.rsi[n-1]},
  breakout:{resistance20:res20,support20:sup20,distanceUpPct:+(100*(res20/lastC-1)).toFixed(2),distanceDownPct:+(100*(sup20/lastC-1)).toFixed(2),status:D.upper[n-1]!==null&&lastC>D.upper[n-1]!?'Closed above the previous 20-week high':D.lower[n-1]!==null&&lastC<D.lower[n-1]!?'Closed below the previous 20-week low':'Inside the 20-week channel'},
  momentum:mom?{m13:mom.rets[0],m26:mom.rets[1],m52:mom.rets[2],score:mom.score,label:mom.label}:null,
  previousWeek:{high:prev.high,low:prev.low,close:prev.close,weekStart:new Date(prev.timestamp).toISOString()},
  structure:{resistance:sw.highs.slice(-1)[0]?.price??null,support:sw.lows.slice(-1)[0]?.price??null},
  regimeChanges:changes.slice(0,8),upcomingEvents:upcoming.map(e=>({title:e.title,time:e.time,precision:e.timePrecision})),gapFree:weeklyGapFree(bars),
  note:'Weekly context only. The current (forming) week is never used. Contextual macro news does not automatically invalidate a weekly trend.'};
}
void lineOverlay;
