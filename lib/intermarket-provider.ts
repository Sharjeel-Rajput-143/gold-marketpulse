import {parseDaily,SYMBOLS,pairContext,type Daily,type SymbolId} from './intermarket';
import {getCandles} from './strategies/data';
import {replayBreakouts} from './setup-replay';
import {publicFred} from './fred-public';
const enabled=()=>process.env.INTERMARKET_LICENSE_CONFIRMED==='true'&&!!process.env.TWELVE_DATA_API_KEY;
let cache:{at:number;rows:Partial<Record<SymbolId,Daily[]>>}|undefined,pending:Promise<Partial<Record<SymbolId,Daily[]>>>|undefined;
async function etfs(){
 if(!enabled())return {};
 if(cache&&Date.now()-cache.at<30*60000)return cache.rows;
 if(pending)return pending;
 pending=(async()=>{
  const results=await Promise.all(SYMBOLS.map(async symbol=>{
   try{
    const url=new URL('https://api.twelvedata.com/time_series');url.search=new URLSearchParams({symbol,interval:'1day',outputsize:'160',adjust:'splits',apikey:process.env.TWELVE_DATA_API_KEY!}).toString();
    const response=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('ETF data unavailable');
    const rows=parseDaily(await response.json(),symbol,Date.now());
    return [symbol,rows] as const;
   }catch{return [symbol,[]] as const;}
  }));
  const rows:Partial<Record<SymbolId,Daily[]>>=Object.fromEntries(results);
  cache={at:Date.now(),rows};return rows;
 })().finally(()=>{pending=undefined;});
 return pending;
}
export async function researchContext(){
 const [rows,set,dollar,yields]=await Promise.all([etfs(),getCandles('GOLD','M15').catch(()=>null),publicFred('DTWEXBGS'),publicFred('DFII10')]);
 const now=Date.now();
 const recent=(r:Daily[])=>r.length>=2?{date:r.at(-1)!.date,change:(r.at(-1)!.close/r.at(-2)!.close-1)*100}:null;
 const macro=(r:{date:string;value:number}[])=>r.length>=2?{date:r.at(-1)!.date,change:r.at(-1)!.value-r.at(-2)!.value}:null;
 return {at:new Date(now).toISOString(),configured:enabled(),source:'Twelve Data · SPY / GLD / SLV · prior completed US trading days',equity:recent(rows.SPY??[]),gold:pairContext(rows.SPY??[],rows.GLD??[],now),silver:pairContext(rows.SPY??[],rows.SLV??[],now),goldMove:recent(rows.GLD??[]),silverMove:recent(rows.SLV??[]),dollar:macro(dollar),yield:macro(yields),replay:set?{...replayBreakouts(set.bars,now),source:set.source}:null};
}
