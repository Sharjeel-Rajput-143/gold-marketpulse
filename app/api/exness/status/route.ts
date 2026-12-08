import {ExnessError,exnessConfig,exnessGet,missingConfig} from '../../../../lib/exness/client';
import {EXNESS_BASES,exnessHealth,instrumentNames,reasonOf,resolveInstrument} from '../../../../lib/exness/market';
import {exnessQuote} from '../../../../lib/exness/quotes';
import {feedStatus} from '../../../../lib/exness/ticks';
import {noStore,requireAdmin} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

/**
 * ADMIN ONLY (same bearer token as the other admin routes). A read-only Exness diagnostic: connection, limits, instrument availability, a
 * market-data probe and the live-stream state. It never returns the account id, API key, secret or the account's access-point address,
 * and it cannot place or change any trade (the Exness client only allows read-only GET paths).
 */
let cached:{at:number;result:Record<string,unknown>}|undefined,pending:Promise<Record<string,unknown>>|undefined;

async function check():Promise<Record<string,unknown>>{
 const checkedAt=new Date().toISOString(),cfg=exnessConfig();
 if(!cfg)return {ok:false,stage:'configuration',reason:'Missing server configuration',missing:missingConfig(),checkedAt};
 const out:Record<string,unknown>={ok:false,checkedAt};
 try{
  await exnessGet(cfg,`/v1/configuration/accounts/${cfg.accountId}/account`,'account-read');
  out.connection={ok:true,stage:'account-read'};
 }catch(e){return {...out,stage:e instanceof ExnessError?e.stage:'connection',reason:reasonOf(e),connection:{ok:false}};}
 try{
  const lim=await exnessGet(cfg,`/v1/configuration/accounts/${cfg.accountId}/limits`,'limits') as {limits?:{rest?:{methods?:{api_operation_id?:string;rate_limit?:{limit?:number;window_seconds?:number};limits?:{max_candles_per_request?:number}}[]};websocket?:{global_account_limits?:{max_active_connections?:number}}}};
  const c=lim.limits?.rest?.methods?.find(m=>m.api_operation_id==='getCandleHistory');
  out.limits={candlesPerRequest:c?.limits?.max_candles_per_request??null,candleRequests:c?.rate_limit?`${c.rate_limit.limit}/${c.rate_limit.window_seconds}s`:null,websocketConnections:lim.limits?.websocket?.global_account_limits?.max_active_connections??null};
 }catch(e){out.limits={error:reasonOf(e)};}
 const market:Record<string,unknown>={};
 let names:string[]=[];
 try{names=await instrumentNames(cfg);out.instruments={count:names.length};}catch(e){out.instruments={error:reasonOf(e)};}
 for(const base of EXNESS_BASES){
  const symbol=resolveInstrument(base,names,process.env['EXNESS_SYMBOL_'+base]);
  if(!symbol){market[base]={available:false};continue;}
  try{const q=await exnessQuote(base);market[base]={available:true,symbol,bid:q.bid,ask:q.ask,spread:q.spread,via:q.via,ageSeconds:Math.round(q.ageMs/1000),stale:q.stale};}
  catch(e){market[base]={available:true,symbol,error:reasonOf(e)};}
 }
 out.marketData=market;
 out.stream=feedStatus();
 out.health=exnessHealth();
 out.ok=Object.values(market).some(m=>(m as {bid?:number}).bid!==undefined);
 out.readOnly=true;
 return out;
}
export async function GET(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 if(!cached||Date.now()-cached.at>30_000){
  pending??=check().then(result=>{cached={at:Date.now(),result};return result;}).finally(()=>{pending=undefined;});
  await pending;
 }
 return Response.json(cached!.result,{headers:noStore});
}
