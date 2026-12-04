import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const P=await load('prices'),D=await load('strategies/data'),I=await load('strategies/indicators');

test('basisFactor: reference ÷ source, rounded; BTC USD vs USDT example is below 1',()=>{
 assert.equal(P.basisFactor(60485.6,60543.56),0.99904);
 assert.equal(P.basisFactor(3614.81,3609.41),1.0015);
});
test('basisFactor rejects implausible, zero and non-numeric inputs (never rescale on bad data)',()=>{
 assert.equal(P.basisFactor(3614,3000),null);            // 20 % apart: not a basis, a broken feed
 assert.equal(P.basisFactor(0,3600),null);assert.equal(P.basisFactor(3600,0),null);
 assert.equal(P.basisFactor('x',3600),null);assert.equal(P.basisFactor(undefined,undefined),null);
 assert.equal(P.basisFactor(101.4,100),1.014);assert.equal(P.basisFactor(101.6,100),null);
});
test('gold spot reference must be fresh: a frozen (market closed) spot would measure the closure, not a basis',()=>{
 const now=Date.parse('2026-12-01T20:20:00Z');
 assert.equal(P.goldSpotFresh('2026-12-01T20:19:44Z',now),true);
 assert.equal(P.goldSpotFresh('2026-11-28T21:59:00Z',now),false);
 assert.equal(P.goldSpotFresh(null,now),false);assert.equal(P.goldSpotFresh('garbage',now),false);
});
test('rescale multiplies prices but never volume, timestamps or the closed flag; factor 1 returns the same array',()=>{
 const bars=[{timestamp:1,open:100,high:110,low:90,close:105,volume:7,closed:true}];
 const r=D.rescale(bars,0.99);
 assert.deepEqual([r[0].open,r[0].high,r[0].low,r[0].close].map(x=>+x.toFixed(6)),[99,108.9,89.1,103.95]);
 assert.equal(r[0].volume,7);assert.equal(r[0].timestamp,1);assert.equal(r[0].closed,true);
 assert.equal(D.rescale(bars,1),bars);assert.equal(bars[0].open,100); // input untouched
});
test('a constant rescale does not change indicator signals (EMA cross, RSI) — only price levels move',()=>{
 const bars=Array.from({length:200},(_,i)=>{const c=1000+Math.sin(i/9)*40+i*0.6;return {timestamp:i*60000,open:c-1,high:c+3,low:c-3,close:c,volume:10,closed:true};});
 const s=D.rescale(bars,0.9985);
 const cl=x=>x.map(b=>b.close),a=I.rsi(cl(bars),14),b=I.rsi(cl(s),14);
 for(let i=0;i<a.length;i++){if(a[i]==null)assert.equal(b[i],null);else assert.ok(Math.abs(a[i]-b[i])<1e-6,'RSI '+i);}
 const e1=I.ema(cl(bars),21),e2=I.ema(cl(s),21);
 for(let i=1;i<e1.length;i++){if(e1[i]==null)continue;assert.equal(Math.sign(bars[i].close-e1[i]),Math.sign(s[i].close-e2[i]));assert.ok(Math.abs(e2[i]/e1[i]-0.9985)<1e-9);}
});
