import {createHash,timingSafeEqual} from 'node:crypto';

type Bucket={count:number;reset:number};
const buckets=new Map<string,Bucket>();
/** Fixed-window in-memory limiter. Per instance only; use a shared store (e.g. Redis) before a public launch. */
export function rateLimit(key:string,max:number,windowMs:number,now=Date.now()):boolean{
 if(buckets.size>5000)for(const [k,b] of buckets)if(b.reset<now)buckets.delete(k);
 const b=buckets.get(key);
 if(!b||b.reset<now){buckets.set(key,{count:1,reset:now+windowMs});return true;}
 b.count++;return b.count<=max;
}
const sha=(s:string)=>createHash('sha256').update(s).digest();
export function tokenMatches(supplied:string,secret:string):boolean{return timingSafeEqual(sha(supplied),sha(secret));}

export const clientKey=(req:Request)=>(req.headers.get('x-forwarded-for')??'local').split(',')[0].trim().slice(0,64);

/** Returns a Response when the request must be rejected, otherwise null. */
export function requireAdmin(req:Request):Response|null{
 const ip=clientKey(req);
 if(!rateLimit('admin:'+ip,120,60_000))return Response.json({error:'Too many requests'},{status:429,headers:{'Retry-After':'60'}});
 const secret=process.env.ADMIN_TOKEN;
 const supplied=(req.headers.get('authorization')??'').replace(/^Bearer /,'');
 const ok=!!secret&&secret.length>=20&&tokenMatches(supplied,secret);
 if(!ok){
  // Lock out brute force: 10 failed attempts per 15 minutes per client.
  if(!rateLimit('adminfail:'+ip,10,900_000))return Response.json({error:'Too many failed attempts'},{status:429,headers:{'Retry-After':'900'}});
  return Response.json({error:'Unauthorized or admin token not configured'},{status:401});
 }
 return null;
}
export const publicLimit=(req:Request)=>rateLimit('pub:'+clientKey(req),240,60_000)?null:Response.json({error:'Too many requests'},{status:429,headers:{'Retry-After':'60'}});

/** Parses a JSON request body with a size cap. Throws a user-safe Error on bad input. */
export async function jsonBody(req:Request,maxBytes=300_000):Promise<unknown>{
 const text=await req.text();
 if(Buffer.byteLength(text)>maxBytes)throw Error('Request body too large');
 try{return JSON.parse(text);}catch{throw Error('Invalid JSON');}
}
export const fail=(e:unknown,status=400)=>Response.json({error:e instanceof Error?e.message:'Bad request'},{status});
export const noStore={'Cache-Control':'no-store'};
