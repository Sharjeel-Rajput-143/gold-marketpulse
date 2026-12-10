import {authorized,sameOriginJson} from '../../../../../lib/gold/auth';
import {discard,pause,scalperStore,snapshot,start} from '../../../../../lib/gold/store';
import {workerState} from '../../../../../lib/gold/worker';
import {jsonBody,noStore,publicLimit} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const unavailable=(e:unknown)=>Response.json({error:e instanceof Error?e.message:'Storage unavailable'},{status:503,headers:noStore});
const view=(session:ReturnType<typeof snapshot>,req:Request)=>{
 const w=workerState();
 return Response.json({session,feed:w.feed,news:w.news,worker:{lastRunAt:w.lastRunAt,error:w.error},authorized:authorized(req)},{headers:noStore});
};

/** Owner-only status. The background worker advances the session; viewing it changes nothing. */
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 // The session is private: without the owner's unlock nothing about it is returned.
 if(!authorized(req))return Response.json({authorized:false},{headers:noStore});
 try{return view(snapshot(scalperStore()),req);}catch(e){return unavailable(e);}
}
/** Paper-session controls, owner only. */
export async function POST(req:Request){
 const denied=publicLimit(req)??sameOriginJson(req);if(denied)return denied;
 if(!authorized(req))return Response.json({error:'Unlock the controls first'},{status:401});
 let body:{action?:string;contract?:number;spread?:number};
 try{body=await jsonBody(req,2000) as typeof body;}catch{return Response.json({error:'Invalid JSON'},{status:400});}
 try{
  const store=scalperStore();
  switch(body?.action){
   case 'start':return view(start(store,{contract:Number(body.contract),spread:Number(body.spread)}),req);
   case 'pause':return view(pause(store),req);
   case 'discard':return view(discard(store),req);
   default:return Response.json({error:'Unknown action'},{status:400});
  }
 }catch(e){return unavailable(e);}
}
