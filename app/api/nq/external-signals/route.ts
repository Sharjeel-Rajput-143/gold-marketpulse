import {buildConsensus,parseWeights} from '../../../../lib/nq/consensus';
import {cached} from '../../../../lib/nq/cache';
import {entriesFrom,readHistory,recordHistory} from '../../../../lib/nq/history';
import {exnessProvider} from '../../../../lib/nq/providers/exness';
import {INVESTING_REASON,investingAccess,investingProvider} from '../../../../lib/nq/providers/investing';
import {liveIndexAccess,liveIndexProvider} from '../../../../lib/nq/providers/live-index';
import {tdConfig,twelveDataAccess,twelveDataProvider} from '../../../../lib/nq/providers/twelve-data';
import {unavailableResult,type Provider,type ProviderAccess,type ProviderResult} from '../../../../lib/nq/providers/types';
import {exnessQuote} from '../../../../lib/exness/quotes';
import {reasonOf} from '../../../../lib/exness/market';
import {liveSignal} from '../../../../lib/nq-live';
import {noStore,requireAdmin} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/**
 * ADMIN ONLY (the Twelve Data personal licence forbids showing its data to the public). INFORMATIONAL ONLY: nothing here reaches the
 * execution engine. Returns the multi-timeframe signal matrix from every provider, the per-timeframe external consensus, the Exness CFD
 * reference rating and the provider-access report. One failing provider never disables the others (Promise.allSettled).
 * ?quote=1 returns just the Exness USTEC bid/ask (cached 3 s). ?history=N returns the last N stored signal records.
 */
const PROVIDERS:Provider[]=[liveIndexProvider,investingProvider,twelveDataProvider,exnessProvider];
const ACCESS:ProviderAccess[]=[liveIndexAccess,investingAccess,twelveDataAccess,
 {provider:'tradingview-methodology',url:'https://www.tradingview.com/support/solutions/43000614331-technical-ratings/',status:'methodology-only',summary:'Methodology implemented independently in lib/nq/technical-rating.ts and applied to authorised candles; TradingView itself is never called.'}];

async function quote(){
 const r=await cached('nq-ext-quote',3000,async()=>{const q=await exnessQuote('USTEC');return {bid:q.bid,ask:q.ask,spread:q.spread,via:q.via,stale:q.stale,at:q.at};}).catch(()=>null);
 return r?{...r.value,source:'Exness USTEC CFD (broker price, not NQ futures)',fetchedAt:r.at}:null;
}
async function build(){
 const now=Date.now();
 const settled=await Promise.allSettled(PROVIDERS.map(p=>p.fetch(now)));
 const results:ProviderResult[]=settled.map((s,i)=>s.status==='fulfilled'?s.value:unavailableResult({id:PROVIDERS[i].id,label:PROVIDERS[i].label,external:PROVIDERS[i].external,market:'unknown'},'Provider failed unexpectedly',null,now));
 const consensus=buildConsensus(results,{weights:parseWeights(process.env.NQ_PROVIDER_WEIGHTS),minSources:2});
 let exnessEma:{direction:string;reason:string;at:number|null}|null=null;
 try{const g=Number(process.env.NQ_MIN_EMA_GAP),s=await liveSignal(Number.isFinite(g)&&g>0?g:null);exnessEma={direction:s.direction,reason:s.reason,at:s.at};}catch{/* informational */}
 const stored=await recordHistory(entriesFrom(results,consensus,exnessEma?.direction??null,now)).catch(()=>0);
 const td=tdConfig();
 return {
  generatedAt:now,informationalOnly:true,
  notice:'Informational only. These signals do not trigger, block or reverse any order. Agreement % is how much the providers agree, not a probability of trade success.',
  providers:results,consensus,exnessEma,access:ACCESS,
  config:{minSources:2,weights:parseWeights(process.env.NQ_PROVIDER_WEIGHTS),twelveData:td?{symbol:td.symbol,timeframes:td.timeframes}:null,investingReason:INVESTING_REASON},
  historyRecorded:stored,
 };
}
export async function GET(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 const u=new URL(req.url);
 if(u.searchParams.get('quote')==='1')return Response.json({quote:await quote()},{headers:noStore});
 const h=u.searchParams.get('history');
 if(h!==null)return Response.json({history:await readHistory(Number(h)||100)},{headers:noStore});
 try{
  const r=await cached('nq-ext-payload',30_000,build);
  return Response.json({...r.value,quote:await quote(),cachedAt:r.at},{headers:noStore});
 }catch(e){return Response.json({error:'External signals unavailable',reason:reasonOf(e)},{status:503,headers:noStore});}
}
