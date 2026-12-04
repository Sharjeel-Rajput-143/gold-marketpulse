import {effective,loadConfig,loadPaper,loadWeights,validateParams,type ConfigEntry} from '../../../../lib/strategies/orchestrator';
import {isRunnable,STRATEGIES} from '../../../../lib/strategies/registry';
import {stats} from '../../../../lib/strategies/forwardtest';
import {DEFAULT_WEIGHTS} from '../../../../lib/strategies/consensus';
import {store,capped} from '../../../../lib/storage';
import {fail,jsonBody,noStore,requireAdmin} from '../../../../lib/security/guard';
import {invalidateSnapshot,log} from '../../../../lib/sync';
export const runtime='nodejs';
type Version={strategyId:string;revision:number;at:string;enabled:boolean;params:Record<string,unknown>;change:string};

export async function GET(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const [cfg,paper,weights,versions]=await Promise.all([loadConfig(),loadPaper(),loadWeights(),store().read<Version[]>('strategies-versions',[])]);
 return Response.json({storage:{mode:store().mode,note:store().mode==='memory'?'In-memory only: configuration and paper-trading history are lost on restart and are not shared between instances.':'Local JSON (persistent on this machine).'},
  weights,defaultWeights:DEFAULT_WEIGHTS,versions:versions.slice(0,50),
  strategies:STRATEGIES.map(s=>({id:s.id,name:s.name,platform:s.platform,family:s.family,verification:s.verification,runnable:isRunnable(s),timeframes:s.timeframes,assets:s.assets,sourceNote:s.sourceNote,...effective(s,cfg),defaults:s.defaults,bounds:s.bounds,consensus:s.consensus,stats:stats(paper.filter(p=>p.strategyId===s.id))}))},{headers:noStore});
}
/** PUT {id, enabled?, params?} or {weights:{…}}. Every change creates a version-history entry. */
export async function PUT(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const body=await jsonBody(req) as {id?:string;enabled?:unknown;params?:unknown;weights?:Record<string,unknown>};
  if(body.weights){
   const w={...DEFAULT_WEIGHTS} as Record<string,number>;
   for(const [k,v] of Object.entries(body.weights)){if(!(k in w))throw Error(`Unknown weight "${k}"`);if(typeof v!=='number'||v<0||v>1)throw Error(`${k} must be between 0 and 1`);w[k]=v;}
   const sum=Object.values(w).reduce((a,b)=>a+b,0);if(Math.abs(sum-1)>0.001)throw Error(`Weights must add up to 1 (currently ${sum.toFixed(2)})`);
   await store().write('strategies-weights',w);await log('info','admin','consensus weights updated');invalidateSnapshot();return Response.json({ok:true,weights:w},{headers:noStore});
  }
  const def=STRATEGIES.find(s=>s.id===body.id);if(!def)throw Error('Unknown strategy');
  const cfg=await loadConfig(),cur=cfg[def.id];
  const enabled=body.enabled===undefined?(cur?.enabled??def.enabledByDefault):body.enabled===true;
  if(body.enabled!==undefined&&typeof body.enabled!=='boolean')throw Error('enabled must be true or false');
  if(enabled&&!isRunnable(def))throw Error(`This strategy cannot be enabled: ${def.verification==='needs-source'?'the original source script is required first':def.verification==='archived'?'it is archived':'it is not implemented yet'}.`);
  const params=body.params===undefined?(cur?.params??{}):validateParams(def,body.params);
  const next:ConfigEntry={enabled,params:params as ConfigEntry['params'],revision:(cur?.revision??0)+1,updatedAt:new Date().toISOString()};
  await store().write('strategies-config',{...cfg,[def.id]:next});
  await store().update<Version[]>('strategies-versions',[],v=>capped([{strategyId:def.id,revision:next.revision,at:next.updatedAt,enabled,params:params as Record<string,unknown>,change:body.params!==undefined?'parameters':'enabled'},...v],500));
  await log('info','admin',`strategy ${def.id} updated (rev ${next.revision})`);
  return Response.json({ok:true,config:next},{headers:noStore});
 }catch(e){return fail(e);}
}
