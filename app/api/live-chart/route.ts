import {requireMember} from '../../../lib/membership';
import {CHART_INTERVALS,CHART_SYMBOL,nativeInterval,historyBars,type ChartInterval} from '../../../lib/live-chart';
import {publicLimit} from '../../../lib/security/guard';
import type {Asset} from '../../../lib/types';
export const runtime='nodejs';
type Data={symbol:string;interval:string;at:number;bars:ReturnType<typeof historyBars>};
const cache=new Map<string,Data>(),pending=new Map<string,Promise<Data>>();
async function load(asset:Asset,tf:ChartInterval){
 const symbol=CHART_SYMBOL[asset],interval=nativeInterval(tf),key=symbol+':'+interval;
 const hit=cache.get(key);if(hit&&Date.now()-hit.at<3500)return hit;
 const existing=pending.get(key);if(existing)return existing;
 const p=(async()=>{
  const url=new URL('https://data-api.binance.vision/api/v3/klines');
  url.search=new URLSearchParams({symbol,interval,limit:'1000'}).toString();
  const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('Chart provider unavailable');
  const at=Date.now(),bars=historyBars(await r.json(),at);
  if(!bars.length)throw Error('No chart data');
  const data={symbol,interval,at,bars};cache.set(key,data);return data;
 })().finally(()=>pending.delete(key));
 pending.set(key,p);return p;
}
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 const q=new URL(req.url).searchParams,asset=q.get('asset'),tf=q.get('tf') as ChartInterval;
 if((asset!=='GOLD'&&asset!=='BTC')||!CHART_INTERVALS.includes(tf))return Response.json({error:'Invalid market or timeframe'},{status:400});
 try{return Response.json(await load(asset,tf),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Live chart unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
