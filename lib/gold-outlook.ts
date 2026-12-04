import type {Event,Direction,Signal} from './types';
import type {TfAnalysis} from './strategies/regime';

export type Frame={tf:'M15'|'H1'|'H4';analysis:TfAnalysis|null;source:string|null;closedAt:number|null;stale:boolean};
export type MacroId='DTWEXBGS'|'DFII10';
export type Macro={id:MacroId;date:string;value:number;previousDate:string;previous:number;change:number;unit:'%'|'bp';stale:boolean;direction:Direction};
export type Range={high:number;low:number;lastClose:number;source:string;closedAt:number};
export type Scenario={above:string;below:string};
const sign=(d:Direction)=>d==='BULLISH'?1:d==='BEARISH'?-1:0;
const etDate=(ms:number)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
export function macroObservation(id:MacroId,data:unknown,now:number):Macro|null{
 const raw=(data as {observations?:unknown[]})?.observations;
 if(!Array.isArray(raw))return null;
 const today=new Date(now).toISOString().slice(0,10),byDate=new Map<string,number>();
 for(const v of raw){
  if(!v||typeof v!=='object')continue;
  const {date,value}=v as {date?:unknown;value?:unknown};
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today||!Number.isFinite(Date.parse(date)))continue;
  if(typeof value!=='string'&&typeof value!=='number')continue;
  if(typeof value==='string'&&!/^-?\d+(\.\d+)?$/.test(value.trim()))continue;
  const n=Number(value);if(!Number.isFinite(n)||(id==='DTWEXBGS'&&n<=0))continue;
  byDate.set(date,n);
 }
 const rows=[...byDate].sort((a,b)=>b[0].localeCompare(a[0]));
 if(rows.length<2)return null;
 const [[date,value],[previousDate,previous]]=rows;
 const change=id==='DFII10'?(value-previous)*100:(value/previous-1)*100;
 const stale=now-Date.parse(date)>7*86400_000||Date.parse(date)-Date.parse(previousDate)>7*86400_000;
 const threshold=id==='DFII10'?2:0.1;
 return {id,date,value,previousDate,previous,change:+change.toFixed(3),unit:id==='DFII10'?'bp':'%',stale,direction:stale?'NEUTRAL':change>threshold?'BEARISH':change< -threshold?'BULLISH':'NEUTRAL'};
}
export function eventScenario(e:Event):Scenario|null{
 if(e.country!=='US'||e.currency!=='USD')return null;
 const inverse=['UNEMPLOYMENT','JOBLESS_CLAIMS'].includes(e.type);
 if(!inverse&&!['CPI','CORE_CPI','PPI','CORE_PPI','NFP','PCE','CORE_PCE','GDP','RETAIL_SALES','ISM','JOLTS','ADP','CONSUMER_SENTIMENT'].includes(e.type))return null;
 const stronger='May support USD/yields and pressure gold if markets reprice rates higher.';
 const weaker='May weaken USD/yields and support gold if markets reprice rates lower.';
 return inverse?{above:weaker,below:stronger}:{above:stronger,below:weaker};
}
export function eventContext(events:Event[],coverage:boolean,now:number){
 const today=etDate(now);
 const relevant=events.filter(e=>e.currency==='USD'&&e.affects.includes('GOLD')&&e.impact!=='LOW'&&e.status!=='cancelled'&&e.status!=='postponed'&&Number.isFinite(Date.parse(e.time)));
 const future=relevant.filter(e=>e.timePrecision==='date'?e.time.slice(0,10)>=today:Date.parse(e.time)>now).sort((a,b)=>a.time.localeCompare(b.time));
 const uncertain=relevant.some(e=>e.impact==='HIGH'&&e.timePrecision==='date'&&e.time.slice(0,10)===today);
 const near=relevant.find(e=>e.impact==='HIGH'&&e.timePrecision==='datetime'&&Date.parse(e.time)>=now-15*60_000&&Date.parse(e.time)<=now+30*60_000);
 const upcomingHigh=future.find(e=>e.impact==='HIGH');
 const incomplete=!coverage||relevant.some(e=>e.stale||e.verification==='unverified');
 const risk=near?'HIGH':uncertain||incomplete?'UNKNOWN':upcomingHigh&&Date.parse(upcomingHigh.time)<=now+4*3600_000?'ELEVATED':'LOW';
 return {risk,near:near??null,uncertain,incomplete,next:future.slice(0,8).map(e=>({...e,scenario:eventScenario(e)}))};
}
export function recentRange(bars:{timestamp:number;open:number;high:number;low:number;close:number;closed:boolean}[],source:string,now:number):Range|null{
 const closed=bars.filter(b=>b.closed&&b.timestamp+900_000<=now&&[b.timestamp,b.high,b.low,b.close].every(Number.isFinite)&&b.low>0&&b.high>=b.close&&b.close>=b.low).sort((a,b)=>a.timestamp-b.timestamp);
 const last=closed.at(-1),prior=closed.slice(-21,-1);
 if(!last||prior.length!==20||now-last.timestamp-900_000>2*900_000+120_000)return null;
 const sequence=[...prior,last];if(sequence.some((b,i)=>i>0&&b.timestamp-sequence[i-1].timestamp!==900_000))return null;
 return {high:Math.max(...prior.map(b=>b.high)),low:Math.min(...prior.map(b=>b.low)),lastClose:last.close,source,closedAt:last.timestamp+900_000};
}
export function outlook(o:{frames:Frame[];headline:Signal|null;macro:Macro[];news:ReturnType<typeof eventContext>;spotFresh:boolean;range:Range|null}){
 const usable=o.frames.filter(f=>!f.stale&&f.analysis&&f.analysis.regime!=='Insufficient data');
 const m=usable.find(f=>f.tf==='M15')?.analysis,h=usable.find(f=>f.tf==='H1')?.analysis,long=usable.find(f=>f.tf==='H4')?.analysis;
 const reasons:string[]=[];
 const direction:Direction|null=m&&h?(m.overall===h.overall?m.overall:'NEUTRAL'):null;
 const conflict=!!m&&!!h&&sign(m.overall)*sign(h.overall)<0||!!long&&!!direction&&sign(long.overall)*sign(direction)<0;
 const headline=o.headline&&o.headline.itemsUsed>=2?o.headline.direction:null;
 if(headline&&direction&&sign(headline)*sign(direction)<0)reasons.push('Recent headlines conflict with the technical bias.');
 const macroConflict=o.macro.some(x=>!x.stale&&direction&&sign(x.direction)*sign(direction)<0);
 if(macroConflict)reasons.push('Daily dollar/yield context conflicts with the intraday bias; daily data are not intraday signals.');
 if(conflict)reasons.push('Timeframes disagree.');
 const status=!o.spotFresh||direction===null?'INSUFFICIENT_DATA':o.news.risk==='HIGH'?'NEWS_WINDOW':o.news.risk==='UNKNOWN'?'NEWS_UNCERTAIN':conflict?'CONFLICTING':m?.volatility==='High'?'HIGH_VOLATILITY':direction==='NEUTRAL'?'MIXED_OR_RANGE':!o.range?'WAITING_CONFIRMATION':direction==='BULLISH'&&o.range.lastClose>o.range.high||direction==='BEARISH'&&o.range.lastClose<o.range.low?'BREAKOUT_OBSERVED':'WAITING_CONFIRMATION';
 if(!o.spotFresh)reasons.push('A fresh timestamped XAU/USD spot reference is unavailable.');
 if(direction===null)reasons.push('Fresh completed M15 and H1 data are required.');
 if(o.news.risk==='HIGH')reasons.push('High-impact USD release within 30 minutes before or 15 minutes after the scheduled time.');
 if(o.news.risk==='UNKNOWN')reasons.push('Calendar coverage or release timing is incomplete.');
 if(!o.range)reasons.push('A continuous completed M15 reference range is unavailable.');
 return {direction,status,reasons,headline,macroConflict,framesUsed:usable.length,horizon:'15–60 minutes (descriptive, unvalidated)'};
}
