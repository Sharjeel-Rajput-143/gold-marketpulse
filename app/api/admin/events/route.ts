import {readManualEvents,invalidateSnapshot,log} from '../../../../lib/sync';
import {validateManualEvent} from '../../../../lib/calendar';
import {store} from '../../../../lib/storage';
import {requireAdmin,jsonBody,fail,noStore} from '../../../../lib/security/guard';
import type {Event} from '../../../../lib/types';
export const runtime='nodejs';
const save=(list:Event[])=>store().write('economic-events',list.sort((a,b)=>a.time.localeCompare(b.time)).slice(0,500));

export async function GET(req:Request){const d=requireAdmin(req);if(d)return d;return Response.json(await readManualEvents(),{headers:noStore});}
export async function PUT(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const e=validateManualEvent(await jsonBody(req));
  const list=await readManualEvents();
  await save([...list.filter(x=>x.id!==e.id),e]);invalidateSnapshot();await log('info','admin',`event saved: ${e.title}`);
  return Response.json(e,{headers:noStore});
 }catch(e){return fail(e);}
}
export async function DELETE(req:Request){
 const d=requireAdmin(req);if(d)return d;
 const id=new URL(req.url).searchParams.get('id');
 const list=await readManualEvents();
 if(!list.some(x=>x.id===id))return fail('Unknown event',404);
 await save(list.filter(x=>x.id!==id));invalidateSnapshot();return Response.json({ok:true},{headers:noStore});
}
/** POST {events:[...]} imports a JSON array (all-or-nothing: one invalid record rejects the import). */
export async function POST(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const body=await jsonBody(req) as {events?:unknown[];replace?:boolean};
  if(!Array.isArray(body.events)||body.events.length>500)throw Error('events must be an array of at most 500 records');
  const incoming=body.events.map((x,i)=>{try{return validateManualEvent(x);}catch(e){throw Error(`events[${i}]: ${(e as Error).message}`);}});
  const base=body.replace?[]:await readManualEvents();
  const map=new Map(base.map(e=>[e.id,e]));for(const e of incoming)map.set(e.id,e);
  await save([...map.values()]);invalidateSnapshot();await log('info','admin',`events imported: ${incoming.length}`);
  return Response.json({ok:true,imported:incoming.length},{headers:noStore});
 }catch(e){return fail(e);}
}
