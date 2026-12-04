import type {Direction,Family,Lifecycle,StrategyResult,TF} from './types';
import type {TfAnalysis} from './regime';
import {sign} from './regime';

export type ConsensusLabel='STRONG_BULLISH'|'BULLISH'|'NEUTRAL'|'BEARISH'|'STRONG_BEARISH'|'CONFLICTING'|'NO_TRADE_SETUP'|'INSUFFICIENT_DATA';
export const DEFAULT_WEIGHTS={higherTimeframeTrend:0.30,marketStructure:0.20,familyAgreement:0.20,momentum:0.15,news:0.15};
export type Weights=typeof DEFAULT_WEIGHTS;
export type FamilyVote={family:Family;direction:Direction;members:string[]};
export type Consensus={label:ConsensusLabel;score:number|null;breakdown:{name:string;weight:number;value:number|null;detail:string}[];families:FamilyVote[];agreements:string[];conflicts:string[];filters:{stale:boolean;newsRisk:'LOW'|'MEDIUM'|'HIGH'|'UNKNOWN'};note:string};

/** Setup-type strategies only count while they hold a live, directional signal; trend filters (state) count whenever they have a direction. */
const LIVE:Lifecycle[]=['confirmed','active-paper-signal','potential-setup','awaiting-confirmation','monitoring'];
export type Member={id:string;family:Family;consensus:boolean;stateOnly:boolean;result:StrategyResult};

/**
 * Groups strategies by methodology FAMILY and takes one vote per family, so several similar EMA strategies cannot masquerade as
 * several independent confirmations. Weights follow the specification and are configurable; they are NOT validated.
 */
export function familyVotes(members:Member[]):FamilyVote[]{
 const by=new Map<Family,Member[]>();
 for(const m of members){if(!m.consensus||m.family==='utility'||m.family==='experimental')continue;(by.get(m.family)??by.set(m.family,[]).get(m.family)!).push(m);}
 const out:FamilyVote[]=[];
 for(const [family,ms] of by){
  const voting=ms.filter(m=>m.result.direction!=='NEUTRAL'&&LIVE.includes(m.result.status)&&(m.stateOnly||m.result.status!=='monitoring'));
  const s=voting.reduce((a,m)=>a+sign(m.result.direction),0);
  out.push({family,direction:s>0?'BULLISH':s<0?'BEARISH':'NEUTRAL',members:voting.map(m=>m.id)});
 }
 return out;
}
const avg=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0;
const pick=(rows:TfAnalysis[],tfs:TF[],f:(r:TfAnalysis)=>number)=>rows.filter(r=>tfs.includes(r.tf as TF)&&r.regime!=='Insufficient data').map(f);

export function computeConsensus(o:{rows:TfAnalysis[];members:Member[];news:{direction:Direction;itemsUsed:number}|undefined;stale:boolean;newsRisk:Consensus['filters']['newsRisk'];weights?:Weights}):Consensus{
 const w=o.weights??DEFAULT_WEIGHTS,fams=familyVotes(o.members);
 const htf=pick(o.rows,['H4','D1'],r=>sign(r.trend)),str=pick(o.rows,['M30','H1'],r=>sign(r.structureDir)),mom=pick(o.rows,['M15','H1'],r=>sign(r.momentum));
 const famVals=fams.filter(f=>f.direction!=='NEUTRAL').map(f=>sign(f.direction));
 const newsOk=!!o.news&&o.news.itemsUsed>=2;
 const parts=[
  {name:'Higher-timeframe trend (H4, D1)',weight:w.higherTimeframeTrend,value:htf.length?avg(htf):null,detail:htf.length?`${htf.length} timeframe(s)`:'no data'},
  {name:'Market structure (M30, H1)',weight:w.marketStructure,value:str.length?avg(str):null,detail:str.length?`${str.length} timeframe(s)`:'no data'},
  {name:'Strategy-family agreement',weight:w.familyAgreement,value:famVals.length?avg(famVals):0,detail:`${famVals.length} directional famil${famVals.length===1?'y':'ies'} of ${fams.length}`},
  {name:'Momentum (M15, H1)',weight:w.momentum,value:mom.length?avg(mom):null,detail:mom.length?`${mom.length} timeframe(s)`:'no data'},
  {name:'News & macro',weight:w.news,value:newsOk?sign(o.news!.direction):0,detail:newsOk?`${o.news!.itemsUsed} independent stories`:'not enough news evidence (counted as neutral)'},
 ];
 const base:Consensus={label:'INSUFFICIENT_DATA',score:null,breakdown:parts,families:fams,agreements:[],conflicts:[],filters:{stale:o.stale,newsRisk:o.newsRisk},note:'Signal strength is an experimental, unvalidated evidence score, not a probability of winning.'};
 if(htf.length===0){base.conflicts.push('Higher-timeframe (H4/D1) data is missing.');return base;}
 const score=Math.round(100*parts.reduce((a,p)=>a+p.weight*(p.value??0),0));base.score=score;
 const bullF=fams.filter(f=>f.direction==='BULLISH').length,bearF=fams.filter(f=>f.direction==='BEARISH').length;
 for(const f of fams){if(f.direction!=='NEUTRAL')base.agreements.push(`${f.family}: ${f.direction.toLowerCase()} (${f.members.length} strateg${f.members.length===1?'y':'ies'}, counted once)`);}
 const hs=avg(htf),ltf=avg([...mom,...famVals]);
 if(bullF>=2&&bearF>=2)base.conflicts.push(`${bullF} families bullish vs ${bearF} bearish.`);
 if(Math.abs(hs)>=0.5&&Math.abs(ltf)>=0.5&&Math.sign(hs)!==Math.sign(ltf))base.conflicts.push('Higher-timeframe trend and shorter-term momentum point opposite ways.');
 if(o.stale){base.label='NO_TRADE_SETUP';base.conflicts.push('Market data is stale: signals are blocked until it refreshes.');return base;}
 if(o.newsRisk==='HIGH'){base.label='NO_TRADE_SETUP';base.conflicts.push('High-impact news is imminent: technical setups can be invalidated by the release.');return base;}
 if(base.conflicts.length){base.label='CONFLICTING';return base;}
 base.label=score>=55?'STRONG_BULLISH':score>=20?'BULLISH':score>-20?'NEUTRAL':score>-55?'BEARISH':'STRONG_BEARISH';
 return base;
}
/** News-risk filter from the economic calendar: HIGH within 60 min of a high-impact release, MEDIUM within 4 h. */
export function newsRisk(events:{time:string;impact:string;status:string;timePrecision:string}[],now:number):'LOW'|'MEDIUM'|'HIGH'|'UNKNOWN'{
 if(!events.length)return 'UNKNOWN';
 const ms=events.filter(e=>e.impact==='HIGH'&&e.status==='upcoming'&&e.timePrecision==='datetime').map(e=>Date.parse(e.time)-now).filter(d=>d>-15*60_000).sort((a,b)=>a-b)[0];
 return ms===undefined?'LOW':ms<=3_600_000?'HIGH':ms<=4*3_600_000?'MEDIUM':'LOW';
}

// ---------------------------------------------------------------- per-timeframe news windows (MarketPulse M1/M3/M5/M15 strategies)
/** Experimental windows around HIGH-impact releases, in minutes. Weekly strategies only get an informational warning. */
export const NEWS_WINDOWS:Partial<Record<TF,{before:number;after:number}>>={M1:{before:15,after:10},M2:{before:15,after:15},M3:{before:15,after:15},M5:{before:15,after:15},M15:{before:30,after:15}};
export type NewsWindow={blocked:boolean;phase:'before'|'after'|null;minutes:number|null;event:string|null;info:string|null};
type CalEvent={title:string;time:string;impact:string;status:string;timePrecision:string};
/**
 * Is `now` inside the window around a high-impact release for this timeframe? Only releases with a known clock time count
 * (date-only events cannot place a window). Inside the window strategies keep monitoring but their signals are blocked
 * until fresh candles close after the release.
 */
export function newsWindow(events:CalEvent[],now:number,tf:TF):NewsWindow{
 const w=NEWS_WINDOWS[tf];
 const high=events.filter(e=>e.impact==='HIGH'&&e.timePrecision==='datetime'&&e.status!=='cancelled');
 if(!w){
  const next=high.filter(e=>Date.parse(e.time)>now).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))[0];
  return {blocked:false,phase:null,minutes:null,event:next?.title??null,info:next?`Informational: ${next.title} on ${new Date(next.time).toISOString().slice(0,10)}`:null};
 }
 for(const e of high){
  const d=(Date.parse(e.time)-now)/60_000;
  if(d>=0&&d<=w.before)return {blocked:true,phase:'before',minutes:Math.round(d),event:e.title,info:`${e.title} in ${Math.round(d)} min`};
  if(d<0&&-d<=w.after)return {blocked:true,phase:'after',minutes:Math.round(-d),event:e.title,info:`${e.title} released ${Math.round(-d)} min ago; waiting for fresh confirmation`};
 }
 return {blocked:false,phase:null,minutes:null,event:null,info:null};
}

// ---------------------------------------------------------------- separate bias layers (no single unexplained average)
export type LayerName='Scalping'|'Intraday'|'Swing'|'Strategic';
export const LAYERS:{name:LayerName;tfs:TF[];role:string}[]=[
 {name:'Scalping',tfs:['M1','M2','M3','M5'],role:'Entry timing'},
 {name:'Intraday',tfs:['M15','M30','H1'],role:'Setup identification and broader confirmation'},
 {name:'Swing',tfs:['H4','D1'],role:'Market regime'},
 {name:'Strategic',tfs:['W1'],role:'Major direction'},
];
export type LayerBias={name:LayerName;role:string;tfs:TF[];score:number|null;label:'Bullish'|'Bearish'|'Neutral'|'No data';parts:{tf:TF;overall:Direction}[];families:{family:Family;direction:Direction}[]};
/**
 * One independent score per layer: the timeframe analyses of that layer plus ONE vote per strategy family (so related EMA /
 * momentum / breakout strategies are not counted several times). Layers are never averaged into a single number.
 */
export function layerBiases(rows:TfAnalysis[],votes:Record<string,{family:Family;direction:Direction;tf:TF}[]>):LayerBias[]{
 return LAYERS.map(L=>{
  const parts=rows.filter(r=>L.tfs.includes(r.tf as TF)&&r.regime!=='Insufficient data').map(r=>({tf:r.tf as TF,overall:r.overall}));
  const fam=new Map<Family,number>();
  for(const v of votes[L.name]??[])fam.set(v.family,(fam.get(v.family)??0)+sign(v.direction));
  const families=[...fam].map(([family,s])=>({family,direction:(s>0?'BULLISH':s<0?'BEARISH':'NEUTRAL') as Direction}));
  const vals:number[]=[...parts.map(p=>sign(p.overall)),...families.filter(f=>f.direction!=='NEUTRAL').map(f=>sign(f.direction))];
  const base=parts.length+families.filter(f=>f.direction!=='NEUTRAL').length;
  if(!parts.length)return {name:L.name,role:L.role,tfs:L.tfs,score:null,label:'No data' as const,parts,families};
  const score=base?Math.round(100*vals.reduce((a,b)=>a+b,0)/base):0;
  return {name:L.name,role:L.role,tfs:L.tfs,score,label:score>=25?'Bullish' as const:score<=-25?'Bearish' as const:'Neutral' as const,parts,families};
 });
}
/** Plain-English description of how the layers relate, e.g. a bullish major trend with a bearish short-term setup. */
export function layerSummary(layers:LayerBias[]):{status:'aligned'|'conflicting'|'unclear';text:string}{
 const by=Object.fromEntries(layers.map(l=>[l.name,l])) as Record<LayerName,LayerBias>;
 const major=by.Strategic.label!=='No data'&&by.Strategic.label!=='Neutral'?by.Strategic:by.Swing,short=by.Scalping.label!=='No data'&&by.Scalping.label!=='Neutral'?by.Scalping:by.Intraday;
 if(major.label==='No data'||short.label==='No data'||major.label==='Neutral'||short.label==='Neutral')return {status:'unclear',text:`Major trend: ${major.label.toLowerCase()} (${major.name.toLowerCase()}). Short-term: ${short.label.toLowerCase()} (${short.name.toLowerCase()}). No clear alignment either way.`};
 if(major.label===short.label)return {status:'aligned',text:`The ${major.name.toLowerCase()} and ${short.name.toLowerCase()} layers are both ${major.label.toLowerCase()}.`};
 return {status:'conflicting',text:`Major trend: ${major.label.toLowerCase()} (${major.name.toLowerCase()}). Short-term direction: ${short.label.toLowerCase()} (${short.name.toLowerCase()}). Potential condition: a short-term ${short.label==='Bearish'?'pullback':'bounce'} inside the larger trend. Timeframes conflict.`};
}
