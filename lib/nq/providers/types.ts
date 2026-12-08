/**
 * Common types for the NQ external-signal system. INFORMATIONAL ONLY: nothing under lib/nq is imported by the execution engine
 * (lib/nq-exec.ts, lib/nq-live.ts, lib/exness/trading.ts) and a test enforces it.
 */
export const TIMEFRAMES=['M1','M5','M15','M30','H1','H4','D1'] as const;
export type Tf=typeof TIMEFRAMES[number];
export const TF_MS:Record<Tf,number>={M1:60_000,M5:300_000,M15:900_000,M30:1_800_000,H1:3_600_000,H4:14_400_000,D1:86_400_000};
/** Prioritised timeframes, shown first and used for the overall direction. */
export const PRIORITY:Tf[]=['M5','M15','H1'];

export type Rating='STRONG_BUY'|'BUY'|'NEUTRAL'|'SELL'|'STRONG_SELL'|'UNAVAILABLE';
export const RATING_VALUE:Record<Exclude<Rating,'UNAVAILABLE'>,number>={STRONG_BUY:2,BUY:1,NEUTRAL:0,SELL:-1,STRONG_SELL:-2};
/** Normalised value of a rating: +2 .. -2, or null when unavailable. */
export const ratingValue=(r:Rating):number|null=>r==='UNAVAILABLE'?null:RATING_VALUE[r];
export const valueToRating=(v:number|null):Rating=>v===2?'STRONG_BUY':v===1?'BUY':v===0?'NEUTRAL':v===-1?'SELL':v===-2?'STRONG_SELL':'UNAVAILABLE';

/** LIVE: newest closed candle is current. DELAYED: behind by up to 30 minutes. STALE: older. UNAVAILABLE: no data. Never LIVE when behind. */
export type Status='LIVE'|'DELAYED'|'STALE'|'UNAVAILABLE';
export type ProviderId='live-index'|'investing'|'twelve-data'|'exness';

export type Indicators={
 rsi14:number|null;macd:number|null;macdSignal:number|null;macdHist:number|null;adx14:number|null;atr14:number|null;cci20:number|null;
 stochK:number|null;stochD:number|null;bbUpper:number|null;bbMiddle:number|null;bbLower:number|null;
 sma20:number|null;sma50:number|null;sma100:number|null;ema20:number|null;ema50:number|null;ema100:number|null;ema200:number|null;
};
export type Levels={
 pivots:{pp:number;r1:number;r2:number;r3:number;s1:number;s2:number;s3:number;basis:'previous D1 candle (classic)'}|null;
 support:number[];resistance:number[];
};
export type Counts={buy:number;sell:number;neutral:number};
export type GroupRating={score:number|null;rating:Rating;counts:Counts};
export type Reading={
 provider:ProviderId;instrument:string;timeframe:Tf;
 /** normalised rating (+2..-2) and the provider's own value/label alongside it */
 rating:Rating;score:number|null;providerRating:string|null;providerScore:number|null;
 ma:GroupRating|null;oscillators:GroupRating|null;counts:Counts|null;excluded:string[];
 indicators:Indicators|null;levels:Levels|null;
 /** close time of the newest closed candle the reading is based on (provider time), kept separate from fetchedAt */
 providerTimestamp:number|null;fetchedAt:number;status:Status;lagMs:number|null;
 price:number|null;reason?:string;
};
export type ProviderResult={
 provider:ProviderId;label:string;instrument:string|null;
 /** where the prices come from: exchange futures, a CFD feed, a cash index; never mixed */
 market:'NQ futures / Nasdaq-100 (external)'|'Exness USTEC CFD (broker)'|'unknown';
 /** false for the Exness reading, which is the broker reference and not an external source */
 external:boolean;
 available:boolean;reason?:string;fetchedAt:number;
 readings:Record<Tf,Reading>;
};
export interface Provider{
 id:ProviderId;label:string;external:boolean;
 /** Fetches every enabled timeframe. Must not throw: failures become unavailable readings. */
 fetch(now?:number):Promise<ProviderResult>;
}
export type ProviderAccess={
 provider:ProviderId|'tradingview-methodology';url:string;status:'integrated'|'integrated-needs-key'|'not-authorized'|'methodology-only';
 summary:string;
};

export function unavailableReading(provider:ProviderId,instrument:string,timeframe:Tf,reason:string,now=Date.now()):Reading{
 return {provider,instrument,timeframe,rating:'UNAVAILABLE',score:null,providerRating:null,providerScore:null,ma:null,oscillators:null,counts:null,excluded:[],indicators:null,levels:null,providerTimestamp:null,fetchedAt:now,status:'UNAVAILABLE',lagMs:null,price:null,reason};
}
export function unavailableResult(p:{id:ProviderId;label:string;external:boolean;market:ProviderResult['market']},reason:string,instrument:string|null=null,now=Date.now()):ProviderResult{
 const readings={} as Record<Tf,Reading>;
 for(const tf of TIMEFRAMES)readings[tf]=unavailableReading(p.id,instrument??'n/a',tf,reason,now);
 return {provider:p.id,label:p.label,instrument,market:p.market,external:p.external,available:false,reason,fetchedAt:now,readings};
}
/** Freshness of the newest closed candle: LIVE only while it is the most recent one the timeframe could have produced. */
export function freshness(closeTime:number|null,tf:Tf,now=Date.now()):{status:Status;lagMs:number|null}{
 if(closeTime===null)return {status:'UNAVAILABLE',lagMs:null};
 const lag=Math.max(0,now-closeTime),limit=TF_MS[tf]+90_000;
 return {status:lag<=limit?'LIVE':lag<=limit+30*60_000?'DELAYED':'STALE',lagMs:lag};
}
/** Recomputes freshness against the current time, so a cached reading can never keep a stale "LIVE" label. */
export function withFreshStatus(x:Reading,now=Date.now()):Reading{
 if(x.rating==='UNAVAILABLE'||x.providerTimestamp===null)return x;
 const f=freshness(x.providerTimestamp,x.timeframe,now);return {...x,status:f.status,lagMs:f.lagMs};
}
