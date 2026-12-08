import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {load} from './helpers.mjs';

const S=await load('nq-session'),CL=await load('exness/client');
const pem=()=>generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});
const creds=()=>({apiKey:'key-ABCDEFGH',secret:pem(),accountId:'424242'});
const ENV={NQ_SESSION_SECRET:'x'.repeat(40),EXNESS_GATEWAY_URL:'https://gw.exness-api.com'};
const req=(cookie)=>new Request('https://portal.test/api/nq/me',{headers:cookie?{cookie}:{}});

test('session: sealed credentials round-trip, and the sealed text contains no secret',()=>{
 const c=creds(),t=S.seal(c,1000,ENV);
 assert.deepEqual(S.unseal(t,2000,ENV),{...c,iat:1000});
 for(const part of [c.apiKey,c.secret.slice(30,60),c.accountId])assert.ok(!Buffer.from(t,'base64url').toString('latin1').includes(part),'plaintext leaked');
});
test('session: tampered, truncated, wrong-key and expired cookies are all rejected',()=>{
 const c=creds(),t=S.seal(c,1000,ENV),raw=Buffer.from(t,'base64url');
 raw[raw.length-1]^=1;assert.equal(S.unseal(raw.toString('base64url'),2000,ENV),null);
 assert.equal(S.unseal(t.slice(0,20),2000,ENV),null);assert.equal(S.unseal('',2000,ENV),null);
 assert.equal(S.unseal(t,2000,{NQ_SESSION_SECRET:'y'.repeat(40)}),null);
 assert.equal(S.unseal(t,1000+2*3600_000+1,ENV),null);
 assert.ok(S.unseal(t,1000+2*3600_000-1,ENV));
});
test('session: with no secret configured a per-process random key is used and the cookie still works',()=>{
 const c=creds(),t=S.seal(c),u=S.unseal(t);assert.deepEqual({apiKey:u.apiKey,secret:u.secret,accountId:u.accountId},c);
});
test('session cookie attributes: httpOnly, SameSite=Strict, 2 h Max-Age, Secure over https',()=>{
 const c=S.sessionCookie(req(),'abc');
 assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);assert.match(c,/Path=\/api\/nq/);assert.match(c,/Secure/);assert.match(c,/Max-Age=7200/);
 assert.doesNotMatch(S.sessionCookie(new Request('http://localhost:3001/x'),'abc'),/Secure/);
 assert.match(S.clearCookie(req()),/Max-Age=0/);
});
test('sessionConfig reads only the visitor cookie and takes the gateway from the server, never from the visitor',()=>{
 const c=creds(),t=S.seal(c,Date.now(),ENV);
 const cfg=S.sessionConfig(req(`other=1; ${S.SESSION_COOKIE}=${t}`),ENV);
 assert.deepEqual(cfg,{...c,gateway:'https://gw.exness-api.com'});
 assert.equal(S.sessionConfig(req(),ENV),null);
 assert.equal(S.sessionConfig(req(`${S.SESSION_COOKIE}=garbage`),ENV),null);
 assert.equal(S.sessionConfig(req(`${S.SESSION_COOKIE}=${t}`),{...ENV,EXNESS_GATEWAY_URL:''}),null);
});
test('parseCredentials validates every field and rejects a malformed private key without echoing it',()=>{
 const c=creds();assert.deepEqual(S.parseCredentials({...c,accountId:' 424242 '}),{...c,secret:c.secret.trim()});
 for(const bad of [{},{...c,accountId:'12ab'},{...c,accountId:''},{...c,apiKey:'a b'},{...c,apiKey:'short'},{...c,secret:'tiny'}]){const r=S.parseCredentials(bad);assert.ok('error' in r);}
 const junk='z'.repeat(64),r=S.parseCredentials({...c,secret:junk});assert.ok('error' in r);assert.ok(!r.error.includes(junk));
 assert.ok('error' in S.parseCredentials(null));
});
test('maskAccount hides all but the last 3 digits',()=>{assert.equal(S.maskAccount('424242'),'••••242');assert.equal(S.maskAccount('12'),'••••');});

test('key cache is per account AND secret: a visitor cannot borrow another account key by reusing its account id',()=>{
 const a={apiKey:'k',secret:pem(),accountId:'777',gateway:'https://g.exness.com'},b={...a,secret:pem()};
 assert.notEqual(CL.keyFor(a),CL.keyFor(b));assert.equal(CL.keyFor(a),CL.keyFor({...a}));
});
test('visitor code never uses the server Exness credentials or the owner engine',()=>{
 for(const f of ['lib/nq-session.ts','lib/nq-visitor.ts','app/api/nq/session/route.ts','app/api/nq/me/route.ts']){
  const src=readFileSync(f,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  assert.ok(!/exnessConfig\(|liveDeps|runExclusive|arm\(|adoptPositions|openMarket|EXNESS_LIVE_API/.test(src),f+' touches the server account or opens orders');
  assert.ok(!/console\.(log|error|warn)/.test(src),f+' logs');
 }
 assert.ok(!/openMarket/.test(readFileSync('lib/nq-visitor.ts','utf8')),'visitors can only close');
});
test('owner routes stay behind the admin token',()=>{
 for(const f of ['app/api/nq/state/route.ts','app/api/nq/control/route.ts','app/api/exness/status/route.ts'])assert.match(readFileSync(f,'utf8'),/requireAdmin\(req\)/,f);
 const ext=readFileSync('app/api/nq/external-signals/route.ts','utf8');
 assert.match(ext,/requireAdmin/);assert.match(ext,/PUBLIC_PROVIDERS=PROVIDERS\.filter\(p=>p!==twelveDataProvider\)/);
});

test('a login survives a refresh: the cookie is renewed while active, never past 12 h, and expires after 2 h idle',()=>{
 const c=creds(),t0=1_000_000,first=S.seal(c,t0,ENV),req1=new Request('https://p.test/api/nq/me',{headers:{cookie:`${S.SESSION_COOKIE}=${first}`}});
 const later=t0+90*60_000,renewed=S.renewedCookie(req1,ENV,later);
 assert.ok(renewed&&/Max-Age=7200/.test(renewed));
 const tok=renewed.split(';')[0].split('=')[1];
 assert.ok(S.unseal(tok,later+100*60_000,ENV),'still valid 100 min after the renewal (190 min after login)');
 assert.equal(S.unseal(tok,later+2*3600_000+1,ENV),null,'2 h idle after the renewal ends it');
 // renewals never extend the original 12 h limit
 let t=t0,token=first;for(let i=0;i<9;i++){t+=90*60_000;const r=S.renewedCookie(new Request('https://p.test/x',{headers:{cookie:`${S.SESSION_COOKIE}=${token}`}}),ENV,t);if(!r)break;token=r.split(';')[0].split('=')[1];}
 assert.equal(S.unseal(token,t0+12*3600_000+1,ENV),null);
 assert.equal(S.renewedCookie(new Request('https://p.test/x'),ENV,t0),null);
});
test('without NQ_SESSION_SECRET the key comes from ADMIN_TOKEN, so a restart or another instance still reads the cookie',()=>{
 const env={ADMIN_TOKEN:'a'.repeat(40)},c=creds(),t=S.seal(c,5000,env);
 assert.deepEqual(S.unseal(t,6000,{ADMIN_TOKEN:'a'.repeat(40)}),{...c,iat:5000});
 assert.equal(S.unseal(t,6000,{ADMIN_TOKEN:'b'.repeat(40)}),null);
});

test('connect route: a network failure is reported as such, not as rejected credentials',async()=>{
 const src=readFileSync('app/api/nq/session/route.ts','utf8');
 assert.match(src,/e\.code==='NETWORK'/);assert.match(src,/status:503/);assert.match(src,/did not accept these credentials/);
});
