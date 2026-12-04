import {requireMember} from '../../../lib/membership';
import {goldSession} from '../../../lib/gold-session-provider';
import {publicLimit} from '../../../lib/security/guard';
export const runtime='nodejs';
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 const id=new URL(req.url).searchParams.get('session');
 if(id!=='asian'&&id!=='new-york')return Response.json({error:'Unknown session'},{status:400});
 try{return Response.json(await goldSession(id),{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({error:'Session data unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
