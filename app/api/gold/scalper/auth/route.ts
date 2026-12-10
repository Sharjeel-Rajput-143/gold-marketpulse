import {authorized,checkToken,clearCookie,issueCookie,sameOriginJson} from '../../../../../lib/gold/auth';
import {jsonBody,noStore,publicLimit} from '../../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(req:Request){return Response.json({authorized:authorized(req)},{headers:noStore});}
export async function POST(req:Request){
 const denied=publicLimit(req)??sameOriginJson(req);if(denied)return denied;
 let token:unknown;
 try{token=(await jsonBody(req,2000) as {token?:unknown})?.token;}catch{return Response.json({error:'Invalid JSON'},{status:400});}
 const result=checkToken(token);
 if(result==='unconfigured')return Response.json({error:'Controls are locked: ADMIN_TOKEN (20+ characters) is not set on the server'},{status:503});
 if(result==='limited')return Response.json({error:'Too many attempts; try again in 15 minutes'},{status:429});
 if(result==='wrong')return Response.json({error:'Wrong token'},{status:401});
 return Response.json({authorized:true},{headers:{...noStore,'Set-Cookie':issueCookie(new URL(req.url).protocol==='https:')}});
}
export async function DELETE(){return Response.json({authorized:false},{headers:{...noStore,'Set-Cookie':clearCookie()}});}
