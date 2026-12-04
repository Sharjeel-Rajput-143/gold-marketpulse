import {syncDue,invalidateSnapshot,reprocessNews,readHealth,log} from '../../../../lib/sync';
import {requireAdmin,jsonBody,fail,noStore,rateLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** Manual sync. {ids?:string[]} forces those sources now (disabled sources are still skipped); {reprocess:true} re-scores stored news. */
export async function POST(req:Request){
 const d=requireAdmin(req);if(d)return d;
 if(!rateLimit('manual-sync',20,60_000))return fail('Manual sync is limited to 20 per minute',429);
 try{
  const body=await jsonBody(req) as {ids?:unknown;reprocess?:boolean};
  let processed:number|undefined;
  if(body.reprocess)processed=await reprocessNews();
  else{
   const ids=Array.isArray(body.ids)?body.ids.filter((x):x is string=>typeof x==='string').slice(0,30):undefined;
   await syncDue({ids,force:true});await log('info','admin',`manual sync${ids?`: ${ids.join(',')}`:' (all due)'}`);
  }
  invalidateSnapshot();
  return Response.json({ok:true,processed,health:await readHealth()},{headers:noStore});
 }catch(e){return fail(e);}
}
