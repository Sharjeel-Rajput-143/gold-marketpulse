import {analyze} from '../analysis';
import {calendarEvents,log,syncDue} from '../sync';
import {store,capped} from '../storage';
import type {Asset,News} from '../types';
import {completed,freshness,getAll,getCandles,INSTRUMENT} from './data';
import {computeConsensus,layerBiases,layerSummary,LAYERS,newsRisk,newsWindow,NEWS_WINDOWS,type Member,type Weights,DEFAULT_WEIGHTS,familyVotes} from './consensus';
import {backtest} from './backtest';
import {weeklyOutlook} from './weekly';
import {unavailable} from './engine';
import {MIN_SAMPLE,recordNew,resolveOutcomes,stats,type PaperSignal} from './forwardtest';
import {analyzeTimeframe,classifyRegime} from './regime';
import {isRunnable,STRATEGIES} from './registry';
import {ALL_TF,TF_MS,type Bar,type Params,type StrategyDef,type StrategyResult,type StrategySignal,type TF} from './types';

/** Strategies that describe a standing state (trend / regime) rather than a one-off trigger. */
export const STATE_IDS=new Set(['rs-01-ema-alignment','rs-03-supertrend-adx','mp-w1-01-stage-analysis','mp-w1-02-ema-alignment','mp-w1-04-time-series-momentum']);
const SETUP_STATES=['confirmed','active-paper-signal','potential-setup','awaiting-confirmation'];
export type ConfigEntry={enabled?:boolean;params?:Params;revision:number;updatedAt:string};
export const loadConfig=()=>store().read<Record<string,ConfigEntry>>('strategies-config',{});
export const loadWeights=()=>store().read<Weights>('strategies-weights',DEFAULT_WEIGHTS);
export const loadPaper=()=>store().read<PaperSignal[]>('strategies-signals',[]);

/** Parameters are validated against the strategy's declared schema: unknown keys, wrong types and out-of-range numbers are rejected. No scripts are ever executed. */
export function validateParams(def:StrategyDef,input:unknown):Params{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('params must be an object');
 const out:Params={...def.defaults};
 for(const [k,v] of Object.entries(input as Record<string,unknown>)){
  if(!(k in def.defaults))throw Error(`Unknown parameter "${k}"`);
  const b=def.bounds[k];if(typeof v!=='number'||!Number.isFinite(v))throw Error(`${k} must be a number`);
  if(b&&(v<b[0]||v>b[1]))throw Error(`${k} must be between ${b[0]} and ${b[1]}`);
  out[k]=v;
 }
 if(typeof out.fast==='number'&&typeof out.slow==='number'&&out.fast>=out.slow)throw Error('fast must be smaller than slow');
 return out;
}
export const effective=(def:StrategyDef,cfg:Record<string,ConfigEntry>)=>({enabled:cfg[def.id]?.enabled??def.enabledByDefault,params:{...def.defaults,...(cfg[def.id]?.params??{})},version:`${def.version}${cfg[def.id]?.revision?`+cfg${cfg[def.id].revision}`:''}`});

export function toSignal(def:StrategyDef,r:StrategyResult,o:{asset:Asset;tf:TF;version:string;params:Params;price:number|null;regime:string;source:string;freshness:string;risk:StrategySignal['newsRisk'];now:number}):StrategySignal{
 const lv=r.levels,candle=r.signalTime;
 return {id:`${def.id}|${o.version}|${o.asset}|${o.tf}|${candle??'none'}`,strategyId:def.id,strategyName:def.name,strategyVersion:o.version,symbol:INSTRUMENT[o.asset].symbol,timeframe:o.tf,higherTimeframes:def.htfNeeded,
  direction:r.direction,status:r.status,marketRegime:o.regime,signalStrength:r.strength,currentPrice:o.price,entryPrice:lv?.entry??null,stopLoss:lv?.stopLoss??null,takeProfit1:lv?.takeProfit1??null,takeProfit2:lv?.takeProfit2??null,takeProfit3:lv?.takeProfit3??null,riskRewardRatio:lv?.riskReward??null,
  reasons:r.reasons,confirmationConditions:r.checks.filter(c=>c.kind==='confirm').map(c=>`${c.ok?'✓':'✗'} ${c.label}`),invalidationConditions:r.invalidations,conflictingFactors:r.conflicts,indicators:r.indicators,newsRisk:o.risk,
  candleClosedAt:candle?new Date(candle+TF_MS[o.tf]).toISOString():null,generatedAt:new Date(o.now).toISOString(),expiresAt:r.expiresAt?new Date(r.expiresAt).toISOString():null,dataSource:o.source,dataFreshness:o.freshness,strategyParameters:o.params,validationStatus:'UNTESTED'};
}

export type StrategyCard={sources:{label:string;url:string}[];needsVolume:boolean;id:string;name:string;category:string;family:string;platform:string;assets:Asset[];verification:string;sourceNote:string;rules:string[];version:string;consensus:boolean;
 runnable:boolean;enabled:boolean;supportedTfs:TF[];defaultTf:TF;htfNeeded:TF[];params:Params;bounds:Record<string,[number,number]>;
 supportsSelectedTf:boolean;lastCandle:number|null;dataNote:string|null;news:ReturnType<typeof newsWindow>|null;result:StrategyResult|null;signal:StrategySignal|null;byTf:Partial<Record<TF,{status:string;direction:string}>>;paper:ReturnType<typeof stats>;recentPaper:PaperSignal[]};

export async function runStrategies(asset:Asset,tf:TF){
 const now=Date.now();
 await syncDue().catch(()=>{});
 const [cfg,weights,{sets,errors},events,newsItems,paperAll]=await Promise.all([loadConfig(),loadWeights(),getAll(asset),calendarEvents(now).catch(()=>[]),store().read<News[]>('news',[]),loadPaper()]);
 const done:Partial<Record<TF,Bar[]>>={},fresh:Partial<Record<TF,ReturnType<typeof freshness>>>={};
 for(const t of ALL_TF){const s=sets[t];if(s){done[t]=completed(s.bars);fresh[t]=freshness(s.bars,t,now);}}
 const risk=newsRisk(events,now),regimes=Object.fromEntries(ALL_TF.map(t=>[t,done[t]?classifyRegime(done[t]!):null]));
 const source=sets[tf]?.source??INSTRUMENT[asset].label,price=done[tf]?.[done[tf]!.length-1]?.close??null;
 const logged=new Set<string>();

 const defs=STRATEGIES.filter(d=>d.assets.includes(asset));
 const perTf=new Map<string,StrategyResult>();            // `${id}|${tf}` → result
 const evalOne=(def:StrategyDef,t:TF):StrategyResult=>{
  const e=effective(def,cfg);
  if(!e.enabled)return unavailable('disabled','Disabled by an administrator.');
  if(!isRunnable(def))return unavailable('disabled',def.sourceNote);
  const bars=done[t];if(!bars)return unavailable('insufficient-data',errors[t]?`No candle data: ${errors[t]}`:'No candle data.');
  if(fresh[t]?.stale)return unavailable('data-stale',fresh[t]!.label);
  const htf:Partial<Record<TF,Bar[]>>={};for(const h of def.htfNeeded)if(done[h])htf[h]=done[h];
  try{
   const r=def.evaluate!({asset,tf:t,bars,htf,params:e.params,now});
   if(def.platform!=='MarketPulse')return r;
   // MarketPulse strategies honour the per-timeframe news windows: they keep monitoring but their signals are blocked
   const w=newsWindow(events,now,t);
   if(w.blocked&&SETUP_STATES.includes(r.status))return {...r,status:'blocked-by-risk-filter',event:undefined,conflicts:[`News risk: ${w.info}. Signals stay blocked until fresh candles close after the release.`,...r.conflicts]};
   return w.info&&!w.blocked&&t==='W1'?{...r,conflicts:[...r.conflicts,w.info]}:r;
  }
  catch(err){const m=`${def.id} ${t}: ${err instanceof Error?err.message:err}`;if(!logged.has(m)){logged.add(m);void log('error','strategies',m);}return unavailable('insufficient-data','Evaluation error (logged).');}
 };
 for(const def of defs)if(isRunnable(def))for(const t of def.timeframes)perTf.set(`${def.id}|${t}`,evalOne(def,t));

 // ---- forward-test: record new confirmed signals once, resolve open ones against later candles
 let paper=paperAll,changed=false;
 for(const def of defs)for(const t of def.timeframes){
  const r=perTf.get(`${def.id}|${t}`);if(!r)continue;const e=effective(def,cfg);
  const next=recordNew(paper,r,{strategyId:def.id,version:e.version,asset,tf:t,params:e.params,dataSource:sets[t]?.source??'',tfMs:TF_MS[t]},now);
  if(next!==paper){paper=next;changed=true;}
 }
 const resolved=resolveOutcomes(paper,(a,t)=>a===asset?done[t]:undefined,now,40,t=>TF_MS[t]);
 if(resolved.some((s,i)=>s!==paper[i]))changed=true;
 if(changed)await store().write('strategies-signals',capped(resolved,1000));
 paper=resolved;

 // ---- heatmap, consensus
 const members=(t:(def:StrategyDef)=>TF):Member[]=>defs.filter(isRunnable).filter(d=>effective(d,cfg).enabled).map(d=>({id:d.id,family:d.family,consensus:d.consensus,stateOnly:d.id==='rs-01-ema-alignment'||d.id==='rs-03-supertrend-adx',result:perTf.get(`${d.id}|${t(d)}`)!})).filter(m=>m.result);
 const rows=ALL_TF.map(t=>{
  const a=analyzeTimeframe(t,done[t]??[]),fv=familyVotes(members(()=>t).filter(m=>m.result&&defs.find(d=>d.id===m.id)!.timeframes.includes(t)));
  const dir=fv.filter(f=>f.direction!=='NEUTRAL'),agree=a.overall==='NEUTRAL'?0:dir.filter(f=>f.direction===a.overall).length;
  return {...a,familyAgreement:{agree,total:dir.length},stale:fresh[t]?.stale??true,error:errors[t]??null};
 });
 const newsSig=analyze(asset,newsItems,now);
 const consensus=computeConsensus({rows,members:members(d=>d.defaultTf),news:{direction:newsSig.direction,itemsUsed:newsSig.itemsUsed},stale:!!fresh[tf]?.stale||!!fresh.H4?.stale||!done.H4,newsRisk:risk,weights});


 // ---- separate bias layers (scalping / intraday / swing / strategic): never averaged into one number
 const votes:Record<string,{family:StrategyDef['family'];direction:'BULLISH'|'BEARISH'|'NEUTRAL';tf:TF}[]>={};
 for(const L of LAYERS){votes[L.name]=[];for(const d of defs.filter(isRunnable)){if(!effective(d,cfg).enabled||d.family==='utility'||d.family==='experimental')continue;
  for(const t of L.tfs){const r=perTf.get(`${d.id}|${t}`);if(r&&r.direction!=='NEUTRAL'&&(SETUP_STATES.includes(r.status)||(STATE_IDS.has(d.id)&&r.status==='monitoring')))votes[L.name].push({family:d.family,direction:r.direction,tf:t});}}}
 const layers=layerBiases(rows,votes),layerNote=layerSummary(layers);
 const newsWindows=Object.fromEntries(ALL_TF.map(t=>[t,newsWindow(events,now,t)]));

 // compact view of every enabled strategy on every timeframe, so alerts work whichever tab is open
 const monitor=defs.filter(isRunnable).filter(d=>effective(d,cfg).enabled).flatMap(d=>d.timeframes.map(t=>({d,t,r:perTf.get(`${d.id}|${t}`)}))).filter(x=>x.r).map(({d,t,r})=>({id:d.id,name:d.name,tf:t,status:r!.status,direction:r!.direction,signalTime:r!.signalTime,event:r!.event??null,mp:d.platform==='MarketPulse'}));
 const cards:StrategyCard[]=STRATEGIES.filter(d=>d.assets.includes(asset)).map(def=>{
  const e=effective(def,cfg),runnable=isRunnable(def),supports=def.timeframes.includes(tf),result=runnable&&supports?perTf.get(`${def.id}|${tf}`)??null:null;
  const mine=paper.filter(s=>s.strategyId===def.id&&s.asset===asset);
  const byTf:StrategyCard['byTf']={};for(const t of def.timeframes){const r=perTf.get(`${def.id}|${t}`);if(r)byTf[t]={status:r.status,direction:r.direction};}
  return {id:def.id,name:def.name,category:def.category,family:def.family,platform:def.platform,assets:def.assets,verification:def.verification,sourceNote:def.sourceNote,rules:def.rules,version:e.version,consensus:def.consensus,runnable,enabled:e.enabled,
   supportedTfs:def.timeframes,defaultTf:def.defaultTf,htfNeeded:def.htfNeeded,params:e.params,bounds:def.bounds,supportsSelectedTf:supports,result,sources:def.sources??[],needsVolume:!!def.needsVolume,
   lastCandle:done[tf]?.length?done[tf]![done[tf]!.length-1].timestamp:null,
   dataNote:def.platform==='MarketPulse'&&asset==='GOLD'&&(tf==='M1'||tf==='M2'||tf==='M3')?`Gold candles are ${INSTRUMENT.GOLD.label}, not XAU/USD spot or an Exness CFD. Thin 1–3 minute token trading can produce noisy signals.`:null,
   news:def.platform==='MarketPulse'&&supports?newsWindow(events,now,tf):null,
   signal:result?toSignal(def,result,{asset,tf,version:e.version,params:e.params,price,regime:regimes[tf]?.regime??'Insufficient data',source,freshness:fresh[tf]?.label??'no data',risk,now}):null,
   byTf,paper:stats(mine.filter(s=>s.tf===tf)),recentPaper:mine.filter(s=>s.tf===tf).slice(0,8)};
 });
 const chartBars=(done[tf]??[]).slice(-300);
 return {at:new Date(now).toISOString(),asset,tf,symbol:INSTRUMENT[asset].symbol,instrument:{label:source,note:INSTRUMENT[asset].note},price,
  freshness:fresh[tf]??null,errors,regime:regimes[tf],regimes,heatmap:rows,consensus,monitor,layers,layerNote,newsWindows,newsWindowRules:NEWS_WINDOWS,newsRisk:risk,newsSignal:{direction:newsSig.direction,strength:newsSig.strength,itemsUsed:newsSig.itemsUsed},
  counts:{active:cards.filter(c=>c.enabled&&c.runnable).length,validSetups:cards.filter(c=>c.result&&['confirmed','active-paper-signal'].includes(c.result.status)).length},
  strategies:cards,chart:chartBars.map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close,v:b.volume})),
  storage:{mode:store().mode},weights};
}


/** Weekly market outlook for both assets, built only from completed weekly candles. */
export async function runWeekly(){
 const now=Date.now(),events=await calendarEvents(now).catch(()=>[]);
 const one=async(asset:Asset)=>{
  try{
   const set=await getCandles(asset,'W1'),bars=completed(set.bars),fr=freshness(set.bars,'W1',now);
   return {asset,symbol:INSTRUMENT[asset].symbol,source:set.source,note:INSTRUMENT[asset].note,candles:bars.length,stale:fr.stale,freshness:fr.label,outlook:weeklyOutlook(bars,events,now)};
  }catch(e){return {asset,symbol:INSTRUMENT[asset].symbol,source:INSTRUMENT[asset].label,note:INSTRUMENT[asset].note,candles:0,stale:true,freshness:'unavailable',outlook:{available:false as const,reason:`Weekly candles unavailable: ${e instanceof Error?e.message:e}`}};}
 };
 const [BTC,GOLD]=await Promise.all([one('BTC'),one('GOLD')]);
 return {at:new Date(now).toISOString(),assets:{BTC,GOLD}};
}

/** Backtests the runnable strategies that support `tf` on the candles currently loaded. Fixed-target and (where defined) trailing-exit variants are separate rows. */
export async function runBacktests(asset:Asset,tf:TF,onlyId?:string){
 const now=Date.now(),[cfg,{sets,errors}]=await Promise.all([loadConfig(),getAll(asset)]);
 const done:Partial<Record<TF,Bar[]>>={};for(const t of ALL_TF){const s=sets[t];if(s)done[t]=completed(s.bars);}
 const bars=done[tf];if(!bars)return {asset,tf,error:errors[tf]??'No candle data',results:[]};
 const results=[];
 for(const def of STRATEGIES){
  if(!def.assets.includes(asset)||!isRunnable(def)||!def.timeframes.includes(tf)||(onlyId&&def.id!==onlyId))continue;
  const e=effective(def,cfg),htf:Partial<Record<TF,Bar[]>>={};for(const h of def.htfNeeded)if(done[h])htf[h]=done[h];
  const ctx={asset,tf,bars,htf,params:e.params,now};
  try{
   results.push(backtest(def,ctx));
   if(def.exit)results.push(backtest(def,ctx,{variant:'trailing-exit'}));
  }catch(err){results.push({strategyId:def.id,error:err instanceof Error?err.message:String(err)});}
 }
 return {at:new Date(now).toISOString(),asset,tf,source:sets[tf]?.source??INSTRUMENT[asset].label,results};
}

/** Methodologically similar M1/M3 pairs. Only these are compared directly: dissimilar methods say nothing about the timeframe itself. */
export const SIMILAR_PAIRS:[string,string,string][]=[['mp-m1-01-ema-pullback','mp-m3-01-ema-momentum','EMA pullback continuation']];
/** Does aggregating to M3 improve cost-adjusted outcomes? Answered from data, never assumed; withheld when samples are small. */
export async function compareM1M3(asset:Asset){
 const [a,b]=await Promise.all([runBacktests(asset,'M1'),runBacktests(asset,'M3')]);
 const get=(r:Awaited<ReturnType<typeof runBacktests>>,id:string)=>('results' in r?r.results:[]).find((x:any)=>x.strategyId===id&&x.variant==='fixed-target') as ReturnType<typeof backtest>|undefined;
 return SIMILAR_PAIRS.map(([m1,m3,method])=>{
  const x=get(a,m1),y=get(b,m3),n1=x?.overall.closed??0,n3=y?.overall.closed??0,e1=x?.overall.netExpectancy??null,e3=y?.overall.netExpectancy??null;
  const enough=n1>=MIN_SAMPLE&&n3>=MIN_SAMPLE;
  const verdict=!x||!y?'One of the two strategies could not run on the loaded data.':!enough?`Not enough closed trades to compare (M1 ${n1}, M3 ${n3}; ${MIN_SAMPLE} each are needed). No conclusion is drawn about whether M3 is better.`:e1===null||e3===null?'No expectancy available.':e3>e1?`On this sample M3 had the higher cost-adjusted expectancy (${e3}R vs ${e1}R). A small, in-sample difference is not proof.`:`On this sample M3 did not beat M1 on cost-adjusted expectancy (${e3}R vs ${e1}R).`;
  return {method,m1:x??null,m3:y??null,verdict};
 });
}
