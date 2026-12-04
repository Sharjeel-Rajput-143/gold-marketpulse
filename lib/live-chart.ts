import type {Asset} from './types';
export const CHART_INTERVALS=['1m','2m','3m','5m','15m','30m','1h','4h','1d','1w'] as const;
export type ChartInterval=typeof CHART_INTERVALS[number];
export const CHART_SYMBOL:Record<Asset,string>={GOLD:'PAXGUSDT',BTC:'BTCUSDT'};
export const STRATEGY_INTERVAL={M1:'1m',M2:'2m',M3:'3m',M5:'5m',M15:'15m',M30:'30m',H1:'1h',H4:'4h',D1:'1d',W1:'1w'} as const;
export const nativeInterval=(tf:ChartInterval)=>tf==='2m'?'1m':tf;
export type LiveBar={t:number;o:number;h:number;l:number;c:number;closed:boolean};
export function validBar(b:LiveBar){
 return Number.isSafeInteger(b.t)&&b.t>0&&[b.o,b.h,b.l,b.c].every(v=>Number.isFinite(v)&&v>0)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&b.h>=b.l;
}
export function historyBars(raw:unknown,now:number):LiveBar[]{
 if(!Array.isArray(raw))throw Error('Invalid chart history');
 return raw.filter(Array.isArray).map(r=>({t:Number(r[0]),o:Number(r[1]),h:Number(r[2]),l:Number(r[3]),c:Number(r[4]),closed:Number(r[6])<now})).filter(b=>validBar(b)&&b.t<=now);
}
export function streamBar(raw:unknown,symbol:string,interval:string,now:number):{bar:LiveBar;at:number}|null{
 if(!raw||typeof raw!=='object')return null;
 const d=raw as {e?:string;E?:number;s?:string;k?:{t?:number;o?:string;h?:string;l?:string;c?:string;x?:boolean;i?:string;s?:string}};
 const k=d.k,at=Number(d.E);
 if(d.e!=='kline'||d.s!==symbol||!k||k.s!==symbol||k.i!==interval||typeof k.x!=='boolean'||!Number.isFinite(at)||at>now+5000||now-at>30_000)return null;
 const bar={t:Number(k.t),o:Number(k.o),h:Number(k.h),l:Number(k.l),c:Number(k.c),closed:k.x};
 return validBar(bar)&&bar.t<=at?{bar,at}:null;
}
/** For M2, the first minute must exist. Only the current incomplete bucket may be shown. */
export function chartBars(input:LiveBar[],tf:ChartInterval,now:number,max=250):LiveBar[]{
 const rows=[...new Map(input.filter(validBar).map(b=>[b.t,b])).values()].sort((a,b)=>a.t-b.t);
 if(tf!=='2m')return rows.slice(-max);
 const groups=new Map<number,LiveBar[]>();
 for(const b of rows){const t=Math.floor(b.t/120000)*120000;const g=groups.get(t)??[];g.push(b);groups.set(t,g);}
 const out:LiveBar[]=[];
 for(const [t,g] of groups){
  if(g[0].t!==t||g.length>2||g.length===2&&g[1].t!==t+60000)continue;
  const complete=g.length===2&&g.every(b=>b.closed);
  if(!complete&&(now>=t+120000||g.length===2&&!g[0].closed))continue;
  out.push({t,o:g[0].o,h:Math.max(...g.map(b=>b.h)),l:Math.min(...g.map(b=>b.l)),c:g.at(-1)!.c,closed:complete});
 }
 return out.slice(-max);
}
