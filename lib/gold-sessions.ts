import {zonedToUtc} from './calendar';
import {eventDayEnd,eventSortTime} from './event-clock';
import type {Bar} from './strategies/types';
import type {Direction,Event} from './types';

export type SessionId='asian'|'london'|'new-york';
export const SESSIONS={asian:{label:'Asian',zone:'Asia/Tokyo',start:9,end:18},london:{label:'London',zone:'Europe/London',start:8,end:17},'new-york':{label:'New York',zone:'America/New_York',start:8,end:17}} as const;
export const M15=900_000;
export type Window={id:SessionId;day:string;start:number;end:number};
export function localDay(ms:number,zone:string):string{
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
/** Weekday analytical windows, not a broker holiday or exchange-hours calendar. */
export function windows(id:SessionId,now:number):Window[]{
 const cfg=SESSIONS[id],d=Date.parse(localDay(now,cfg.zone)+'T00:00:00Z');
 return Array.from({length:22},(_,i)=>new Date(d+(i-14)*86400_000)).filter(t=>t.getUTCDay()!==0&&t.getUTCDay()!==6).map(t=>{
  const y=t.getUTCFullYear(),m=t.getUTCMonth()+1,day=t.getUTCDate();
  return {id,day:t.toISOString().slice(0,10),start:zonedToUtc(y,m,day,cfg.start,0,cfg.zone),end:zonedToUtc(y,m,day,cfg.end,0,cfg.zone)};
 });
}
export function sessionClock(id:SessionId,now:number){
 const all=windows(id,now),current=all.find(w=>w.start<=now&&now<w.end)??null;
 const previous=all.filter(w=>w.end<=now).at(-1)??null,next=all.find(w=>w.start>now)??null;
 return {current,previous,next,window:current??previous,active:current!==null};
}
export type Range={start:number;end:number;bars:number;open:number;high:number;low:number;close:number;move:number;size:number};
/** Require every expected completed M15 candle; a missing bar invalidates the range. */
export function rangeFor(bars:Bar[],start:number,end:number,now:number):Range|null{
 const cutoff=Math.min(end,Math.floor(now/M15)*M15),expected=(cutoff-start)/M15;
 if(!Number.isInteger(expected)||expected<1)return null;
 const selected=bars.filter(b=>b.closed&&b.timestamp>=start&&b.timestamp<cutoff&&b.timestamp+M15<=now).sort((a,b)=>a.timestamp-b.timestamp);
 if(selected.length!==expected||selected.some((b,i)=>b.timestamp!==start+i*M15||![b.open,b.high,b.low,b.close].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)))return null;
 const first=selected[0],last=selected.at(-1)!,high=Math.max(...selected.map(b=>b.high)),low=Math.min(...selected.map(b=>b.low));
 return {start,end:cutoff,bars:expected,open:first.open,high,low,close:last.close,move:last.close-first.open,size:high-low};
}
export function priorReference(id:SessionId,before:number,bars:Bar[],now:number,allowPartial=false):Range|null{
 const w=windows(id,before).filter(w=>w.start<before&&(allowPartial||w.end<=before)).at(-1);
 return w?rangeFor(bars,w.start,Math.min(w.end,before),now):null;
}
export function rangeHistory(id:SessionId,bars:Bar[],now:number){
 const rows=windows(id,now).filter(w=>w.end<=now).flatMap(w=>{const r=rangeFor(bars,w.start,w.end,now);return r?[{day:w.day,...r}]:[];}).slice(-10);
 const sorted=rows.map(r=>r.size).sort((a,b)=>a-b),n=sorted.length;
 return {rows,median:n>=3?(sorted[Math.floor((n-1)/2)]+sorted[Math.ceil((n-1)/2)])/2:null,count:n};
}
export function priceAction(last:Bar|null,ref:Range|null){
 if(!last||!ref)return 'UNAVAILABLE';
 if(last.close>ref.high)return 'CLOSE_ABOVE';
 if(last.close<ref.low)return 'CLOSE_BELOW';
 if(last.high>ref.high&&last.low<ref.low)return 'BOTH_SIDES_REJECTED';
 if(last.high>ref.high&&last.close<=ref.high)return 'UPPER_REJECTION';
 if(last.low<ref.low&&last.close>=ref.low)return 'LOWER_REJECTION';
 return 'INSIDE_RANGE';
}
export type CalendarItem={id:string;title:string;country:string;time:string;timezone?:string;exact:boolean;impact:'HIGH'|'MEDIUM';actual:string|null;forecast:string|null;previous:string|null;source:string;url:string;stale:boolean};
const asText=(x:unknown)=>typeof x==='string'&&x.trim()?x.trim().slice(0,180):typeof x==='number'&&Number.isFinite(x)?String(x):null;
const COUNTRIES:Record<string,string>={'japan':'JP','china':'CN','australia':'AU','new zealand':'NZ','united states':'US','united kingdom':'GB','euro area':'EU'};
export function parseInternational(data:unknown):CalendarItem[]{
 if(!Array.isArray(data))throw Error('Unexpected calendar data');
 const out=new Map<string,CalendarItem>();
 for(const x of data){
  if(!x||typeof x!=='object')continue;
  const country=COUNTRIES[String(x.Country).toLowerCase()],id=asText(x.CalendarId),title=asText(x.Event),importance=Number(x.Importance);
  const raw=asText(x.Date);if(!country||!id||!title||!raw||![2,3].includes(importance)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/.test(raw))continue;
  const t=Date.parse(raw.endsWith('Z')?raw:raw+'Z');if(!Number.isFinite(t))continue;
  const url=typeof x.SourceURL==='string'&&/^https:\/\//i.test(x.SourceURL)?x.SourceURL:'https://tradingeconomics.com/calendar';
  out.set('te:'+id,{id:'te:'+id,title,country,time:new Date(t).toISOString(),exact:String(x.DateSpan)==='0',impact:importance===3?'HIGH':'MEDIUM',actual:asText(x.Actual),forecast:asText(x.Forecast),previous:asText(x.Previous),source:'Trading Economics · '+(asText(x.Source)??'calendar'),url,stale:false});
 }
 return [...out.values()];
}
export function officialCalendar(events:Event[]):CalendarItem[]{
 return events.filter(e=>e.impact!=='LOW'&&e.status!=='cancelled'&&e.status!=='postponed'&&e.verification!=='unverified'&&Number.isFinite(Date.parse(e.time))).map(e=>({id:e.id,title:e.title,country:e.country,time:e.time,timezone:e.timezone,exact:e.timePrecision==='datetime',impact:e.impact as 'HIGH'|'MEDIUM',actual:asText(e.actual),forecast:asText(e.forecast),previous:asText(e.previous),source:e.verification,url:e.url,stale:!!e.stale}));
}
export function sessionNews(id:'asian'|'new-york',items:CalendarItem[],complete:boolean,now:number){
 const regional=id==='asian'?['JP','CN','AU','NZ','US']:['US','GB','EU'];
 const relevant=items.filter(e=>regional.includes(e.country));
 const near=relevant.find(e=>e.impact==='HIGH'&&e.exact&&Date.parse(e.time)>=now-15*60_000&&Date.parse(e.time)<=now+30*60_000);
 // Estimated dates are intentionally not used as exact countdowns.
 const unknown=relevant.some(e=>e.impact==='HIGH'&&(!e.exact||e.stale)&&Math.abs(Date.parse(e.time)-now)<36*3600_000);
 const risk=near?'HIGH':!complete||unknown?'UNKNOWN':'NO_NEARBY_EVENT_IN_FEED';
 const upcoming=relevant.filter(e=>eventDayEnd(e)>now).sort((a,b)=>eventSortTime(a)-eventSortTime(b)).slice(0,12);
 return {risk,near:near??null,upcoming,complete};
}
export function sessionBias(o:{active:boolean;fresh:boolean;spotFresh:boolean;trend:Direction|null;action:string;newsRisk:string}){
 const bias=o.trend??'UNKNOWN';
 const status=!o.active?'OUTSIDE_SESSION':!o.fresh||!o.spotFresh||o.trend===null?'INSUFFICIENT_DATA':o.newsRisk==='HIGH'?'NEWS_WINDOW':o.newsRisk==='UNKNOWN'?'NEWS_COVERAGE_UNCERTAIN':o.action==='CLOSE_ABOVE'&&bias==='BULLISH'||o.action==='CLOSE_BELOW'&&bias==='BEARISH'?'ALIGNED_BREAKOUT':o.action.includes('REJECTION')||o.action==='BOTH_SIDES_REJECTED'?'RANGE_REJECTION':o.action==='CLOSE_ABOVE'||o.action==='CLOSE_BELOW'?'CONFLICTING':'WAITING_FOR_CONFIRMATION';
 return {bias,status};
}
