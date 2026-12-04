import {loadSources,saveSources,invalidateSnapshot,log,loadRules} from '../../../../lib/sync';
import {runProvider} from '../../../../lib/providers';
import {validateSource} from '../../../../lib/sources';
import {requireAdmin,jsonBody,fail,noStore} from '../../../../lib/security/guard';
export const runtime='nodejs';

export async function GET(req:Request){const d=requireAdmin(req);if(d)return d;return Response.json(await loadSources(),{headers:noStore});}

/** Upsert: creates a new news source or edits enabled / interval / priority (and url, name, asset for non-built-in sources). */
export async function PUT(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const body=await jsonBody(req) as {id?:string};
  const list=await loadSources();
  const existing=list.find(s=>s.id===body?.id);
  const next=await validateSource(body,existing);
  await saveSources(existing?list.map(s=>s.id===next.id?next:s):[...list,next]);
  invalidateSnapshot();await log('info','admin',`source ${existing?'updated':'added'}: ${next.id}`);
  return Response.json(next,{headers:noStore});
 }catch(e){return fail(e);}
}
export async function DELETE(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const id=new URL(req.url).searchParams.get('id');
 const list=await loadSources(),s=list.find(x=>x.id===id);
 if(!s)return fail('Unknown source',404);
 if(s.builtin)return fail('Built-in sources cannot be deleted; disable them instead');
 await saveSources(list.filter(x=>x.id!==id));invalidateSnapshot();await log('info','admin',`source deleted: ${id}`);
 return Response.json({ok:true},{headers:noStore});
}
/** POST {id} tests a saved source; POST {source:{...}} tests an unsaved one. Nothing is stored. */
export async function POST(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const body=await jsonBody(req) as {id?:string;source?:unknown};
  const list=await loadSources();
  const src=body.id?list.find(s=>s.id===body.id):await validateSource({...(body.source as object),id:(body.source as {id?:string})?.id??'test-source',intervalSec:(body.source as {intervalSec?:number})?.intervalSec??300});
  if(!src)return fail('Unknown source',404);
  const t=Date.now();
  try{
   const r=await runProvider(src,await loadRules());
   return Response.json({ok:true,ms:Date.now()-t,count:r.count,rateLimit:r.rateLimit??null,sample:(r.news??[]).slice(0,3).map(n=>n.title).concat((r.events??[]).slice(0,3).map(e=>`${e.time} ${e.title}`))},{headers:noStore});
  }catch(e){return Response.json({ok:false,ms:Date.now()-t,error:e instanceof Error?e.message:String(e)},{headers:noStore});}
 }catch(e){return fail(e);}
}
