import type {Event} from './types';
export type FredId='DTWEXBGS'|'DFII10'|'DFEDTARL'|'DFEDTARU'|'CPIAUCSL'|'PPIFIS';
export type Observation={date:string;value:number};
export function parseFredCsv(body:string,id:FredId,now:number):Observation[]{
 const [header,...lines]=body.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(!['observation_date,'+id,'DATE,'+id].includes(header))throw Error('Unexpected FRED CSV header');
 const today=new Date(now).toISOString().slice(0,10),rows=new Map<string,number>();
 for(const l of lines){
  const m=l.match(/^(\d{4}-\d{2}-\d{2}),(-?\d+(?:\.\d+)?)$/);
  if(!m||m[1]>today||!Number.isFinite(Date.parse(m[1])))continue;
  const value=Number(m[2]);if(Number.isFinite(value))rows.set(m[1],value);
 }
 return [...rows].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,value])=>({date,value}));
}
const cached=new Map<FredId,{at:number;rows:Observation[]}>();
const pending=new Map<FredId,Promise<Observation[]>>();
export async function publicFred(id:FredId):Promise<Observation[]>{
 const hit=cached.get(id),now=Date.now();if(hit&&now-hit.at<30*60_000)return hit.rows;
 const active=pending.get(id);if(active)return active;
 const p=(async()=>{
  const url=new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');
  url.searchParams.set('id',id);url.searchParams.set('cosd',new Date(now-550*86400_000).toISOString().slice(0,10));
  try{
   const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
   if(!r.ok)throw Error('FRED download failed');
   const body=await r.text();if(body.length>200_000)throw Error('CSV too large');
   const rows=parseFredCsv(body,id,now);if(!rows.length)throw Error('No observations');
   cached.set(id,{at:now,rows});return rows;
  }catch{return [];}
 })().finally(()=>pending.delete(id));
 pending.set(id,p);return p;
}
export type PriorContext={label:string;value:string;date:string;url:string};
/** Context is explicitly separate from the calendar provider's previous/forecast/actual fields. */
export function priorContext(e:Event,series:Partial<Record<FredId,Observation[]>>,now:number):PriorContext|null{
 if(e.country!=='US'||e.currency!=='USD'||Date.parse(e.time)<=now)return null;
 if(/^FOMC Interest Rate Decision\b/i.test(e.title)){
  const low=series.DFEDTARL?.at(-1),high=series.DFEDTARU?.at(-1);
  if(!low||!high||low.date!==high.date||low.value>high.value||now-Date.parse(low.date)>7*86400_000)return null;
  return {label:'Current Fed target range',value:low.value.toFixed(2)+'–'+high.value.toFixed(2)+'%',date:low.date,url:'https://fred.stlouisfed.org/series/DFEDTARU'};
 }
 const kind=/^Consumer Price Index for /i.test(e.title)?'CPIAUCSL':/^Producer Price Index for /i.test(e.title)?'PPIFIS':null;
 if(!kind)return null;
 const m=e.title.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
 if(!m)return null;
 const month=['january','february','march','april','may','june','july','august','september','october','november','december'].indexOf(m[1].toLowerCase());
 const prev=new Date(Date.UTC(+m[2],month-1,1)).toISOString().slice(0,10),older=new Date(Date.UTC(+m[2],month-2,1)).toISOString().slice(0,10);
 const a=series[kind]?.find(r=>r.date===prev),b=series[kind]?.find(r=>r.date===older);
 if(!a||!b||a.value<=0||b.value<=0)return null;
 const change=(a.value/b.value-1)*100;
 return {label:'Prior month change (SA, calculated)',value:(change>0?'+':'')+change.toFixed(1)+'%',date:prev.slice(0,7),url:'https://fred.stlouisfed.org/series/'+kind};
}
