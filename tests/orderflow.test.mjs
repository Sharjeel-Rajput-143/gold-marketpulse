import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const F=await load('orderflow');

// a symmetric synthetic book around 1000 with a deliberate 20x wall on the ask side at ~1004
function book(extraAsk=true,bidScale=1){
 const bids=[],asks=[];
 for(let i=0;i<4000;i++){bids.push([+(999.99-i*0.01).toFixed(2),1*bidScale]);asks.push([+(1000.01+i*0.01).toFixed(2),1]);}
 if(extraAsk)for(let i=0;i<10;i++)asks[400+i]=[asks[400+i][0],40];
 return {bids,asks};
}
test('book: mid, spread, coverage and a clearly larger ask wall is found with its distance',()=>{
 const {bids,asks}=book(),b=F.analyzeBook(bids,asks);
 assert.equal(b.mid,1000);assert.equal(b.spread,0.02);
 assert.ok(b.rangePct>=3.9&&b.rangePct<=4.1||b.rangePct===2,'range capped at the 2% window: '+b.rangePct);
 assert.equal(b.rangePct,2);
 assert.ok(b.walls.ask.length>=1);const w=b.walls.ask[0];
 assert.ok(w.price>1003.5&&w.price<1004.5,'wall near 1004: '+w.price);assert.ok(w.multiple>=3);assert.ok(w.distancePct>0.3&&w.distancePct<0.5);
 assert.equal(b.walls.bid.length,0,'a flat book has no bid walls');
});
test('book: imbalance is (bid-ask)/(bid+ask) per band and reflects a heavier bid side',()=>{
 const {bids,asks}=book(false,3),b=F.analyzeBook(bids,asks);
 for(const x of b.bands){assert.ok(x.imbalance>0.45&&x.imbalance<0.55,`${x.pct}%: ${x.imbalance}`);}
 const flat=F.analyzeBook(...Object.values(book(false)));
 for(const x of flat.bands)assert.ok(Math.abs(x.imbalance)<0.02);
});
test('book: range is limited to what both sides actually cover, and bands beyond it are omitted',()=>{
 const bids=[],asks=[];for(let i=0;i<100;i++){bids.push([999.9-i*0.05,2]);asks.push([1000.1+i*0.05,2]);} // ±0.5%
 const b=F.analyzeBook(bids,asks);assert.ok(b.rangePct<=0.51&&b.rangePct>0.49,String(b.rangePct));assert.deepEqual(b.bands.map(x=>x.pct),[0.1,0.25,0.5]);
});
test('book: ladder has 20 buckets per side, nothing outside the window, and totals match the band sum',()=>{
 const {bids,asks}=book(false),b=F.analyzeBook(bids,asks);
 assert.equal(b.ladder.bids.length,20);assert.equal(b.ladder.asks.length,20);
 const ladSum=b.ladder.asks.reduce((a,x)=>a+x.notional,0),band=b.bands.find(x=>x.pct===2).ask;
 assert.ok(Math.abs(ladSum-band)/band<0.01,`${ladSum} vs ${band}`);
 assert.ok(b.ladder.bids.every(x=>x.price<b.mid)&&b.ladder.asks.every(x=>x.price>b.mid));
});
test('book: empty, crossed or malformed data is rejected, never analysed',()=>{
 assert.throws(()=>F.analyzeBook([],[[1,1]]),/empty/i);
 assert.throws(()=>F.analyzeBook([[101,1]],[[100,1]]),/crossed/i);
 assert.throws(()=>F.parseLevels([['x','1']]),/Invalid/);assert.throws(()=>F.parseLevels(null),/No order book/);
});

// 1m candles: [open,o,h,l,c,baseVol,close,quoteVol,trades,takerBuyBase,takerBuyQuote]
const T0=Date.UTC(2026,11,1,10,0),mk=(i,{o=100,h=100.1,l=99.9,c=100,vol=100000,buy=50000}={})=>[T0+i*60000,String(o),String(h),String(l),String(c),'1',T0+i*60000+59999,String(vol),10,'0.5',String(buy)];
const NOW=T0+200*60000;
test('minutes: forming candle is excluded; buy/sell/delta come from taker-buy value',()=>{
 const rows=[mk(0,{buy:70000}),[T0+60000,'1','1','1','1','1',NOW+1,'100000',1,'1','50000']];
 const m=F.parseMinutes(rows,NOW);assert.equal(m.length,1);assert.deepEqual([m[0].buy,m[0].sell,m[0].delta],[70000,30000,40000]);
 assert.throws(()=>F.parseMinutes(null),/No candles/);
});
test('flow: windows sum correctly and CVD accumulates delta',()=>{
 const rows=Array.from({length:60},(_,i)=>mk(i,{buy:60000})),f=F.analyzeFlow(F.parseMinutes(rows,NOW));
 assert.equal(f.minutes.length,60);assert.equal(f.minutes[59].cvd,60*20000);
 assert.deepEqual([f.windows[0].minutes,f.windows[0].delta,f.windows[0].deltaPct],[5,100000,20]);assert.equal(f.windows[2].minutes,60);
});
test('absorption: heavy selling that price ignores is flagged; selling that moves price down is not; thin history is refused',()=>{
 const quiet=i=>mk(i,{buy:50000+(i%2?2000:-2000)});
 const base=Array.from({length:40},(_,i)=>quiet(i));
 const absorbed=[...base];for(let i=35;i<40;i++)absorbed[i]=mk(i,{buy:25000,c:100.0,o:100.0});   // 50% sell share, flat price
 assert.equal(F.detectAbsorption(F.parseMinutes(absorbed,NOW)).state,'sell-absorbed');
 const falling=[...base];for(let i=35;i<40;i++)falling[i]=mk(i,{buy:25000,o:100-(i-35)*0.5,c:100-(i-34)*0.5,h:100.1-(i-35)*0.5,l:99.4-(i-35)*0.5});
 assert.equal(F.detectAbsorption(F.parseMinutes(falling,NOW)).state,'none');
 const bought=[...base];for(let i=35;i<40;i++)bought[i]=mk(i,{buy:75000});
 assert.equal(F.detectAbsorption(F.parseMinutes(bought,NOW)).state,'buy-absorbed');
 assert.equal(F.detectAbsorption(F.parseMinutes(base.slice(0,20),NOW)).state,'insufficient-data');
 assert.equal(F.detectAbsorption(F.parseMinutes(base,NOW)).state,'none');
});
test('prints: largest first, aggressor side from the maker flag, sample window reported',()=>{
 const rows=[{T:1000,p:'100',q:'1',m:false},{T:5000,p:'100',q:'5',m:true},{T:11000,p:'100',q:'3',m:false}];
 const r=F.parsePrints(rows,2);assert.deepEqual(r.prints.map(x=>[x.notional,x.side]),[[500,'sell'],[300,'buy']]);assert.equal(r.sampleSeconds,10);assert.equal(r.count,3);
 assert.throws(()=>F.parsePrints({}),/No trades/);
});
