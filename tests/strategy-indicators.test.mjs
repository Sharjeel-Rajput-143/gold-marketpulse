import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const I=await load('strategies/indicators');
const bar=(o,h,l,c,t=0,v=1)=>({timestamp:t*60000,open:o,high:h,low:l,close:c,volume:v,closed:true});
const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);

test('SMA and EMA: null warm-up, EMA seeded by SMA',()=>{
 assert.deepEqual(I.sma([1,2,3,4,5],3),[null,null,2,3,4]);
 const e=I.ema([1,2,3,4,5],3);assert.deepEqual(e.slice(0,2),[null,null]);near(e[2],2);near(e[3],3);near(e[4],4);
 assert.deepEqual(I.ema([1,2],5),[null,null]);
});
test('EMA of a constant series is that constant',()=>I.ema(Array(30).fill(7),9).slice(8).forEach(x=>near(x,7)));
test('RSI: 100 on pure uptrend, 0 on pure downtrend, 50 flat, null warm-up',()=>{
 const up=Array.from({length:40},(_,i)=>i),dn=up.toReversed();
 assert.equal(I.rsi(up,14)[39],100);near(I.rsi(dn,14)[39],0);assert.equal(I.rsi(Array(40).fill(5),14)[39],50);assert.equal(I.rsi(up,14)[13],null);
});
test('RSI matches the Wilder textbook example',()=>{
 // classic Wilder sample closes; RSI(14) of the 15th point ≈ 70.46
 const c=[44.3389,44.0902,44.1497,43.6124,44.3278,44.8264,45.0955,45.4245,45.8433,46.0826,45.8931,46.0328,45.614,46.282,46.2820];
 near(I.rsi(c,14)[14],70.46,0.1);
});
test('MACD histogram = line − signal and is null until defined',()=>{
 const c=Array.from({length:80},(_,i)=>100+Math.sin(i/5)*5+i*0.1),m=I.macd(c);
 assert.equal(m.hist[20],null);const k=79;near(m.hist[k],m.macd[k]-m.signal[k]);
});
test('ATR of a constant-range series equals the range; true range uses gaps',()=>{
 const b=Array.from({length:30},(_,i)=>bar(10,12,10,11,i));near(I.atr(b,14)[29],2);
 assert.equal(I.trueRange([bar(10,11,9,10),bar(20,21,19,20)],1),11);
});
test('ADX is high in a clean trend and low in chop',()=>{
 const trend=Array.from({length:80},(_,i)=>bar(100+i,101.5+i,99.5+i,101+i,i));
 const chop=Array.from({length:80},(_,i)=>{const d=i%2?1:-1;return bar(100,100+Math.abs(d),100-1,100+d*0.5,i);});
 assert.ok(I.adx(trend,14).adx[79]>40);assert.ok(I.adx(chop,14).adx[79]<20);assert.equal(I.adx(trend,14).adx[20],null);
});
test('Bollinger: flat market has zero bandwidth, volatile has more',()=>{
 const flat=I.bollinger(Array(30).fill(10));near(flat.bandwidth[29],0);
 const wild=I.bollinger(Array.from({length:30},(_,i)=>10+(i%2)*4));assert.ok(wild.bandwidth[29]>0.2);
});
test('Donchian excludes the current candle',()=>{
 const b=Array.from({length:25},(_,i)=>bar(10,10+(i===24?50:0),9,10,i));
 const d=I.donchian(b,20);assert.equal(d.upper[24],10);assert.equal(d.upper[19],null);
});
test('Supertrend flips with a sustained reversal',()=>{
 const up=Array.from({length:40},(_,i)=>bar(100+i,101+i,99+i,100.5+i,i)),down=Array.from({length:40},(_,i)=>bar(140-i,141-i,139-i,139.5-i,40+i));
 const st=I.supertrend([...up,...down],10,3);assert.equal(st.dir[39],1);assert.equal(st.dir[79],-1);
});
test('VWAP: weighted by volume, resets each UTC day, refused without volume',()=>{
 const b=[bar(10,10,10,10,0,1),bar(20,20,20,20,1,3)];near(I.vwap(b)[1],17.5);
 const day2=[...b,{...bar(50,50,50,50,0,1),timestamp:86_400_000}];near(I.vwap(day2)[2],50);
 assert.deepEqual(I.vwap([{...b[0],volume:null},b[1]]),[null,null]);
});
test('swings are confirmed only after `right` candles',()=>{
 const b=[1,2,3,9,3,2,1,2,3].map((h,i)=>bar(h,h,h-0.5,h,i));
 const s=I.swings(b,2,2);assert.deepEqual(s.highs.map(x=>x.i),[3]);
 assert.deepEqual(I.swings(b.slice(0,5),2,2).highs,[]);
});
test('percentile rank',()=>{const s=Array.from({length:50},(_,i)=>i);assert.equal(I.percentileRank(s,49,50),100);assert.equal(I.percentileRank(s,10,50),null);});

test('ADX stays below 25 in realistic noisy sideways data (and above 40 in a clean trend)',()=>{
 let seed=42;const r=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
 const b=Array.from({length:300},(_,i)=>{const c=100+(r()-0.5)*2,o=100+(r()-0.5)*2;return bar(o,Math.max(o,c)+r()*0.6,Math.min(o,c)-r()*0.6,c,i);});
 const a=I.adx(b,14).adx;assert.ok(a[299]<25,`adx ${a[299]}`);
});
