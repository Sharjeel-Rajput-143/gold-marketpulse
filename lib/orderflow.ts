import type {Asset} from './types';

/**
 * Order-flow view built from PUBLIC exchange data: one order-book snapshot and the last hour of 1-minute candles with taker-side
 * volume. It shows where resting orders sit and who has been hitting the market. It is one venue (Binance), a snapshot rather than a
 * recorded history, and NOT the Exness book, so it cannot show pulled walls, hidden/iceberg orders or a time-lapse heatmap
 * (those need continuous order-book recording, which this site does not do). Every figure is descriptive, not a prediction.
 */
export const SYMBOL:Record<Asset,string>={BTC:'BTCUSDT',GOLD:'PAXGUSDT'};
export const LABEL:Record<Asset,string>={BTC:'BTC/USDT order book (Binance spot)',GOLD:'PAXG/USDT order book (Binance spot), a gold-backed token, NOT XAU/USD'};
export const MAX_RANGE_PCT=2;               // analysis window around the mid price
export const BANDS=[0.1,0.25,0.5,1,2];       // % from the mid price
const LADDER_STEPS=20;                       // buckets per side in the ladder

export type Level=[number,number];           // [price, quantity]
export type Wall={price:number;notional:number;distancePct:number;multiple:number};
export type Book={
 mid:number;spread:number;spreadPct:number;rangePct:number;
 bands:{pct:number;bid:number;ask:number;imbalance:number|null}[];
 walls:{bid:Wall[];ask:Wall[]};
 ladder:{bids:{price:number;notional:number}[];asks:{price:number;notional:number}[];step:number};
};
const num=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid number in order book');return n;};
export const parseLevels=(rows:unknown):Level[]=>{if(!Array.isArray(rows))throw Error('No order book in response');return rows.map(r=>[num((r as unknown[])[0]),num((r as unknown[])[1])] as Level).filter(l=>l[0]>0&&l[1]>=0);};
const median=(v:number[])=>{if(!v.length)return 0;const s=[...v].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const r2=(x:number,d=2)=>+x.toFixed(d);

/** Sums notional (price × quantity) into fixed-width price buckets measured outward from the mid price. */
function bucketize(levels:Level[],mid:number,width:number,side:1|-1,limit:number){
 const m=new Map<number,number>();
 for(const [p,q] of levels){const dist=side*(p-mid);if(dist<0||dist>limit)continue;const k=Math.floor(dist/width);m.set(k,(m.get(k)??0)+p*q);}
 return m;
}

export function analyzeBook(bidsIn:Level[],asksIn:Level[]):Book{
 const bids=[...bidsIn].sort((a,b)=>b[0]-a[0]),asks=[...asksIn].sort((a,b)=>a[0]-b[0]);
 if(!bids.length||!asks.length)throw Error('Order book is empty');
 if(bids[0][0]>=asks[0][0])throw Error('Order book is crossed (stale snapshot)');
 const mid=(bids[0][0]+asks[0][0])/2,spread=asks[0][0]-bids[0][0];
 // only trust the book out to where BOTH sides were actually fetched, and never beyond MAX_RANGE_PCT
 const bidReach=(mid-bids[bids.length-1][0])/mid*100,askReach=(asks[asks.length-1][0]-mid)/mid*100;
 const rangePct=Math.min(bidReach,askReach,MAX_RANGE_PCT),limit=mid*rangePct/100;
 const within=(l:Level[],side:1|-1)=>l.filter(x=>side*(x[0]-mid)>=0&&side*(x[0]-mid)<=limit);
 const B=within(bids,-1),A=within(asks,1);
 const sum=(l:Level[],pct:number)=>l.reduce((a,[p,q])=>Math.abs(p-mid)<=mid*pct/100?a+p*q:a,0);
 const bands=BANDS.filter(p=>p<=rangePct+1e-9).map(pct=>{const bid=sum(B,pct),ask=sum(A,pct),t=bid+ask;return {pct,bid:Math.round(bid),ask:Math.round(ask),imbalance:t>0?r2((bid-ask)/t,3):null};});
 // walls: fine buckets (0.02% of price); a wall is a bucket at least 3× the typical one, strongest three per side
 const fine=Math.max(mid*0.0002,spread);
 const walls=(l:Level[],side:1|-1):Wall[]=>{
  const m=bucketize(l,mid,fine,side,limit),vals=[...m.values()],med=median(vals);
  if(!med)return [];
  return [...m].map(([k,v])=>({price:r2(mid+side*(k+0.5)*fine),notional:Math.round(v),distancePct:r2(Math.abs(k+0.5)*fine/mid*100,3),multiple:r2(v/med,1)}))
   .filter(w=>w.multiple>=3).sort((a,b)=>b.notional-a.notional).slice(0,3);
 };
 const step=limit/LADDER_STEPS;
 const ladder=(l:Level[],side:1|-1)=>{const m=bucketize(l,mid,step,side,limit);return Array.from({length:LADDER_STEPS},(_,k)=>({price:r2(mid+side*(k+0.5)*step),notional:Math.round(m.get(k)??0)}));};
 return {mid:r2(mid),spread:r2(spread),spreadPct:r2(spread/mid*100,4),rangePct:r2(rangePct,2),bands,walls:{bid:walls(B,-1),ask:walls(A,1)},ladder:{bids:ladder(B,-1),asks:ladder(A,1),step:r2(step)}};
}

// ---------------------------------------------------------------- taker flow from 1-minute candles
export type Minute={t:number;open:number;high:number;low:number;close:number;volume:number;buy:number;sell:number;delta:number};
/** Binance kline: [openTime,o,h,l,c,baseVol,closeTime,quoteVol,trades,takerBuyBase,takerBuyQuote]. Volumes are in quote currency (USDT). */
export function parseMinutes(rows:unknown,now=Date.now()):Minute[]{
 if(!Array.isArray(rows))throw Error('No candles in response');
 const out:Minute[]=[];
 for(const r of rows){
  const k=r as unknown[];
  if(num(k[6])>=now)continue; // the still-forming minute is left out: its volume is incomplete
  const vol=num(k[7]),buy=num(k[10]);
  out.push({t:num(k[0]),open:num(k[1]),high:num(k[2]),low:num(k[3]),close:num(k[4]),volume:vol,buy:Math.round(buy),sell:Math.round(vol-buy),delta:Math.round(buy-(vol-buy))});
 }
 return out;
}
export type Absorption={state:'none'|'sell-absorbed'|'buy-absorbed'|'insufficient-data';detail:string};
export type Flow={
 minutes:{t:number;buy:number;sell:number;delta:number;cvd:number;close:number}[];
 windows:{label:string;minutes:number;buy:number;sell:number;delta:number;deltaPct:number|null}[];
 absorption:Absorption;
};
const win=(m:Minute[],n:number,label:string)=>{const s=m.slice(-n),buy=s.reduce((a,x)=>a+x.buy,0),sell=s.reduce((a,x)=>a+x.sell,0),t=buy+sell;return {label,minutes:s.length,buy,sell,delta:buy-sell,deltaPct:t>0?r2((buy-sell)/t*100,1):null};};

/**
 * Absorption HEURISTIC over the last 5 completed minutes. Aggressive volume is clearly one-sided (≥ 20 % of traded value and bigger
 * than the usual 5-minute imbalance of the previous 30 minutes) while price barely moved the way that pressure should push it.
 * Selling that does not lower price suggests resting buyers are soaking it up; buying that does not raise price, the reverse.
 * It is a pattern flag from candle data, not a view of hidden orders, and often shows up in quiet markets by chance.
 */
export function detectAbsorption(m:Minute[]):Absorption{
 if(m.length<36)return {state:'insufficient-data',detail:'Needs at least 36 completed minutes of data.'};
 const recent=m.slice(-5),prior=m.slice(-35,-5);
 const vol=recent.reduce((a,x)=>a+x.volume,0),delta=recent.reduce((a,x)=>a+x.delta,0);
 const typical=[];for(let i=0;i+5<=prior.length;i+=5)typical.push(Math.abs(prior.slice(i,i+5).reduce((a,x)=>a+x.delta,0)));
 const usual=median(typical),avgRange=prior.reduce((a,x)=>a+(x.high-x.low),0)/prior.length;
 const move=recent[recent.length-1].close-recent[0].open,share=vol>0?delta/vol:0;
 if(Math.abs(share)>=0.2&&Math.abs(delta)>=1.5*usual&&usual>0){
  if(delta<0&&move>=-0.5*avgRange)return {state:'sell-absorbed',detail:`Selling outweighed buying by ${Math.round(Math.abs(delta)).toLocaleString('en-US')} USDT over 5 minutes (${r2(Math.abs(share)*100,0)}% of traded value) but price moved only ${r2(move)}. Buyers may be absorbing it.`};
  if(delta>0&&move<=0.5*avgRange)return {state:'buy-absorbed',detail:`Buying outweighed selling by ${Math.round(delta).toLocaleString('en-US')} USDT over 5 minutes (${r2(share*100,0)}% of traded value) but price moved only ${r2(move)}. Sellers may be absorbing it.`};
 }
 return {state:'none',detail:'No unusual one-sided volume that price failed to follow in the last 5 minutes.'};
}
export function analyzeFlow(m:Minute[]):Flow{
 let cvd=0;
 const minutes=m.slice(-60).map(x=>{cvd+=x.delta;return {t:x.t,buy:x.buy,sell:x.sell,delta:x.delta,cvd:Math.round(cvd),close:x.close};});
 return {minutes,windows:[win(m,5,'Last 5 min'),win(m,15,'Last 15 min'),win(m,60,'Last 60 min')],absorption:detectAbsorption(m)};
}

// ---------------------------------------------------------------- large recent prints
export type Print={time:number;price:number;notional:number;side:'buy'|'sell'};
/** Binance aggTrades: m = buyer is the maker, so the AGGRESSOR sold. Returns the largest prints in the sample. */
export function parsePrints(rows:unknown,top=6):{prints:Print[];sampleSeconds:number;count:number}{
 if(!Array.isArray(rows))throw Error('No trades in response');
 const all=rows.map(r=>{const o=r as Record<string,unknown>;return {time:num(o.T),price:num(o.p),notional:Math.round(num(o.p)*num(o.q)),side:(o.m===true?'sell':'buy') as Print['side']};});
 const t=all.map(x=>x.time),span=t.length>1?(Math.max(...t)-Math.min(...t))/1000:0;
 return {prints:[...all].sort((a,b)=>b.notional-a.notional).slice(0,top),sampleSeconds:Math.round(span),count:all.length};
}

// ---------------------------------------------------------------- fetch + cache
export type OrderFlow={asset:Asset;symbol:string;source:string;at:string;book:Book;flow:Flow;prints:Print[];printSampleSeconds:number;notes:string[];errors:string[]};
async function get(url:string){const r=await fetch(url,{signal:AbortSignal.timeout(7000),cache:'no-store'});if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}
const BASE='https://data-api.binance.vision/api/v3';

export async function loadOrderFlow(asset:Asset):Promise<OrderFlow>{
 const symbol=SYMBOL[asset],errors:string[]=[];
 // the order book is the core of this page: if it fails, the whole load fails rather than showing a partial, misleading picture
 const [depth,kl,tr]=await Promise.allSettled([
  get(`${BASE}/depth?symbol=${symbol}&limit=5000`),get(`${BASE}/klines?symbol=${symbol}&interval=1m&limit=90`),get(`${BASE}/aggTrades?symbol=${symbol}&limit=1000`)]);
 if(depth.status!=='fulfilled')throw Error('Order book unavailable');
 const book=analyzeBook(parseLevels(depth.value.bids),parseLevels(depth.value.asks));
 let flow:Flow={minutes:[],windows:[],absorption:{state:'insufficient-data',detail:'Trade-flow data unavailable.'}};
 if(kl.status==='fulfilled'){try{flow=analyzeFlow(parseMinutes(kl.value));}catch(e){errors.push('Trade flow: '+(e instanceof Error?e.message:e));}}else errors.push('Trade flow unavailable');
 let prints:Print[]=[],printSampleSeconds=0;
 if(tr.status==='fulfilled'){try{const p=parsePrints(tr.value);prints=p.prints;printSampleSeconds=p.sampleSeconds;}catch(e){errors.push('Large prints: '+(e instanceof Error?e.message:e));}}else errors.push('Large prints unavailable');
 const notes=[
  'One exchange, one snapshot: this is the Binance spot book, not the Exness book, and it is not recorded over time.',
  `Analysed out to ±${book.rangePct}% from the mid price. Orders can be cancelled in an instant, so a wall is where size is resting now, not where price will react.`,
  'Pulled walls, iceberg orders and a time-lapse heatmap are not shown: they need the order book to be recorded continuously.',
 ];
 if(asset==='GOLD')notes.unshift('Gold here is PAXG, a token with a much thinner book than XAU/USD. Treat it as a rough guide only.');
 return {asset,symbol,source:LABEL[asset],at:new Date().toISOString(),book,flow,prints,printSampleSeconds,notes,errors};
}
const cache=new Map<Asset,{at:number;v:OrderFlow}>(),pending=new Map<Asset,Promise<OrderFlow>>();
/** Shared 5 s cache with in-flight de-duplication, so many viewers cost one upstream call per refresh. Serves stale data (≤ 60 s) if the exchange fails. */
export function orderFlow(asset:Asset):Promise<OrderFlow>{
 const hit=cache.get(asset);if(hit&&Date.now()-hit.at<5000)return Promise.resolve(hit.v);
 let p=pending.get(asset);
 if(!p){p=loadOrderFlow(asset).then(v=>{cache.set(asset,{at:Date.now(),v});return v;}).catch(e=>{if(hit&&Date.now()-hit.at<60_000)return hit.v;throw e;}).finally(()=>pending.delete(asset));pending.set(asset,p);}
 return p;
}
