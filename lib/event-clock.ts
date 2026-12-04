export type ClockEvent={time:string;timePrecision?:'date'|'datetime';exact?:boolean;timezone?:string;status?:string;cancelled?:boolean;stale?:boolean;actual?:string|number|null};
export const dateOnly=(e:ClockEvent)=>e.timePrecision==='date'||e.exact===false;
export function hasValue(v:unknown){return v!==null&&v!==undefined&&String(v).trim()!=='';}
const wall=(ms:number,zone:string)=>{
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(ms).map(x=>[x.type,x.value]));
 return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
};
/** Date-only calendar records encode the calendar date, not a release instant. Midnight is a day boundary only. */
export function dayBoundary(e:ClockEvent,offset=0){
 const date=e.time.slice(0,10),base=Date.parse(date+'T00:00:00Z');
 if(!Number.isFinite(base))return {at:NaN,zone:'UTC'};
 const target=base+offset*86400000;
 let zone=e.timezone||'UTC',at=target;
 try{for(let i=0;i<3;i++)at+=target-wall(at,zone);}
 catch{zone='UTC';at=target;}
 return {at,zone};
}
export const eventSortTime=(e:ClockEvent)=>dateOnly(e)?dayBoundary(e).at:Date.parse(e.time);
export const eventDayEnd=(e:ClockEvent)=>dateOnly(e)?dayBoundary(e,1).at:Date.parse(e.time);
export function remaining(ms:number){
 const s=Math.max(0,Math.ceil(ms/1000)),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),sec=s%60,pad=(n:number)=>String(n).padStart(2,'0');
 return (d?d+'d ':'')+pad(h)+'h '+pad(m)+'m '+pad(sec)+'s';
}
export function releaseClock(e:ClockEvent,now:number,stale=false){
 const isDate=dateOnly(e),boundary=isDate?dayBoundary(e):{at:Date.parse(e.time),zone:'PKT'};
 if(e.status==='postponed')return {status:'Postponed',countdown:null,label:'New date pending',tone:'muted'};
 if(e.cancelled||e.status==='cancelled')return {status:'Cancelled',countdown:null,label:'No countdown',tone:'muted'};
 if(stale||e.stale)return {status:'Refresh required',countdown:null,label:'Schedule may be outdated',tone:'muted'};
 if(hasValue(e.actual))return {status:'Reported',countdown:null,label:'Actual value published',tone:'up'};
 if(!Number.isFinite(boundary.at)||!Number.isFinite(now)||now<=0)return {status:'Coming soon',countdown:null,label:'Schedule pending',tone:'muted'};
 if(now<boundary.at)return {status:'Coming soon',countdown:remaining(boundary.at-now),label:isDate?'Until scheduled day ('+boundary.zone+') · time TBA':'Until scheduled release · PKT',tone:'accent'};
 if(isDate&&now<eventDayEnd(e))return {status:'Scheduled today',countdown:null,label:'Release time TBA · '+boundary.zone,tone:'accent'};
 return {status:'Awaiting update',countdown:null,label:isDate?'Scheduled day passed · actual not published':'Scheduled time passed · actual not published',tone:'muted'};
}
export function releaseValue(field:'Previous'|'Forecast'|'Actual'|'Prior before revision',value:string|number|null|undefined,e:ClockEvent,now:number,stale=false){
 if(hasValue(value))return String(value);
 if(field==='Previous'||field==='Prior before revision')return 'Not published';
 if(field==='Forecast')return 'Not published';
 const clock=releaseClock(e,now,stale);
 return clock.status==='Coming soon'||clock.status==='Scheduled today'?'Coming soon':clock.status==='Reported'?'Not published':clock.status;
}
