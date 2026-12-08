import {createHash,createPrivateKey,createPublicKey,sign,type KeyObject} from 'node:crypto';

/**
 * Exness API request signing (Ed25519). Server-side only: the secret never leaves this process and is never logged.
 * Signed payload = base64url(JSON{api_key, idempotency_key, timestamp, sign_version, method, path(+query), body_hash}); the signature is
 * Ed25519 over those exact bytes. Read-only market data uses GET with an empty body.
 */
const PKCS8_ED25519_PREFIX=Buffer.from('302e020100300506032b657004220420','hex');
/** Accepts the Exness 128-hex key (32-byte seed + 32-byte public half) or an unencrypted Ed25519 PKCS#8 PEM. */
export function loadPrivateKey(secret:string):KeyObject{
 const s=secret.trim();
 if(/^[a-f0-9]{128}$/i.test(s)){
  const key=createPrivateKey({key:Buffer.concat([PKCS8_ED25519_PREFIX,Buffer.from(s.slice(0,64),'hex')]),format:'der',type:'pkcs8'});
  const pub=createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32);
  if(!pub.equals(Buffer.from(s.slice(64),'hex')))throw Error('Key public half mismatch');
  return key;
 }
 const key=createPrivateKey(s.replace(/\\n/g,'\n'));
 if(key.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 key');
 return key;
}
export type SignInput={apiKey:string;key:KeyObject;method:'GET';pathWithQuery:string;timestamp?:number};
export function signedHeaders(i:SignInput):Record<string,string>{
 if(!i.pathWithQuery.startsWith('/'))throw Error('Path must start with /');
 const timestamp=i.timestamp??Date.now();
 const payload=Buffer.from(JSON.stringify({api_key:i.apiKey,idempotency_key:'',timestamp,sign_version:1,method:i.method,path:i.pathWithQuery,body_hash:createHash('sha256').update('').digest('base64url')}));
 return {'EXN-API-KEY':i.apiKey,'EXN-IDEMPOTENCY-KEY':'','EXN-TIMESTAMP':String(timestamp),'EXN-SIGN-VERSION':'1','EXN-DATA':payload.toString('base64url'),'EXN-SIGN':sign(null,payload,i.key).toString('base64url')};
}
