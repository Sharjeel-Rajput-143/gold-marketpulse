import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from './helpers.mjs';
const O=await load('scripts/orders'),S=await load('storage/index'),M=await load('scripts/meta');
const fresh=()=>S.createStore('/tmp/never-written-'+Math.random(),false);
const req=(over={})=>({name:'Ali Khan',contact:'ali@example.com',note:'',items:['mp-m1-01'],...over});

test('price is $10 per script and an order total is price × scripts',async()=>{
 assert.equal(O.PRICE_USD,10);assert.equal(O.amountFor(1),10);assert.equal(O.amountFor(3),30);
 const st=fresh(),{order}=await O.createOrder(req({items:['mp-m1-01','mp-m3-01','mp-w1-02']}),st);
 assert.equal(order.amountUsd,30);assert.equal(order.status,'pending');assert.deepEqual(order.granted,[]);assert.equal(order.paid,false);
});
test('request validation: name, a reachable contact, known scripts only',()=>{
 assert.throws(()=>O.validateRequest(req({name:'A'})),/name/i);
 assert.throws(()=>O.validateRequest(req({contact:'hello'})),/contact/i);
 assert.throws(()=>O.validateRequest(req({items:[]})),/at least one/i);
 assert.throws(()=>O.validateRequest(req({items:['mp-m1-01','nope']})),/Unknown script/);
 assert.throws(()=>O.validateRequest(null),/name/i);
 for(const c of ['ali@example.com','+92 300 1234567','@ali_trader'])assert.equal(O.validateRequest(req({contact:c})).contact,c);
 assert.deepEqual(O.validateRequest(req({items:['mp-m1-01','mp-m1-01']})).items,['mp-m1-01']);
 assert.equal(O.validateRequest(req({name:'Ali\u0000\n  Khan'})).name,'Ali Khan'); // control characters stripped
});
test('the access code is shown once and only its hash is stored',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req(),st);
 assert.match(code,/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);assert.match(order.id,/^SO-[A-Z2-9]{8}$/);
 const stored=JSON.stringify(await st.read('script-orders',[]));
 assert.ok(!stored.includes(code)&&!stored.includes(O.normCode(code)),'plain code must not be stored');
 assert.ok(await O.findOrder(order.id,code,st));
 assert.ok(await O.findOrder(order.id.toLowerCase(),code.toLowerCase().replace(/-/g,' '),st),'case, spaces and dashes are forgiven');
 assert.equal(await O.findOrder(order.id,'AAAA-AAAA-AAAA-AAAA',st),null);
 assert.equal(await O.findOrder('SO-ZZZZZZZZ',code,st),null);assert.equal(await O.findOrder(undefined,undefined,st),null);
});
test('nothing is released until payment is confirmed and the admin approves',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req({items:['mp-m1-01','mp-m3-01']}),st);
 let o=await O.findOrder(order.id,code,st);
 assert.equal(O.mayCopy(o,'mp-m1-01'),false);                                   // pending
 await assert.rejects(O.decide(order.id,{action:'approve'},st),/payment was received/);
 await assert.rejects(O.decide(order.id,{action:'approve',paymentReceived:false},st),/payment was received/);
 o=await O.findOrder(order.id,code,st);assert.equal(O.mayCopy(o,'mp-m1-01'),false);assert.equal(o.status,'pending');
 await O.decide(order.id,{action:'approve',paymentReceived:true,paymentRef:'JazzCash tx 123'},st);
 o=await O.findOrder(order.id,code,st);
 assert.equal(o.status,'approved');assert.equal(o.paid,true);assert.equal(O.mayCopy(o,'mp-m1-01'),true);assert.equal(O.mayCopy(o,'mp-m3-01'),true);
 assert.equal(O.mayCopy(o,'mp-w1-02'),false,'a script that was not ordered stays locked');
});
test('the admin can release only some of the requested scripts; the amount follows',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req({items:['mp-m1-01','mp-m3-01']}),st);
 await assert.rejects(O.decide(order.id,{action:'approve',paymentReceived:true,grant:['mp-w1-02']},st),/requested/);
 const {order:r}=await O.decide(order.id,{action:'approve',paymentReceived:true,grant:['mp-m3-01']},st);
 assert.equal(r.amountUsd,10);const o=await O.findOrder(order.id,code,st);
 assert.equal(O.mayCopy(o,'mp-m3-01'),true);assert.equal(O.mayCopy(o,'mp-m1-01'),false);
});
test('reject and revoke remove access; a revoked order stays locked until re-approved',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req(),st);
 await O.decide(order.id,{action:'approve',paymentReceived:true},st);
 await O.decide(order.id,{action:'revoke',adminNote:'Refunded'},st);
 let o=await O.findOrder(order.id,code,st);assert.equal(o.status,'revoked');assert.equal(O.mayCopy(o,'mp-m1-01'),false);assert.equal(O.publicView(o).adminNote,'Refunded');
 await O.decide(order.id,{action:'reject'},st);o=await O.findOrder(order.id,code,st);assert.equal(o.status,'rejected');assert.deepEqual(o.granted,[]);
 await O.decide(order.id,{action:'approve',paymentReceived:true},st);o=await O.findOrder(order.id,code,st);assert.equal(O.mayCopy(o,'mp-m1-01'),true);
});
test('a new access code invalidates the old one',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req(),st);
 const r=await O.decide(order.id,{action:'reset-code'},st);assert.match(r.code,/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
 assert.equal(await O.findOrder(order.id,code,st),null);assert.ok(await O.findOrder(order.id,r.code,st));
});
test('what a customer sees never includes contact details, the note or the code hash; the admin list never includes the hash',async()=>{
 const st=fresh(),{order,code}=await O.createOrder(req({note:'please hurry'}),st),o=await O.findOrder(order.id,code,st),v=O.publicView(o);
 for(const k of ['contact','name','note','codeHash','paymentRef'])assert.ok(!(k in v),k);
 const list=await O.listOrders(st);assert.equal(list.length,1);assert.ok(!('codeHash' in list[0]));assert.equal(list[0].contact,'ali@example.com');
});
test('unknown order ids and actions are rejected',async()=>{
 const st=fresh();await assert.rejects(O.decide('SO-AAAAAAAA',{action:'reject'},st),/not found/);
 const {order}=await O.createOrder(req(),st);await assert.rejects(O.decide(order.id,{action:'refund'},st),/Unknown action/);
});
test('payment instructions default to a safe message, are trimmed and capped',async()=>{
 const st=fresh();assert.equal((await O.loadSettings(st)).paymentInstructions,O.DEFAULT_PAYMENT_INSTRUCTIONS);
 assert.equal((await O.saveSettings({paymentInstructions:'  Pay via X  '},st)).paymentInstructions,'Pay via X');
 assert.equal((await O.saveSettings({paymentInstructions:'x'.repeat(5000)},st)).paymentInstructions.length,1500);
 assert.equal((await O.saveSettings({paymentInstructions:''},st)).paymentInstructions,O.DEFAULT_PAYMENT_INSTRUCTIONS);
});
test('the script source cannot reach the browser: the page and metadata never import it',()=>{
 const page=readFileSync('app/scripts/page.tsx','utf8'),meta=readFileSync('lib/scripts/meta.ts','utf8');
 assert.ok(!/scripts\/(catalog|pine-|indie-)/.test(page),'page must not import script source');
 assert.ok(!/pine-|indie-|@version|lang_version/.test(meta));
 assert.ok(M.SCRIPT_META.length>=8&&M.SCRIPT_META.every(s=>!('pine' in s)&&!('indie' in s)));
});
