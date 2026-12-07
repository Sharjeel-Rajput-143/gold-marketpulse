import {createPrivateKey,createPublicKey,createHash,sign} from 'node:crypto';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let cached:{at:number;result:Record<string,unknown>}|undefined;
let pending:Promise<Record<string,unknown>>|undefined;
async function failure(r:Response,stage:string){
 let code:number|undefined;
 try{const j=await r.json();const n=Number(j?.code ?? j?.error?.code);if([1000,1001,1002].includes(n))code=n;}catch{}
 return {ok:false,stage,http:r.status,checkedAt:new Date().toISOString(),responseType:(r.headers.get('content-type')||'').includes('json')?'json':'other',...(code!==undefined?{code,reason:({1000:'AUTH_INVALID_API_KEY',1001:'AUTH_INVALID_SIGNATURE',1002:'AUTH_PERMISSION_DENIED'} as Record<number,string>)[code]}:{reason:'Unclassified upstream error'})};
}
async function check():Promise<Record<string,unknown>>{
 const api=process.env.EXNESS_LIVE_API_KEY?.trim(),secret=process.env.EXNESS_LIVE_API_SECRET?.trim(),account=process.env.EXNESS_LIVE_ACCOUNT_ID?.trim(),gateway=process.env.EXNESS_GATEWAY_URL?.trim();
 if(!api||!secret||!account||!gateway)return {ok:false,stage:'configuration',reason:'Missing server configuration',missing:Object.entries({EXNESS_LIVE_API_KEY:api,EXNESS_LIVE_API_SECRET:secret,EXNESS_LIVE_ACCOUNT_ID:account,EXNESS_GATEWAY_URL:gateway}).filter(([,value])=>!value).map(([name])=>name)};
 let stage='key';
 try{
 const key=/^[a-f0-9]{128}$/i.test(secret)?createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.from(secret.slice(0,64),'hex')]),format:'der',type:'pkcs8'}):createPrivateKey(secret.replace(/\\n/g,'\n'));
 if(key.asymmetricKeyType!=='ed25519')return {ok:false,stage,reason:'Expected Ed25519 key'};
 if(/^[a-f0-9]{128}$/i.test(secret)&&!createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32).equals(Buffer.from(secret.slice(64),'hex')))return {ok:false,stage,reason:'Key public half mismatch'};
 async function get(host:string,path:string){
 const url=new URL(host);
 if(url.protocol!=='https:'||!/(^|\.)(exness\.com|exness-api\.com)$/.test(url.hostname)||url.username||url.password||url.port)throw Error('Invalid host');
 const timestamp=Date.now(),payload=Buffer.from(JSON.stringify({api_key:api,idempotency_key:'',timestamp,sign_version:1,method:'GET',path,body_hash:createHash('sha256').update('').digest('base64url')}));
 return fetch(url.origin+path,{headers:{'EXN-API-KEY':api!,'EXN-IDEMPOTENCY-KEY':'','EXN-TIMESTAMP':String(timestamp),'EXN-SIGN-VERSION':'1','EXN-DATA':payload.toString('base64url'),'EXN-SIGN':sign(null,payload,key).toString('base64url'),'User-Agent':'BlueSharkMarketPulse/1.0','Accept':'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 }
 stage='discovery';
 const d=await get(gateway,'/v1/trading/access-point?account_id='+encodeURIComponent(account));
 if(!d.ok)return failure(d,stage);
 const j=await d.json();
 if(typeof j.access_point!=='string')return {ok:false,stage,reason:'Unexpected discovery response'};
 stage='account-read';
 const r=await get(j.access_point.startsWith('https://')?j.access_point:'https://'+j.access_point,'/v1/configuration/accounts/'+encodeURIComponent(account)+'/account');
 if(!r.ok)return failure(r,stage);
 return {ok:true,stage:'account-read',checkedAt:new Date().toISOString()};
 }catch{return {ok:false,stage,reason:'Connection or configuration error'};}
}
export async function GET(){
 if(!cached||Date.now()-cached.at>300000){
 pending??=check().then(result=>{cached={at:Date.now(),result};return result;}).finally(()=>{pending=undefined;});
 await pending;
 }
 return Response.json(cached!.result,{headers:{'Cache-Control':'no-store'}});
}
