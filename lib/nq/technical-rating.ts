import type {Counts,GroupRating,Indicators,Levels,Rating} from './providers/types';

/**
 * Independent technical-rating calculator following the methodology TradingView documents at
 * https://www.tradingview.com/support/solutions/43000614331-technical-ratings/ : 15 moving averages/filters and 11 oscillators, each voting
 * -1 / 0 / +1; group rating = mean of its votes; overall = mean of the two group ratings. It uses only candles passed in (authorized data)
 * and never calls TradingView.
 *
 * Where the documentation is silent, these documented assumptions apply:
 *  - "uptrend/downtrend" (Stochastic RSI, Bull Bear Power) = EMA(20) above/below EMA(50);
 *  - Ichimoku uses the current-bar (not displaced) leading spans A and B;
 *  - VWMA(20) needs real volume; Exness candles carry tick counts that this app deliberately does not treat as volume, so VWMA is then
 *    excluded (listed in `excluded`) rather than invented;
 *  - a constituent that lacks enough history is excluded and listed, never guessed.
 */
export type Candle={t:number;o:number;h:number;l:number;c:number;v:number|null};
const NA=NaN,ok=(x:number)=>Number.isFinite(x);
const first=(a:number[])=>a.findIndex(ok);

// ---------------------------------------------------------------- series helpers (NaN-aware, same length as the input)
export function sma(a:number[],n:number):number[]{
 const out=Array<number>(a.length).fill(NA),start=first(a);if(start<0)return out;
 let sum=0,cnt=0;
 for(let i=start;i<a.length;i++){
  if(!ok(a[i])){sum=0;cnt=0;continue;}
  sum+=a[i];cnt++;if(cnt>n)sum-=a[i-n];
  if(cnt>=n)out[i]=sum/n;
 }
 return out;
}
/** EMA seeded with the SMA of the first n values. */
export function ema(a:number[],n:number):number[]{
 const out=Array<number>(a.length).fill(NA),start=first(a);if(start<0||a.length-start<n)return out;
 const k=2/(n+1);let v=0;for(let i=start;i<start+n;i++)v+=a[i];v/=n;out[start+n-1]=v;
 for(let i=start+n;i<a.length;i++){v=a[i]*k+v*(1-k);out[i]=v;}
 return out;
}
/** Wilder's smoothing (RMA), seeded with the SMA of the first n values. */
export function rma(a:number[],n:number):number[]{
 const out=Array<number>(a.length).fill(NA),start=first(a);if(start<0||a.length-start<n)return out;
 let v=0;for(let i=start;i<start+n;i++)v+=a[i];v/=n;out[start+n-1]=v;
 for(let i=start+n;i<a.length;i++){v=(v*(n-1)+a[i])/n;out[i]=v;}
 return out;
}
export function wma(a:number[],n:number):number[]{
 const out=Array<number>(a.length).fill(NA),den=n*(n+1)/2;
 for(let i=n-1;i<a.length;i++){let s=0,bad=false;for(let j=0;j<n;j++){const x=a[i-n+1+j];if(!ok(x)){bad=true;break;}s+=x*(j+1);}if(!bad)out[i]=s/den;}
 return out;
}
const hull=(a:number[],n:number)=>{const h=Math.floor(n/2),r=Math.round(Math.sqrt(n));const w1=wma(a,h),w2=wma(a,n);return wma(w1.map((x,i)=>ok(x)&&ok(w2[i])?2*x-w2[i]:NA),r);};
const highest=(a:number[],n:number,i:number)=>{let m=-Infinity;for(let j=i-n+1;j<=i;j++){if(j<0||!ok(a[j]))return NA;if(a[j]>m)m=a[j];}return m;};
const lowest=(a:number[],n:number,i:number)=>{let m=Infinity;for(let j=i-n+1;j<=i;j++){if(j<0||!ok(a[j]))return NA;if(a[j]<m)m=a[j];}return m;};

export function rsi(c:number[],n=14):number[]{
 const gain=c.map((x,i)=>i?Math.max(x-c[i-1],0):NA),loss=c.map((x,i)=>i?Math.max(c[i-1]-x,0):NA);
 const g=rma(gain,n),l=rma(loss,n);
 return c.map((_,i)=>!ok(g[i])||!ok(l[i])?NA:l[i]===0?(g[i]===0?50:100):100-100/(1+g[i]/l[i]));
}
export function trueRange(h:number[],l:number[],c:number[]){return h.map((x,i)=>i?Math.max(x-l[i],Math.abs(x-c[i-1]),Math.abs(l[i]-c[i-1])):x-l[i]);}
export function atr(h:number[],l:number[],c:number[],n=14){return rma(trueRange(h,l,c),n);}
export function stochastic(h:number[],l:number[],c:number[],n=14,kSmooth=3,dSmooth=3){
 const raw=c.map((x,i)=>{const hh=highest(h,n,i),ll=lowest(l,n,i);return !ok(hh)||!ok(ll)?NA:hh===ll?50:100*(x-ll)/(hh-ll);});
 const k=sma(raw,kSmooth);return {k,d:sma(k,dSmooth)};
}
export function cci(h:number[],l:number[],c:number[],n=20){
 const tp=c.map((x,i)=>(h[i]+l[i]+x)/3),m=sma(tp,n);
 return tp.map((x,i)=>{if(!ok(m[i]))return NA;let d=0;for(let j=i-n+1;j<=i;j++)d+=Math.abs(tp[j]-m[i]);d/=n;return d===0?0:(x-m[i])/(0.015*d);});
}
export function adx(h:number[],l:number[],c:number[],n=14){
 const up=h.map((x,i)=>i?x-h[i-1]:NA),dn=l.map((x,i)=>i?l[i-1]-x:NA);
 const plus=up.map((u,i)=>!i?NA:u>dn[i]&&u>0?u:0),minus=dn.map((d,i)=>!i?NA:d>up[i]&&d>0?d:0);
 const tr=rma(trueRange(h,l,c).map((x,i)=>i?x:NA),n),p=rma(plus,n),m=rma(minus,n);
 const pdi=tr.map((t,i)=>ok(t)&&t>0&&ok(p[i])?100*p[i]/t:NA),mdi=tr.map((t,i)=>ok(t)&&t>0&&ok(m[i])?100*m[i]/t:NA);
 const dx=pdi.map((x,i)=>ok(x)&&ok(mdi[i])?(x+mdi[i]===0?0:100*Math.abs(x-mdi[i])/(x+mdi[i])):NA);
 return {adx:rma(dx,n),pdi,mdi};
}
export function macd(c:number[],fast=12,slow=26,sig=9){
 const f=ema(c,fast),s=ema(c,slow),line=c.map((_,i)=>ok(f[i])&&ok(s[i])?f[i]-s[i]:NA),signal=ema(line,sig);
 return {line,signal,hist:line.map((x,i)=>ok(x)&&ok(signal[i])?x-signal[i]:NA)};
}
export function ultimate(h:number[],l:number[],c:number[]){
 const bp=c.map((x,i)=>i?x-Math.min(l[i],c[i-1]):NA),tr=c.map((_,i)=>i?Math.max(h[i],c[i-1])-Math.min(l[i],c[i-1]):NA);
 const avg=(n:number,i:number)=>{let b=0,t=0;for(let j=i-n+1;j<=i;j++){if(j<1)return NA;b+=bp[j];t+=tr[j];}return t===0?NA:b/t;};
 return c.map((_,i)=>{const a=avg(7,i),b=avg(14,i),d=avg(28,i);return ok(a)&&ok(b)&&ok(d)?100*(4*a+2*b+d)/7:NA;});
}
export function bollinger(c:number[],n=20,k=2){
 const m=sma(c,n);
 return {mid:m,upper:c.map((_,i)=>{if(!ok(m[i]))return NA;let s=0;for(let j=i-n+1;j<=i;j++)s+=(c[j]-m[i])**2;return m[i]+k*Math.sqrt(s/n);}),lower:c.map((_,i)=>{if(!ok(m[i]))return NA;let s=0;for(let j=i-n+1;j<=i;j++)s+=(c[j]-m[i])**2;return m[i]-k*Math.sqrt(s/n);})};
}

// ---------------------------------------------------------------- rating
type Vote=-1|0|1;
/** Category thresholds documented for the group/overall score (between -1 and +1). */
export function categoryOf(score:number|null):Rating{
 if(score===null||!ok(score))return 'UNAVAILABLE';
 if(score>0.5)return 'STRONG_BUY';
 if(score>0.1)return 'BUY';
 if(score>=-0.1)return 'NEUTRAL';
 if(score>=-0.5)return 'SELL';
 return 'STRONG_SELL';
}
const vote=(buy:boolean,sell:boolean):Vote=>buy?1:sell?-1:0;
const cmp=(maValue:number,price:number):Vote=>maValue<price?1:maValue>price?-1:0;
const group=(votes:Vote[]):GroupRating=>{
 const counts:Counts={buy:votes.filter(v=>v===1).length,sell:votes.filter(v=>v===-1).length,neutral:votes.filter(v=>v===0).length};
 const score=votes.length?votes.reduce<number>((a,b)=>a+b,0)/votes.length:null;
 return {score,rating:categoryOf(score),counts};
};
const num=(x:number|undefined)=>x!==undefined&&ok(x)?x:null;

export type RatingOutput={ma:GroupRating;oscillators:GroupRating;overall:GroupRating;counts:Counts;excluded:string[];indicators:Indicators;price:number;barTime:number};
/** Rates the newest candle of an ascending series of CLOSED candles. Returns null when there are too few candles. */
export function rateCandles(candles:Candle[],minBars=60):RatingOutput|null{
 const n=candles.length;if(n<minBars)return null;
 const h=candles.map(x=>x.h),l=candles.map(x=>x.l),c=candles.map(x=>x.c),i=n-1,p=n-2,q=n-3,price=c[i];
 const excluded:string[]=[],maVotes:Vote[]=[],oscVotes:Vote[]=[];
 const addMa=(name:string,v:Vote|null,why='insufficient history')=>{if(v===null)excluded.push(`${name}: ${why}`);else maVotes.push(v);};
 const addOsc=(name:string,v:Vote|null)=>{if(v===null)excluded.push(`${name}: insufficient history`);else oscVotes.push(v);};
 const at=(a:number[],k:number)=>a[k];

 // ---- 15 moving averages / filters
 const smas:Record<number,number[]>={},emas:Record<number,number[]>={};
 for(const len of [10,20,30,50,100,200]){
  smas[len]=sma(c,len);emas[len]=ema(c,len);
  addMa(`SMA${len}`,ok(at(smas[len],i))?cmp(at(smas[len],i),price):null);
  addMa(`EMA${len}`,ok(at(emas[len],i))?cmp(at(emas[len],i),price):null);
 }
 const hma9=hull(c,9);addMa('HullMA9',ok(hma9[i])?cmp(hma9[i],price):null);
 const volOk=candles.slice(-20).every(x=>x.v!==null&&x.v>0);
 if(!volOk)excluded.push('VWMA20: no usable volume');
 else{let pv=0,vv=0;for(const x of candles.slice(-20)){pv+=x.c*(x.v as number);vv+=x.v as number;}addMa('VWMA20',cmp(pv/vv,price));}
 {
  const conv=(k:number)=>{const a=highest(h,9,k),b=lowest(l,9,k);return ok(a)&&ok(b)?(a+b)/2:NA;},base=(k:number)=>{const a=highest(h,26,k),b=lowest(l,26,k);return ok(a)&&ok(b)?(a+b)/2:NA;};
  const cv=conv(i),bs=base(i),spanA=(cv+bs)/2,hh52=highest(h,52,i),ll52=lowest(l,52,i),spanB=(hh52+ll52)/2;
  addMa('Ichimoku(9,26,52)',[cv,bs,spanA,spanB].every(ok)?vote(spanA>spanB&&bs>spanA&&cv>bs&&price>cv,spanA<spanB&&bs<spanA&&cv<bs&&price<cv):null);
 }

 // ---- 11 oscillators
 const R=rsi(c,14);
 addOsc('RSI14',ok(R[i])&&ok(R[p])?vote(R[i]<30&&R[i]>R[p],R[i]>70&&R[i]<R[p]):null);
 const st=stochastic(h,l,c,14,3,3);
 addOsc('Stoch(14,3,3)',ok(st.k[i])&&ok(st.d[i])?vote(st.k[i]<20&&st.d[i]<20&&st.k[i]>st.d[i],st.k[i]>80&&st.d[i]>80&&st.k[i]<st.d[i]):null);
 const C=cci(h,l,c,20);
 addOsc('CCI20',ok(C[i])&&ok(C[p])?vote(C[i]<-100&&C[i]>C[p],C[i]>100&&C[i]<C[p]):null);
 const A=adx(h,l,c,14);
 addOsc('ADX(14,14)',ok(A.adx[i])&&ok(A.adx[p])&&ok(A.pdi[i])&&ok(A.mdi[i])?vote(A.pdi[i]>A.mdi[i]&&A.adx[i]>20&&A.adx[i]>A.adx[p],A.pdi[i]<A.mdi[i]&&A.adx[i]>20&&A.adx[i]<A.adx[p]):null);
 const hl2=h.map((x,k)=>(x+l[k])/2),ao5=sma(hl2,5),ao34=sma(hl2,34),ao=ao5.map((x,k)=>ok(x)&&ok(ao34[k])?x-ao34[k]:NA);
 addOsc('AO',ok(ao[i])&&ok(ao[p])&&ok(ao[q])?vote(
  (ao[p]<=0&&ao[i]>0)||(ao[i]>0&&ao[p]>0&&ao[i]>ao[p]&&ao[p]<ao[q]),
  (ao[p]>=0&&ao[i]<0)||(ao[i]<0&&ao[p]<0&&ao[i]<ao[p]&&ao[p]>ao[q])):null);
 addOsc('Momentum10',i>=11?vote(c[i]-c[i-10]>c[p]-c[p-10],c[i]-c[i-10]<c[p]-c[p-10]):null);
 const M=macd(c,12,26,9);
 addOsc('MACD(12,26,9)',ok(M.line[i])&&ok(M.signal[i])?vote(M.line[i]>M.signal[i],M.line[i]<M.signal[i]):null);
 const up=ok(emas[20][i])&&ok(emas[50][i])?emas[20][i]>emas[50][i]:null; // documented trend assumption
 const srsi=stochastic(R,R,R,14,3,3); // stochastic of the RSI series (high=low=close=RSI)
 addOsc('StochRSI(3,3,14,14)',ok(srsi.k[i])&&ok(srsi.d[i])&&up!==null?vote(!up&&srsi.k[i]<20&&srsi.d[i]<20&&srsi.k[i]>srsi.d[i],up&&srsi.k[i]>80&&srsi.d[i]>80&&srsi.k[i]<srsi.d[i]):null);
 const wr=c.map((x,k)=>{const hh=highest(h,14,k),ll=lowest(l,14,k);return !ok(hh)||!ok(ll)?NA:hh===ll?-50:-100*(hh-x)/(hh-ll);});
 addOsc('Williams%R14',ok(wr[i])&&ok(wr[p])?vote(wr[i]<-80&&wr[i]>wr[p],wr[i]>-20&&wr[i]<wr[p]):null);
 const e13=ema(c,13),bull=h.map((x,k)=>x-e13[k]),bear=l.map((x,k)=>x-e13[k]);
 addOsc('BullBearPower13',ok(bull[i])&&ok(bear[i])&&ok(bear[p])&&ok(bull[p])&&up!==null?vote(up&&bear[i]<0&&bear[i]>bear[p],!up&&bull[i]>0&&bull[i]<bull[p]):null);
 const U=ultimate(h,l,c);
 addOsc('UO(7,14,28)',ok(U[i])?vote(U[i]>70,U[i]<30):null);

 const ma=group(maVotes),osc=group(oscVotes);
 const scores=[ma.score,osc.score].filter((x):x is number=>x!==null);
 const overallScore=scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null;
 const counts:Counts={buy:ma.counts.buy+osc.counts.buy,sell:ma.counts.sell+osc.counts.sell,neutral:ma.counts.neutral+osc.counts.neutral};
 const atr14=atr(h,l,c,14),bb=bollinger(c,20,2);
 const indicators:Indicators={
  rsi14:num(R[i]),macd:num(M.line[i]),macdSignal:num(M.signal[i]),macdHist:num(M.hist[i]),adx14:num(A.adx[i]),atr14:num(atr14[i]),cci20:num(C[i]),
  stochK:num(st.k[i]),stochD:num(st.d[i]),bbUpper:num(bb.upper[i]),bbMiddle:num(bb.mid[i]),bbLower:num(bb.lower[i]),
  sma20:num(smas[20][i]),sma50:num(smas[50][i]),sma100:num(smas[100][i]),ema20:num(emas[20][i]),ema50:num(emas[50][i]),ema100:num(emas[100][i]),ema200:num(emas[200][i]),
 };
 return {ma,oscillators:osc,overall:{score:overallScore,rating:categoryOf(overallScore),counts},counts,excluded,indicators,price,barTime:candles[i].t};
}

// ---------------------------------------------------------------- levels
/** Classic floor-trader pivots from the previous completed daily candle. */
export function classicPivots(d:{h:number;l:number;c:number}):NonNullable<Levels['pivots']>{
 const pp=(d.h+d.l+d.c)/3,range=d.h-d.l;
 return {pp,r1:2*pp-d.l,r2:pp+range,r3:d.h+2*(pp-d.l),s1:2*pp-d.h,s2:pp-range,s3:d.l-2*(d.h-pp),basis:'previous D1 candle (classic)'};
}
/** Nearest swing-high resistance above and swing-low support below the price (fractals, `side` bars each side). */
export function swingLevels(candles:Candle[],price:number,side=5,lookback=240,max=2):{support:number[];resistance:number[]}{
 const bars=candles.slice(-lookback),hi:number[]=[],lo:number[]=[];
 for(let i=side;i<bars.length-side;i++){
  let isH=true,isL=true;
  // ties: a swing must beat every bar on its left strictly and every bar on its right or equal it, so a plateau of equal highs yields one level
  for(let j=i-side;j<=i+side;j++){
   if(j===i)continue;
   if(j<i?bars[j].h>=bars[i].h:bars[j].h>bars[i].h)isH=false;
   if(j<i?bars[j].l<=bars[i].l:bars[j].l<bars[i].l)isL=false;
  }
  if(isH)hi.push(bars[i].h);if(isL)lo.push(bars[i].l);
 }
 const tol=price*0.0003,dedupe=(a:number[])=>a.sort((x,y)=>x-y).filter((x,k,arr)=>!k||x-arr[k-1]>tol);
 return {resistance:dedupe(hi.filter(x=>x>price)).slice(0,max),support:dedupe(lo.filter(x=>x<price)).reverse().slice(0,max)};
}

// ---------------------------------------------------------------- reading builder shared by the providers
import {TF_MS,freshness,ratingValue,unavailableReading,type ProviderId,type Reading,type Tf} from './providers/types';
/** Turns closed candles into a normalised Reading (rating, indicators, levels, freshness). Never invents values. */
export function buildReading(a:{provider:ProviderId;instrument:string;timeframe:Tf;candles:Candle[];daily:Candle[]|null;now?:number}):Reading{
 const now=a.now??Date.now(),r=rateCandles(a.candles);
 if(!r)return unavailableReading(a.provider,a.instrument,a.timeframe,`Not enough closed candles (${a.candles.length}, need 60)`,now);
 const closeTime=r.barTime+TF_MS[a.timeframe],fr=freshness(closeTime,a.timeframe,now);
 const d=a.daily&&a.daily.length?a.daily[a.daily.length-1]:null,sw=swingLevels(a.candles,r.price);
 const rating=r.overall.rating;
 return {
  provider:a.provider,instrument:a.instrument,timeframe:a.timeframe,
  rating,score:ratingValue(rating),providerRating:`calculated (TradingView methodology): ${rating}`,providerScore:r.overall.score,
  ma:r.ma,oscillators:r.oscillators,counts:r.counts,excluded:r.excluded,indicators:r.indicators,
  levels:{pivots:d?classicPivots(d):null,support:sw.support,resistance:sw.resistance},
  providerTimestamp:closeTime,fetchedAt:now,status:fr.status,lagMs:fr.lagMs,price:r.price,
 };
}
