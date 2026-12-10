import {scalperFeed} from '../../../../../lib/gold/feed';
import {discard,pause,scalperStore,setNews,snapshot,start,tick} from '../../../../../lib/gold/store';
import {jsonBody,noStore,publicLimit} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const unavailable=(e:unknown)=>Response.json({error:e instanceof Error?e.message:'Storage unavailable'},{status:503,headers:noStore});

export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 try{return Response.json({session:snapshot(scalperStore())},{headers:noStore});}catch(e){return unavailable(e);}
}
/** Paper-session controls. Prices are always fetched here on the server; the browser cannot supply them. */
export async function POST(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 // Another website must not be able to drive this session from the visitor's browser.
 const origin=req.headers.get('origin');
 if(origin&&new URL(origin).host!==req.headers.get('host'))return Response.json({error:'Cross-site request refused'},{status:403});
 if(!req.headers.get('content-type')?.startsWith('application/json'))return Response.json({error:'JSON required'},{status:415});
 let body:{action?:string;contract?:number;spread?:number;newsClear?:boolean};
 try{body=await jsonBody(req,2000) as typeof body;}catch{return Response.json({error:'Invalid JSON'},{status:400});}
 try{
  const db=scalperStore();
  switch(body?.action){
   case 'tick':{const feed=await scalperFeed();return Response.json({session:tick(db,feed),feed},{headers:noStore});}
   case 'start':
    if(body.newsClear!==true)return Response.json({error:'Confirm the news window first'},{status:400});
    return Response.json({session:start(db,{contract:Number(body.contract),spread:Number(body.spread)})},{headers:noStore});
   case 'news':return Response.json({session:setNews(db,body.newsClear===true)},{headers:noStore});
   case 'pause':return Response.json({session:pause(db)},{headers:noStore});
   case 'discard':return Response.json({session:discard(db)},{headers:noStore});
   default:return Response.json({error:'Unknown action'},{status:400});
  }
 }catch(e){return unavailable(e);}
}
