import {PRIORITY,TIMEFRAMES,type ProviderId,type ProviderResult,type Rating,type Status,type Tf} from './providers/types';

/**
 * External signal consensus, calculated separately for each timeframe from fresh, comparable provider readings (never mixing timeframes).
 * Only EXTERNAL providers count; the Exness CFD rating is returned separately as a reference. At least `minSources` valid external readings
 * are needed before a consensus is published. "Agreement" is the share of providers pointing the same way as the consensus - a measure of
 * how much the sources agree, not a probability that a trade will succeed.
 */
export type ConsensusLabel='STRONG BUY'|'BUY'|'NEUTRAL'|'SELL'|'STRONG SELL';
export function labelFor(score:number):ConsensusLabel{
 if(score>=1.5)return 'STRONG BUY';
 if(score>=0.5)return 'BUY';
 if(score<=-1.5)return 'STRONG SELL';
 if(score<=-0.5)return 'SELL';
 return 'NEUTRAL';
}
const dirOf=(label:ConsensusLabel)=>label.endsWith('BUY')?1:label.endsWith('SELL')?-1:0;
export type Weights=Partial<Record<ProviderId,number>>;
/** NQ_PROVIDER_WEIGHTS='{"twelve-data":1,"live-index":1}'. Equal weights by default; invalid or non-positive entries fall back to 1. */
export function parseWeights(raw:string|undefined):Weights{
 if(!raw)return {};
 try{const j=JSON.parse(raw) as Record<string,unknown>,out:Weights={};for(const [k,v] of Object.entries(j))if(typeof v==='number'&&Number.isFinite(v)&&v>0)out[k as ProviderId]=v;return out;}catch{return {};}
}
export type Source={provider:ProviderId;rating:Rating;score:number;weight:number;status:Status;providerTimestamp:number|null};
export type TfConsensus={
 timeframe:Tf;published:boolean;reason?:string;score:number|null;label:ConsensusLabel|null;
 sources:Source[];excluded:{provider:ProviderId;reason:string}[];
 bullish:number;bearish:number;neutral:number;agreementPct:number|null;status:Status;lastProviderTimestamp:number|null;
};
export function consensusFor(tf:Tf,results:ProviderResult[],o:{weights?:Weights;minSources?:number}={}):TfConsensus{
 const min=o.minSources??2,weights=o.weights??{},sources:Source[]=[],excluded:TfConsensus['excluded']=[];
 for(const r of results){
  if(!r.external)continue;
  const x=r.readings[tf];
  if(!x||x.score===null||x.rating==='UNAVAILABLE'){excluded.push({provider:r.provider,reason:x?.reason??'Unavailable'});continue;}
  if(x.status!=='LIVE'&&x.status!=='DELAYED'){excluded.push({provider:r.provider,reason:`${x.status.toLowerCase()} reading excluded`});continue;}
  sources.push({provider:r.provider,rating:x.rating,score:x.score,weight:weights[r.provider]??1,status:x.status,providerTimestamp:x.providerTimestamp});
 }
 const base={timeframe:tf,sources,excluded,bullish:sources.filter(s=>s.score>0).length,bearish:sources.filter(s=>s.score<0).length,neutral:sources.filter(s=>s.score===0).length};
 const last=sources.reduce<number|null>((m,s)=>s.providerTimestamp!==null&&(m===null||s.providerTimestamp>m)?s.providerTimestamp:m,null);
 if(sources.length<min)return {...base,published:false,reason:`Needs at least ${min} valid external sources; ${sources.length} available`,score:null,label:null,agreementPct:null,status:sources.length?sources[0].status:'UNAVAILABLE',lastProviderTimestamp:last};
 const wsum=sources.reduce((a,s)=>a+s.weight,0),score=sources.reduce((a,s)=>a+s.score*s.weight,0)/wsum,label=labelFor(score),d=dirOf(label);
 const agree=sources.filter(s=>Math.sign(s.score)===d).length;
 return {...base,published:true,score:+score.toFixed(3),label,agreementPct:Math.round(100*agree/sources.length),status:sources.every(s=>s.status==='LIVE')?'LIVE':'DELAYED',lastProviderTimestamp:last};
}
export type Overall={published:boolean;label:ConsensusLabel|null;score:number|null;timeframes:Tf[];status:Status;reason?:string};
export type ConsensusSet={byTimeframe:Record<Tf,TfConsensus>;overall:Overall;exnessReference:Record<Tf,{rating:Rating;score:number|null;status:Status}>};
export function buildConsensus(results:ProviderResult[],o:{weights?:Weights;minSources?:number}={}):ConsensusSet{
 const byTimeframe={} as Record<Tf,TfConsensus>,exnessReference={} as ConsensusSet['exnessReference'];
 const ex=results.find(r=>r.provider==='exness');
 for(const tf of TIMEFRAMES){
  byTimeframe[tf]=consensusFor(tf,results,o);
  const r=ex?.readings[tf];exnessReference[tf]={rating:r?.rating??'UNAVAILABLE',score:r?.score??null,status:r?.status??'UNAVAILABLE'};
 }
 // Overall direction: mean of the PUBLISHED timeframe consensus scores for the priority timeframes (each timeframe is still calculated on its own).
 const used=PRIORITY.filter(tf=>byTimeframe[tf].published);
 if(!used.length)return {byTimeframe,exnessReference,overall:{published:false,label:null,score:null,timeframes:[],status:'UNAVAILABLE',reason:'No priority timeframe (M5, M15, H1) has a published consensus'}};
 const score=used.reduce((a,tf)=>a+(byTimeframe[tf].score as number),0)/used.length;
 return {byTimeframe,exnessReference,overall:{published:true,label:labelFor(score),score:+score.toFixed(3),timeframes:used,status:used.every(tf=>byTimeframe[tf].status==='LIVE')?'LIVE':'DELAYED'}};
}
