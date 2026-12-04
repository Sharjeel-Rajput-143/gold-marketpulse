import type {Event, Impact} from './types';

export type Bias = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNKNOWN';
export type Release = {id:string; title:string; time:string; timezone?:string; exact:boolean; impact:Impact; actual:string|null; forecast:string|null; previous:string|null; priorBeforeRevision:string|null; source:string; url:string; updatedAt:string|null; stale:boolean; cancelled:boolean};
export type Sample = {at:number; price:number; source:string};
export type Reaction = {minutes:number; status:'pending'|'unavailable'|'observed'; change:number|null; percent:number|null; observedAt:string|null; match:'matched'|'contradicted'|'inconclusive'|null};
export const WINDOWS=[1,5,15,30,60] as const;
const TOLERANCE=90_000;
const clean=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v.trim().slice(0,180):typeof v==='number'&&Number.isFinite(v)?String(v):null;
/** Explicit UTC or offset only; provider's ISO timestamps without offset are documented as UTC. */
export function utc(v:unknown):string|null {
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(v))return null;
 const ms=Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(v)?v:v+'Z');
 return Number.isFinite(ms)?new Date(ms).toISOString():null;
}
/** Preserve each upstream CalendarId; do not merge CPI variants on date alone. */
export function parseTradingEconomics(data:unknown):Release[]{
 if(!Array.isArray(data))throw Error('Unexpected calendar response');
 const out=new Map<string,Release>();
 for(const raw of data){
  if(!raw||typeof raw!=='object')continue;
  const r=raw as Record<string,unknown>, id=clean(r.CalendarId),title=clean(r.Event),time=utc(r.Date);
  if(r.Country!=='United States'||!id||!title||!time||!/^\d+$/.test(id))continue;
  const importance=Number(r.Importance);if(importance!==2&&importance!==3)continue;
  let url='https://tradingeconomics.com/calendar';
  if(typeof r.URL==='string'&&/^\/united-states\/[a-z0-9-]+$/.test(r.URL))url='https://tradingeconomics.com'+r.URL;
  out.set(id,{id:'te:'+id,title,time,exact:r.DateSpan===0||r.DateSpan==='0',impact:importance===3?'HIGH':'MEDIUM',actual:clean(r.Actual),forecast:clean(r.Forecast),previous:clean(r.Previous),priorBeforeRevision:clean(r.Revised),source:'Trading Economics',url,updatedAt:utc(r.LastUpdate),stale:false,cancelled:false});
 }
 return [...out.values()].sort((a,b)=>a.time.localeCompare(b.time));
}
export function fromCalendar(e:Event):Release {
 return {id:'calendar:'+e.id,title:e.title,time:e.time,timezone:e.timezone,exact:e.timePrecision==='datetime',impact:e.impact,actual:clean(e.actual),forecast:clean(e.forecast),previous:clean(e.previous),priorBeforeRevision:null,source:e.verification,url:e.url,updatedAt:e.updatedAt,stale:!!e.stale||e.verification==='unverified',cancelled:e.status==='cancelled'||e.status==='postponed'};
}
/** Reject ranges, missing values, mixed units and non-numeric strings. Normalize K/M/B/T. */
export function numeric(v:string|null):{value:number;unit:string}|null {
 const m=v?.trim().match(/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)\s*([KMBT%])?$/i);
 if(!m)return null;
 const suffix=(m[2]??'').toUpperCase();
 const multiplier=({K:1e3,M:1e6,B:1e9,T:1e12} as Record<string,number>)[suffix]??1;
 const value=Number(m[1].replace(/,/g,''))*multiplier;
 return Number.isFinite(value)?{value,unit:suffix==='%'?'percentage points':'number'}:null;
}
const inverse=/\b(?:unemployment rate|initial jobless claims|continuing jobless claims|jobless claims)\b/i;
const normal=/\b(?:consumer price index|cpi|ppi|producer price index|core pce price index|pce price index|non[ -]?farm payrolls|employment change|retail sales|gdp growth|gross domestic product|consumer sentiment|consumer confidence|ism (?:manufacturing|non-manufacturing|services) pmi|fed interest rate decision|fomc interest rate decision)\b/i;
export function assess(e:Release,now=Date.now()):{bias:Bias;surprise:number|null;unit:string|null;reason:string}{
 const unknown=(reason:string)=>({bias:'UNKNOWN' as const,surprise:null,unit:null,reason});
 if(e.cancelled||e.stale||!e.exact||!Number.isFinite(Date.parse(e.time))||Date.parse(e.time)>now)return unknown('Release is not confirmed, precisely timed and fresh.');
 const a=numeric(e.actual),f=numeric(e.forecast);
 if(!a||!f||a.unit!==f.unit)return unknown('Comparable actual and consensus forecast are required.');
 const surprise=Number((a.value-f.value).toPrecision(12)),unit=a.unit;
 // Restrict rate rules to explicit rate decisions; do not infer a stance from speeches, minutes or ranges.
 const inv=inverse.test(e.title), recognized=inv||normal.test(e.title);
 if(!recognized)return {bias:'UNKNOWN',surprise,unit,reason:'No validated directional rule for this release.'};
 if(surprise===0)return {bias:'NEUTRAL',surprise,unit,reason:'Actual matches consensus; no surprise-based direction.'};
 const bullish=(surprise>0)===inv;
 return {bias:bullish?'BULLISH':'BEARISH',surprise,unit,reason:bullish?'The surprise may ease dollar/yield pressure and support gold.':'The surprise may increase dollar/yield pressure and weigh on gold.'};
}
/** An opposing, simultaneous release invalidates a single-release directional comparison. */
export function conflicting(e:Release,all:Release[],now=Date.now()):boolean {
 const b=assess(e,now).bias;
 if(b!=='BULLISH'&&b!=='BEARISH')return false;
 return all.some(x=>x.id!==e.id&&Math.abs(Date.parse(x.time)-Date.parse(e.time))<=60_000&&assess(x,now).bias===(b==='BULLISH'?'BEARISH':'BULLISH'));
}
/** Only provider-timestamped, same-source spot quotes. Never substitute PAXG or an API fetch timestamp. */
export function spotSample(q:{price:number;source:string;providerAt:string|null}|undefined,now=Date.now()):Sample|null {
 if(!q||q.source!=='Gold API XAU/USD spot'||!q.providerAt)return null;
 const at=Date.parse(q.providerAt);
 if(!Number.isFinite(at)||at>now||now-at>TOLERANCE||!Number.isFinite(q.price)||q.price<=0)return null;
 return {at,price:q.price,source:q.source};
}
export function retainSamples(existing:Sample[],sample:Sample|null,now=Date.now()):Sample[]{
 const by=new Map<number,Sample>();
 for(const s of [...existing,...(sample?[sample]:[])])if(s.at<=now&&s.at>=now-7*86400_000&&Number.isFinite(s.price)&&s.price>0)by.set(s.at,s);
 return [...by.values()].sort((a,b)=>a.at-b.at).slice(-20_000);
}
export function reactions(e:Release,samples:Sample[],bias:Bias,now=Date.now()):Reaction[]{
 const t=Date.parse(e.time),sorted=samples.filter(s=>s.at<=now&&s.source==='Gold API XAU/USD spot'&&Number.isFinite(s.price)&&s.price>0).sort((a,b)=>a.at-b.at);
 const base=sorted.filter(s=>s.at<t&&s.at>=t-TOLERANCE).at(-1);
 return WINDOWS.map(minutes=>{
  const target=t+minutes*60_000;
  const point=sorted.find(s=>s.at>=target&&s.at<=target+TOLERANCE);
  const empty=(status:Reaction['status']):Reaction=>({minutes,status,change:null,percent:null,observedAt:null,match:null});
  if(e.cancelled||e.stale||!e.exact||!Number.isFinite(t))return empty('unavailable');
  if(!base||!point)return empty(now<=target+TOLERANCE?'pending':'unavailable');
  const change=point.price-base.price, percent=change/base.price*100;
  const match=bias==='UNKNOWN'||bias==='NEUTRAL'||Math.abs(percent)<0.01?'inconclusive':(change>0)===(bias==='BULLISH')?'matched':'contradicted';
  return {minutes,status:'observed',change,percent,observedAt:new Date(point.at).toISOString(),match};
 });
}
