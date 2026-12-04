import dns from 'node:dns/promises';
import net from 'node:net';

export class HttpError extends Error{constructor(public status:number,msg?:string){super(msg??`HTTP ${status}`);}}

function v4(ip:string):number[]{return ip.split('.').map(Number);}
function inCidr(ip:number[],base:number[],bits:number){
 const a=((ip[0]<<24)|(ip[1]<<16)|(ip[2]<<8)|ip[3])>>>0,b=((base[0]<<24)|(base[1]<<16)|(base[2]<<8)|base[3])>>>0;
 const mask=bits===0?0:(~0<<(32-bits))>>>0;
 return (a&mask)===(b&mask);
}
const BLOCKED_V4:[number[],number][]=[[[0,0,0,0],8],[[10,0,0,0],8],[[100,64,0,0],10],[[127,0,0,0],8],[[169,254,0,0],16],[[172,16,0,0],12],[[192,0,0,0],24],[[192,168,0,0],16],[[198,18,0,0],15],[[224,0,0,0],4],[[240,0,0,0],4]];

/** True for loopback, private, link-local (incl. cloud metadata 169.254.169.254), CGNAT, multicast and reserved ranges. */
export function isPrivateIp(ip:string):boolean{
 const kind=net.isIP(ip);
 if(kind===4)return BLOCKED_V4.some(([base,bits])=>inCidr(v4(ip),base,bits));
 if(kind===6){
  const l=ip.toLowerCase();
  if(l==='::'||l==='::1')return true;
  const mapped=l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if(mapped)return isPrivateIp(mapped[1]);
  return /^(fc|fd|fe[89ab])/.test(l)||l.startsWith('ff');
 }
 return true; // not a valid IP: refuse
}

/**
 * Validates a configurable source URL: https only, default port, no credentials, no IP literals, no internal-looking
 * hostnames, and every resolved address must be public. Limitation: DNS can change between this check and the request
 * (rebinding); redirects are re-validated hop by hop in safeFetch.
 */
export async function assertSafeUrl(raw:string):Promise<URL>{
 let u:URL;
 try{u=new URL(raw);}catch{throw Error('Invalid URL');}
 if(raw.length>2000)throw Error('URL too long');
 if(u.protocol!=='https:')throw Error('Only https:// URLs are allowed');
 if(u.username||u.password)throw Error('Credentials in URLs are not allowed');
 if(u.port&&u.port!=='443')throw Error('Only the default HTTPS port is allowed');
 const host=u.hostname.toLowerCase().replace(/\.$/,'');
 if(net.isIP(host)||host.startsWith('['))throw Error('IP address URLs are not allowed');
 if(!host.includes('.')||/(^|\.)(local|localhost|internal|lan|home|corp|intranet)$/.test(host))throw Error('Internal hostnames are not allowed');
 let addrs:{address:string}[];
 try{addrs=await dns.lookup(host,{all:true});}catch{throw Error('Hostname could not be resolved');}
 if(!addrs.length||addrs.some(a=>isPrivateIp(a.address)))throw Error('Hostname resolves to a private or reserved address');
 return u;
}

export const userAgent=()=>process.env.HTTP_USER_AGENT||'MarketPulse/0.1 (personal market research; non-commercial)';

/** Fetch with SSRF validation on every hop, manual redirects (max 3), a timeout and a response-size cap. */
export async function safeFetch(raw:string,opts:{timeoutMs?:number;maxBytes?:number;accept?:string}={}):Promise<{status:number;headers:Headers;body:string;url:string}>{
 const {timeoutMs=10000,maxBytes=5_000_000,accept='*/*'}=opts;
 let url=raw;
 for(let hop=0;hop<=3;hop++){
  const u=await assertSafeUrl(url);
  const res=await fetch(u,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(timeoutMs),headers:{'User-Agent':userAgent(),Accept:accept}});
  if(res.status>=300&&res.status<400&&res.headers.get('location')){url=new URL(res.headers.get('location')!,u).toString();continue;}
  if(!res.ok)throw new HttpError(res.status);
  const reader=res.body?.getReader();
  const chunks:Uint8Array[]=[];let size=0;
  if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw Error('Response too large');}chunks.push(value);}
  return {status:res.status,headers:res.headers,body:Buffer.concat(chunks).toString('utf8'),url:u.toString()};
 }
 throw Error('Too many redirects');
}
