import {completed,freshness,getAll} from '../../../../../lib/strategies/data';
import {ALL_TF} from '../../../../../lib/strategies/types';
import {noStore,requireAdmin} from '../../../../../lib/security/guard';
export const runtime='nodejs';
/** Data availability per asset and timeframe: candle count, newest completed candle, source, freshness and any provider error. */
export async function GET(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const now=Date.now(),out=[];
 for(const asset of ['BTC','GOLD'] as const){
  const {sets,errors}=await getAll(asset);
  for(const tf of ALL_TF){
   const s=sets[tf],bars=s?completed(s.bars):[],f=s?freshness(s.bars,tf,now):null;
   out.push({asset,tf,candles:bars.length,newest:bars.length?bars[bars.length-1].timestamp:null,source:s?.source??null,volume:s?.volume??null,stale:f?.stale??true,status:f?.label??null,error:errors[tf]??null});
  }
 }
 return Response.json({at:new Date(now).toISOString(),rows:out},{headers:noStore});
}
