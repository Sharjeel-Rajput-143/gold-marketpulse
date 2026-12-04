import type {Frame,Macro,Range} from './gold-outlook';
import type {Signal} from './types';
import type {LivePrice} from './prices';
export const VERSION='gold-direction-v2';
export const HORIZON=30*60_000, TOLERANCE=120_000, MIN_SAMPLE=100;
export type Side='BULLISH'|'BEARISH';
export type Decision={direction:Side|null;reason:string};
export type Observation={price:number;at:number};
export type RecordRow={version:string;slot:number;issuedAt:number;dueAt:number;direction:Side|null;reason:string;baseline:Observation|null;end:Observation|null;result:'WAIT'|'PENDING'|'CORRECT'|'WRONG'|'FLAT'|'MISSED'};
/** Conservative rule, not a calibrated probability. The same rule applies on every refresh. */
export function selectiveDirection(o:{frames:Frame[];range:Range|null;macro:Macro[];headline:Signal|null;newsRisk:string;spot:Observation|null;now:number}):Decision{
 const wait=(reason:string):Decision=>({direction:null,reason});
 if(!o.spot||!Number.isFinite(o.now)||!Number.isFinite(o.spot.at)||!Number.isFinite(o.spot.price)||o.spot.price<=0||o.spot.at>o.now||o.now-o.spot.at>90_000)return wait('Fresh XAU/USD required');
 if(o.newsRisk!=='LOW')return wait('News risk or incomplete calendar');
 const rows=(['M15','H1','H4'] as const).map(tf=>o.frames.find(f=>f.tf===tf));
 const periods=[900_000,3600_000,14400_000];
 if(rows.some((f,i)=>!f||f.stale||!f.analysis||f.analysis.regime==='Insufficient data'||f.closedAt===null||!Number.isFinite(f.closedAt)||f.closedAt>o.now||o.now-f.closedAt>2*periods[i]+120_000))return wait('Three fresh timeframes required');
 if(rows.some(f=>!f?.source||!f.analysis||!['BULLISH','BEARISH','NEUTRAL'].includes(f.analysis.overall)||!['BULLISH','BEARISH','NEUTRAL'].includes(f.analysis.trend)||!['BULLISH','BEARISH','NEUTRAL'].includes(f.analysis.momentum)||!['Low','Normal','High'].includes(f.analysis.volatility)))return wait('Technical evidence unavailable');
 const [m,h,l]=rows.map(f=>f!.analysis!);
 const direction=m.overall;
 if(direction==='NEUTRAL'||h.overall!==direction||l.overall!==direction)return wait('Timeframes not aligned');
 if(m.trend!==direction||m.momentum!==direction||h.trend!==direction||m.volatility==='High'||m.regime==='Sideways'||m.regime==='High volatility')return wait('Trend or momentum not confirmed');
 if(o.macro.some(x=>!x.stale&&x.direction!=='NEUTRAL'&&x.direction!==direction))return wait('Dollar or yield conflict');
 const head=o.headline;
 if(head&&head.itemsUsed>=2&&head.direction!=='NEUTRAL'&&head.direction!==direction&&Math.abs(o.now-Date.parse(head.at))<=15*60_000)return wait('Headline conflict');
 const r=o.range;
 if(!r||![r.closedAt,r.high,r.low,r.lastClose].every(Number.isFinite)||r.low<=0||r.lastClose<=0||r.high<r.low||o.now-r.closedAt>20*60_000||r.closedAt>o.now||r.closedAt!==rows[0]?.closedAt||r.source!==rows[0]?.source)return wait('Fresh M15 breakout required');
 if(direction==='BULLISH'?r.lastClose<=r.high:r.lastClose>=r.low)return wait('Await completed breakout');
 return {direction,reason:'M15/H1/H4 aligned · Breakout confirmed'};
}
export function spotObservation(p:LivePrice|null|undefined,now:number):Observation|null{
 if(!p||p.source!=='Gold API XAU/USD spot'||!p.providerAt||!Number.isFinite(p.price)||p.price<=0)return null;
 const at=Date.parse(p.providerAt),age=now-at;
 return Number.isFinite(at)&&age>=0&&age<=90_000?{at,price:p.price}:null;
}
/** One prospectively recorded decision per UTC 30-minute slot, only near its start.
 * No retroactive entries. A stale/missed outcome never becomes a win. */
export function advance(rows:RecordRow[],decision:Decision,spot:Observation|null,now:number):RecordRow[]{
 const current=rows.filter(r=>r.version===VERSION),previous=rows.filter(r=>r.version!==VERSION);
 const updated=current.map(r=>{
  if(r.result!=='PENDING'||!r.baseline)return r;
  if(spot&&spot.at>=r.dueAt&&spot.at<=r.dueAt+TOLERANCE){
   const actual=spot.price-r.baseline.price;
   const result=actual===0?'FLAT':(r.direction==='BULLISH'?actual>0:actual<0)?'CORRECT':'WRONG';
   return {...r,end:spot,result} as RecordRow;
  }
  return now>r.dueAt+TOLERANCE+90_000?{...r,result:'MISSED' as const}:r;
 });
 const slot=Math.floor(now/HORIZON)*HORIZON;
 // Every observed slot, including abstentions, contributes to coverage. Unobserved slots are not invented.
 if(now-slot<=TOLERANCE&&!updated.some(r=>r.slot===slot)){
  const direction=spot?decision.direction:null;
  updated.push({version:VERSION,slot,issuedAt:now,dueAt:now+HORIZON,direction,reason:direction?decision.reason:spot?decision.reason:'Fresh XAU/USD required',baseline:direction?spot:null,end:null,result:direction?'PENDING':'WAIT'});
 }
 return [...updated,...previous].sort((a,b)=>b.slot-a.slot).slice(0,5000);
}
export function accuracy(rows:RecordRow[]){
 const r=rows.filter(x=>x.version===VERSION),calls=r.filter(x=>x.direction!==null);
 const correct=calls.filter(x=>x.result==='CORRECT').length,wrong=calls.filter(x=>x.result==='WRONG').length,flat=calls.filter(x=>x.result==='FLAT').length,missed=calls.filter(x=>x.result==='MISSED').length,pending=calls.filter(x=>x.result==='PENDING').length;
 const resolved=correct+wrong+flat,settled=resolved+missed;
 // Compare on exactly the same observed directional calls; not an independent holdout.
 const observed=calls.filter(x=>['CORRECT','WRONG','FLAT'].includes(x.result)&&x.baseline&&x.end);
 const up=observed.filter(x=>x.end!.price>x.baseline!.price).length,down=observed.filter(x=>x.end!.price<x.baseline!.price).length;
 const pct=(n:number,d:number)=>d?Math.round(n/d*1000)/10:null;
 const sides=(['BULLISH','BEARISH'] as const).map(direction=>{
  const a=calls.filter(x=>x.direction===direction&&['CORRECT','WRONG','FLAT'].includes(x.result));
  return {direction,count:a.length,accuracy:a.length>=30?pct(a.filter(x=>x.result==='CORRECT').length,a.length):null};
 });
 return {version:VERSION,observedSlots:r.length,calls:calls.length,wait:r.length-calls.length,correct,wrong,flat,missed,pending,resolved,coverage:pct(calls.length,r.length),outcomeCoverage:pct(resolved,settled),accuracy:resolved>=MIN_SAMPLE?pct(correct,resolved):null,conservativeAccuracy:settled>=MIN_SAMPLE?pct(correct,settled):null,sides,baselineSample:observed.length,alwaysUp:observed.length>=MIN_SAMPLE?pct(up,observed.length):null,alwaysDown:observed.length>=MIN_SAMPLE?pct(down,observed.length):null,minSample:MIN_SAMPLE,from:r.at(-1)?.issuedAt??null,to:r[0]?.issuedAt??null};
}
