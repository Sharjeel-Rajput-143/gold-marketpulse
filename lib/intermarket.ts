export type Daily={date:string;close:number};
export const SYMBOLS=['SPY','GLD','SLV'] as const;
export type SymbolId=typeof SYMBOLS[number];
export const nyDate=(now:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export function parseDaily(raw:unknown,symbol:SymbolId,now:number):Daily[]{
 if(!raw||typeof raw!=='object')return [];
 const j=raw as {meta?:{symbol?:string;interval?:string;currency?:string};values?:{datetime?:string;close?:string}[]};
 if(j.meta?.symbol!==symbol||j.meta.interval!=='1day'||j.meta.currency!=='USD'||!Array.isArray(j.values))return [];
 const dates=new Map<string,number>(),today=nyDate(now);
 for(const v of j.values){
  const date=v.datetime??'',price=Number(v.close);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>=today||!Number.isFinite(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||!Number.isFinite(price)||price<=0)continue;
  dates.set(date,price);
 }
 return [...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,close])=>({date,close}));
}
export type ReturnPair={date:string;equity:number;metal:number};
export function alignedReturns(eq:Daily[],metal:Daily[]):ReturnPair[]{
 const a=new Map(eq.map(r=>[r.date,r.close])),b=new Map(metal.map(r=>[r.date,r.close])),days=[...new Set([...a.keys(),...b.keys()])].sort(),out:ReturnPair[]=[];
 for(let i=1;i<days.length;i++){
  const d=days[i],p=days[i-1],x=a.get(d),xp=a.get(p),y=b.get(d),yp=b.get(p);
  if([x,xp,y,yp].some(v=>typeof v!=='number'||!Number.isFinite(v)||v<=0)||Date.parse(d)-Date.parse(p)>4*86400000)continue;
  out.push({date:d,equity:100*(x!/xp!-1),metal:100*(y!/yp!-1)});
 }
 return out;
}
export function correlation(rows:ReturnPair[]):number|null{
 if(rows.length<20)return null;
 const mx=rows.reduce((s,r)=>s+r.equity,0)/rows.length,my=rows.reduce((s,r)=>s+r.metal,0)/rows.length;
 let a=0,b=0,c=0;for(const r of rows){const x=r.equity-mx,y=r.metal-my;a+=x*y;b+=x*x;c+=y*y;}
 return b>0&&c>0?Math.max(-1,Math.min(1,a/Math.sqrt(b*c))):null;
}
export function pairContext(eq:Daily[],metal:Daily[],now:number){
 const rows=alignedReturns(eq,metal),sample=rows.slice(-30),r=correlation(sample),last=sample.at(-1)??null,latest=eq.at(-1)?.date;
 const stale=!last||last.date!==latest||last.date!==metal.at(-1)?.date||Date.parse(nyDate(now))-Date.parse(last.date)>4*86400000;
 const down=sample.filter(x=>x.equity<0),up=sample.filter(x=>x.equity>0);
 const percent=(n:number,total:number)=>total?Math.round(100*n/total):null;
 // Walk-forward check: prior 30 returns only, predict next observed session direction, never same-session outcomes.
 // No tuning on the held-out next result, and no bridging a missing session in the observed union.
 const dates=[...new Set([...eq.map(x=>x.date),...metal.map(x=>x.date)])].sort(),prevByDate=new Map(dates.slice(1).map((d,i)=>[d,dates[i]]));
 let calls=0,correct=0,baselineUp=0,baselineDown=0;
 for(let i=29;i<rows.length-1;i++){
  const context=rows.slice(i-29,i+1),prior=rows[i],next=rows[i+1],rho=correlation(context);
  if(prevByDate.get(next.date)!==prior.date||rho===null||rho>-.25||prior.equity===0)continue;
  calls++;if(next.metal>0)baselineUp++;if(next.metal<0)baselineDown++;
  if(prior.equity<0&&next.metal>0||prior.equity>0&&next.metal<0)correct++;
 }
 const mode=stale||r===null?'UNAVAILABLE':r<=-.25?'INVERSE':r>=.25?'POSITIVE':'WEAK';
 const context=mode==='INVERSE'&&last&&last.equity<0&&last.metal>0?'Observed risk-off alignment':mode==='INVERSE'&&last&&last.equity>0&&last.metal<0?'Observed risk-on alignment':mode==='UNAVAILABLE'?'Insufficient or stale observations':'No inverse confirmation';
 return {last,stale,mode,context,correlation:r,sample:sample.length,down:{n:down.length,metalUp:percent(down.filter(x=>x.metal>0).length,down.length)},up:{n:up.length,metalDown:percent(up.filter(x=>x.metal<0).length,up.length)},walkForward:{calls,correct,accuracy:calls>=30?percent(correct,calls):null,alwaysUp:calls>=30?percent(baselineUp,calls):null,alwaysDown:calls>=30?percent(baselineDown,calls):null},returns:sample};
}
