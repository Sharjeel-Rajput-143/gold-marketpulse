import {createHash} from 'node:crypto';
import type {Asset,Event,Impact,Verification} from './types';

const sha=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,16);
const BOTH:Asset[]=['BTC','GOLD'];

export const EVENT_TYPES:{type:string;re:RegExp;impact:Impact}[]=[
 {type:'FOMC_MINUTES',re:/fomc.*minutes|minutes of the (federal open market|fomc)/i,impact:'MEDIUM'},
 {type:'FOMC',re:/fomc|interest rate decision|federal funds rate/i,impact:'HIGH'},
 {type:'CPI',re:/consumer price index|\bcpi\b/i,impact:'HIGH'},
 {type:'PPI',re:/producer price index|\bppi\b/i,impact:'MEDIUM'},
 {type:'NFP',re:/employment situation|non-?farm payrolls?|\bnfp\b|jobs report/i,impact:'HIGH'},
 {type:'UNEMPLOYMENT',re:/unemployment rate/i,impact:'HIGH'},
 {type:'JOBLESS_CLAIMS',re:/jobless claims|unemployment insurance weekly claims/i,impact:'MEDIUM'},
 {type:'PCE',re:/personal income and outlays|\bpce\b/i,impact:'HIGH'},
 {type:'GDP',re:/gross domestic product|\bgdp \((advance|second|third|initial|preliminary)/i,impact:'HIGH'},
 {type:'RETAIL_SALES',re:/retail (and food services )?sales|monthly sales for retail/i,impact:'MEDIUM'},
 {type:'ISM',re:/\bism\b|purchasing managers|\bpmi\b/i,impact:'MEDIUM'},
 {type:'JOLTS',re:/jolts|job openings and labor turnover/i,impact:'MEDIUM'},
 {type:'ADP',re:/\badp\b/i,impact:'MEDIUM'},
 {type:'FED_SPEECH',re:/fed(eral reserve)?.*(speech|speaks|testimony)|powell (speaks|testifies)/i,impact:'MEDIUM'},
];
export function classifyEvent(title:string):{type:string;impact:Impact}|null{
 const t=EVENT_TYPES.find(x=>x.re.test(title));
 return t?{type:t.type,impact:t.impact}:null;
}

// --- time zone helpers ------------------------------------------------------------------------------------------
const fmtCache=new Map<string,Intl.DateTimeFormat>();
function parts(date:number,tz:string){
 let f=fmtCache.get(tz);
 if(!f){f=new Intl.DateTimeFormat('en-US',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});fmtCache.set(tz,f);}
 const p=Object.fromEntries(f.formatToParts(new Date(date)).map(x=>[x.type,x.value]));
 return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
}
/** Converts a wall-clock time in an IANA zone to a UTC timestamp (handles DST by iterating). */
export function zonedToUtc(y:number,mo:number,d:number,h:number,mi:number,tz='America/New_York'):number{
 const wall=Date.UTC(y,mo-1,d,h,mi);let t=wall;
 for(let i=0;i<3;i++)t+=wall-parts(t,tz);
 return t;
}
export const etDay=(ms:number)=>new Date(parts(ms,'America/New_York')).toISOString().slice(0,10);
const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
const monthNo=(s:string)=>MONTHS.findIndex(m=>m.startsWith(s.trim().toLowerCase().slice(0,3)))+1;

type Base=Omit<Event,'id'|'updatedAt'|'status'>;
const mk=(b:Omit<Base,'country'|'currency'|'affects'|'previous'|'forecast'|'actual'|'timezone'>&Partial<Base>,now:number):Event=>{
 const e:Event={country:'US',currency:'USD',timezone:'America/New_York',previous:null,forecast:null,actual:null,affects:BOTH,...b,id:'',updatedAt:new Date(now).toISOString(),status:'upcoming'};
 e.id=sha(`${e.type}|${etDay(Date.parse(e.time))}|${e.title.toLowerCase()}`);
 return e;
};

// --- Federal Reserve (official FOMC calendar page) -------------------------------------------------------------
export const FOMC_URL='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
/** Parses the official FOMC calendar page: decisions (2:00 PM ET on the last meeting day) and published minutes dates. */
export function parseFomcCalendar(html:string,now=Date.now()):Event[]{
 const out:Event[]=[];
 for(const block of html.split(/(?=<h4><a id="\d+">\d{4} FOMC Meetings)/)){
  const year=+(block.match(/^<h4><a id="\d+">(\d{4}) FOMC Meetings/)?.[1]??0);
  if(!year)continue;
  const idx=[...block.matchAll(/fomc-meeting__month[^>]*><strong>([^<]+)<\/strong>/g)];
  idx.forEach((m,i)=>{
   const seg=block.slice(m.index!,idx[i+1]?.index??block.length);
   const dateText=seg.match(/fomc-meeting__date[^>]*>([^<]+)</)?.[1]??'';
   if(/notation/i.test(dateText))return; // unscheduled notation votes are not market events
   const d=dateText.match(/^\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?(\*)?/);if(!d)return;
   const months=m[1].split('/').map(monthNo).filter(Boolean);if(!months.length)return;
   const start=+d[1],end=d[2]?+d[2]:start;
   const endMonth=end<start?(months[1]??months[0]+1):months[0];
   const endYear=endMonth<months[0]?year+1:year;
   const label=`${m[1].trim()} ${start}${d[2]?`–${end}`:''}`;
   const hasSep=!!d[3];
   out.push(mk({type:'FOMC',title:`FOMC Interest Rate Decision (${label} meeting)${hasSep?' with Summary of Economic Projections':''}`,time:new Date(zonedToUtc(endYear,endMonth,end,14,0)).toISOString(),timePrecision:'datetime',impact:'HIGH',url:FOMC_URL,verification:'official-page',sourceIds:['fed-fomc-calendar']},now));
   const rel=seg.match(/\(Released ([A-Za-z]+) (\d{1,2}), (\d{4})\)/);
   if(rel)out.push(mk({type:'FOMC_MINUTES',title:`FOMC Minutes (${label} meeting)`,time:new Date(zonedToUtc(+rel[3],monthNo(rel[1]),+rel[2],14,0)).toISOString(),timePrecision:'datetime',impact:'MEDIUM',url:FOMC_URL,verification:'official-page',sourceIds:['fed-fomc-calendar']},now));
  });
 }
 return out;
}

// --- BEA (official release schedule page) ----------------------------------------------------------------------
export const BEA_URL='https://www.bea.gov/news/schedule';
export function parseBeaSchedule(html:string,now=Date.now()):Event[]{
 const out:Event[]=[];let year=new Date(now).getUTCFullYear();
 for(const row of html.match(/<tr[\s\S]*?<\/tr>/g)??[]){
  const y=row.match(/Year\s+(\d{4})/);if(y&&!/release-date/.test(row)){year=+y[1];continue;}
  const date=row.match(/release-date">([A-Za-z]+) (\d{1,2})</),time=row.match(/(\d{1,2}):(\d{2}) ([AP])M/),title=row.match(/release-title[^>]*>([^<]+)</);
  if(!date||!time||!title)continue;
  const name=title[1].replace(/\s+/g,' ').trim(),c=classifyEvent(name);
  if(!c||(c.type!=='GDP'&&c.type!=='PCE'))continue; // keep only the releases this product monitors
  let h=+time[1]%12;if(time[3]==='P')h+=12;
  out.push(mk({type:c.type,title:name,time:new Date(zonedToUtc(year,monthNo(date[1]),+date[2],h,+time[2])).toISOString(),timePrecision:'datetime',impact:c.impact,url:BEA_URL,verification:'official-page',sourceIds:['bea-schedule']},now));
 }
 return out;
}

// --- FRED release dates (official API, free key required, date only) --------------------------------------------
export function parseFredReleaseDates(json:unknown,now=Date.now()):Event[]{
 const rows=(json as {release_dates?:{release_id:number;release_name:string;date:string}[]})?.release_dates;
 if(!Array.isArray(rows))throw Error('Unexpected FRED response');
 const out:Event[]=[];
 for(const r of rows){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date))continue;
  const c=classifyEvent(r.release_name);if(!c||c.type==='FOMC'||c.type==='FED_SPEECH')continue;
  // FRED publishes the release DATE only. The clock time is not provided, so it is not invented: precision stays 'date'.
  out.push(mk({type:c.type,title:r.release_name,time:`${r.date}T00:00:00.000Z`,timePrecision:'date',impact:c.impact,url:`https://fred.stlouisfed.org/releases?rid=${r.release_id}`,verification:'official-api',sourceIds:['fred-releases']},now));
 }
 return out;
}

// --- merging ---------------------------------------------------------------------------------------------------
const RANK:Record<Verification,number>={'manual-verified':0,'official-api':1,'official-page':2,'unverified':3};
// Country/currency are part of identity: US and Japanese releases cannot collapse together.
const key=(e:Event)=>`${e.country}|${e.currency}|${e.type==='OTHER'?e.title.toLowerCase().replace(/\W+/g,' ').trim():e.type}|${e.timePrecision==='date'?e.time.slice(0,10):e.country==='US'?etDay(Date.parse(e.time)):new Date(Date.parse(e.time)+9*3600_000).toISOString().slice(0,10)}`;

/** Merges events from several providers, removing duplicates. Higher-verification records win; missing values are filled from the others. */
export function mergeEvents(groups:{events:Event[];stale:boolean}[],now=Date.now()):Event[]{
 const map=new Map<string,{list:Event[];fresh:boolean}>();
 for(const g of groups)for(const e of g.events){
  // Date-only records (FRED) collapse into a datetime record of the same type on the same day.
  const k=key(e),entry=map.get(k)??{list:[],fresh:false};
  entry.list.push(e);entry.fresh||=!g.stale;map.set(k,entry);
 }
 const out:Event[]=[];
 for(const {list,fresh} of map.values()){
  const sorted=[...list].sort((a,b)=>(a.timePrecision===b.timePrecision?0:a.timePrecision==='datetime'?-1:1)||RANK[a.verification]-RANK[b.verification]);
  const base={...sorted[0]};
  const best=[...list].sort((a,b)=>RANK[a.verification]-RANK[b.verification])[0];
  for(const f of ['previous','forecast','actual'] as const)base[f]=best[f]??list.map(x=>x[f]).find(v=>v!==null&&v!==undefined)??null;
  base.verification=best.verification;base.url=best.url;
  if(best.status==='postponed'||best.status==='cancelled')base.status=best.status;
  base.sourceIds=[...new Set(list.flatMap(x=>x.sourceIds))];
  base.stale=!fresh;
  out.push(base);
 }
 return finalize(out,now);
}
/** Derives 'released' for past datetime events unless postponed/cancelled. Date-only events turn 'released' after their day ends. */
export function finalize(events:Event[],now=Date.now()):Event[]{
 return events.map(e=>{
  if(e.status==='postponed'||e.status==='cancelled')return e;
  const t=Date.parse(e.time),over=e.timePrecision==='date'?t+86400000:t;
  return {...e,status:now>=over?'released':'upcoming'} as Event;
 }).sort((a,b)=>a.time.localeCompare(b.time));
}

// --- admin-managed (manual) records ----------------------------------------------------------------------------
const val=(v:unknown):string|number|null=>v===null||v===undefined||v===''?null:typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'?v.trim().slice(0,40):null;
/** Validates a manual event from the admin API. Unknown values stay null; nothing is defaulted to a made-up number. */
export function validateManualEvent(b:unknown,now=Date.now()):Event{
 const o=(b&&typeof b==='object'?b:{}) as Record<string,unknown>;
 const title=typeof o.title==='string'?o.title.replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,160):'';
 if(!title)throw Error('title is required');
 const ts=Date.parse(String(o.time));if(!Number.isFinite(ts))throw Error('time must be an ISO date-time (UTC)');
 const precision=o.timePrecision==='date'?'date':'datetime';
 const c=classifyEvent(title);
 const impact=(['HIGH','MEDIUM','LOW'] as const).find(x=>x===o.impact)??c?.impact??'MEDIUM';
 const status=(['upcoming','released','postponed','cancelled'] as const).find(x=>x===o.status)??'upcoming';
 const verification:Verification=o.verification==='unverified'?'unverified':'manual-verified';
 let url='';if(typeof o.url==='string'&&o.url){try{const u=new URL(o.url);if(u.protocol==='https:')url=u.toString();else throw 0;}catch{throw Error('url must be a valid https:// URL');}}
 const affects=Array.isArray(o.affects)?(o.affects.filter(a=>a==='BTC'||a==='GOLD') as Asset[]):BOTH;
 const e=mk({type:typeof o.type==='string'&&/^[A-Z_]{2,20}$/.test(o.type)?o.type:c?.type??'OTHER',title,time:new Date(ts).toISOString(),timePrecision:precision,impact,url,verification,sourceIds:['manual'],affects:affects.length?affects:BOTH,
  country:typeof o.country==='string'?o.country.slice(0,2).toUpperCase():'US',currency:typeof o.currency==='string'?o.currency.slice(0,3).toUpperCase():'USD',
  timezone:typeof o.timezone==='string'&&/^[A-Za-z_]+\/[A-Za-z_]+$/.test(o.timezone)?o.timezone:'America/New_York',
  previous:val(o.previous),forecast:val(o.forecast),actual:val(o.actual)},now);
 e.status=status;
 if(typeof o.id==='string'&&/^[a-f0-9]{16}$/.test(o.id))e.id=o.id;
 return e;
}
