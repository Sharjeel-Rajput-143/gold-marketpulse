import type {Bar} from './types';

/** Every series has the same length as its input and is `null` until enough data exists (no fabricated warm-up values). */
export type Series=(number|null)[];
const nul=(n:number):Series=>Array(n).fill(null);

export function sma(v:number[],p:number):Series{
 const out=nul(v.length);let sum=0;
 for(let i=0;i<v.length;i++){sum+=v[i];if(i>=p)sum-=v[i-p];if(i>=p-1)out[i]=sum/p;}
 return out;
}
/** EMA seeded with the SMA of the first `p` values (the standard definition). */
export function ema(v:number[],p:number):Series{
 const out=nul(v.length);if(v.length<p)return out;
 const k=2/(p+1);let prev=v.slice(0,p).reduce((a,b)=>a+b,0)/p;out[p-1]=prev;
 for(let i=p;i<v.length;i++){prev=v[i]*k+prev*(1-k);out[i]=prev;}
 return out;
}
export function stdev(v:number[],p:number):Series{
 const m=sma(v,p),out=nul(v.length);
 for(let i=p-1;i<v.length;i++){let s=0;for(let j=i-p+1;j<=i;j++)s+=(v[j]-m[i]!)**2;out[i]=Math.sqrt(s/p);}
 return out;
}
/** Wilder RSI. */
export function rsi(c:number[],p=14):Series{
 const out=nul(c.length);if(c.length<=p)return out;
 let g=0,l=0;
 for(let i=1;i<=p;i++){const d=c[i]-c[i-1];if(d>=0)g+=d;else l-=d;}
 g/=p;l/=p;out[p]=l===0?(g===0?50:100):100-100/(1+g/l);
 for(let i=p+1;i<c.length;i++){const d=c[i]-c[i-1];g=(g*(p-1)+Math.max(d,0))/p;l=(l*(p-1)+Math.max(-d,0))/p;out[i]=l===0?(g===0?50:100):100-100/(1+g/l);}
 return out;
}
export function macd(c:number[],f=12,s=26,sig=9){
 const ef=ema(c,f),es=ema(c,s),line=nul(c.length);
 for(let i=0;i<c.length;i++)if(ef[i]!==null&&es[i]!==null)line[i]=ef[i]!-es[i]!;
 const first=line.findIndex(x=>x!==null),signal=nul(c.length),hist=nul(c.length);
 if(first>=0){const e=ema(line.slice(first) as number[],sig);for(let i=0;i<e.length;i++)signal[first+i]=e[i];}
 for(let i=0;i<c.length;i++)if(line[i]!==null&&signal[i]!==null)hist[i]=line[i]!-signal[i]!;
 return {macd:line,signal,hist};
}
export const trueRange=(b:Bar[],i:number)=>i===0?b[0].high-b[0].low:Math.max(b[i].high-b[i].low,Math.abs(b[i].high-b[i-1].close),Math.abs(b[i].low-b[i-1].close));
/** Wilder ATR. */
export function atr(b:Bar[],p=14):Series{
 const out=nul(b.length);if(b.length<=p)return out;
 let a=0;for(let i=1;i<=p;i++)a+=trueRange(b,i);a/=p;out[p]=a;
 for(let i=p+1;i<b.length;i++){a=(a*(p-1)+trueRange(b,i))/p;out[i]=a;}
 return out;
}
/** Wilder ADX with +DI / −DI. */
export function adx(b:Bar[],p=14){
 const n=b.length,adxS=nul(n),pdi=nul(n),mdi=nul(n);if(n<2*p+1)return {adx:adxS,pdi,mdi};
 let tr=0,pd=0,md=0;
 // moves below 1e-9 of the price are floating-point error, not market movement
 const clean=(x:number,ref:number)=>Math.abs(x)<1e-9*Math.max(1,Math.abs(ref))?0:x;
 const dm=(i:number)=>{const up=clean(b[i].high-b[i-1].high,b[i].high),dn=clean(b[i-1].low-b[i].low,b[i].low);return [up>dn&&up>0?up:0,dn>up&&dn>0?dn:0];};
 for(let i=1;i<=p;i++){tr+=trueRange(b,i);const [u,d]=dm(i);pd+=u;md+=d;}
 const dxs:number[]=[];
 const push=(i:number)=>{const pi=100*pd/tr,mi=100*md/tr;pdi[i]=pi;mdi[i]=mi;dxs.push(pi+mi<1e-9?0:100*Math.abs(pi-mi)/(pi+mi));};
 push(p);
 for(let i=p+1;i<n;i++){const [u,d]=dm(i);tr=tr-tr/p+trueRange(b,i);pd=pd-pd/p+u;md=md-md/p+d;push(i);}
 // dxs[k] belongs to bar index p+k
 let a=dxs.slice(0,p).reduce((x,y)=>x+y,0)/p;adxS[2*p-1]=a;
 for(let k=p;k<dxs.length;k++){a=(a*(p-1)+dxs[k])/p;adxS[p+k]=a;}
 return {adx:adxS,pdi,mdi};
}
export function bollinger(c:number[],p=20,m=2){
 const mid=sma(c,p),sd=stdev(c,p),upper=nul(c.length),lower=nul(c.length),bandwidth=nul(c.length);
 for(let i=0;i<c.length;i++)if(mid[i]!==null){upper[i]=mid[i]!+m*sd[i]!;lower[i]=mid[i]!-m*sd[i]!;bandwidth[i]=mid[i]===0?null:(upper[i]!-lower[i]!)/mid[i]!;}
 return {mid,upper,lower,bandwidth};
}
/** Donchian channel of the PRECEDING `p` candles: the current candle is excluded so a breakout candle never defines its own channel. */
export function donchian(b:Bar[],p=20){
 const upper=nul(b.length),lower=nul(b.length);
 for(let i=p;i<b.length;i++){let h=-Infinity,l=Infinity;for(let j=i-p;j<i;j++){h=Math.max(h,b[j].high);l=Math.min(l,b[j].low);}upper[i]=h;lower[i]=l;}
 return {upper,lower};
}
/** Supertrend. dir = 1 (up) or −1 (down); `line` is the active stop band. */
export function supertrend(b:Bar[],p=10,m=3){
 const a=atr(b,p),line=nul(b.length),dir:(1|-1|null)[]=Array(b.length).fill(null);
 let fu=0,fl=0,d:1|-1=1,started=false;
 for(let i=0;i<b.length;i++){
  if(a[i]===null)continue;
  const hl=(b[i].high+b[i].low)/2,bu=hl+m*a[i]!,bl=hl-m*a[i]!;
  if(!started){fu=bu;fl=bl;d=b[i].close>=hl?1:-1;started=true;}
  else{
   const pc=b[i-1].close;
   fu=bu<fu||pc>fu?bu:fu;fl=bl>fl||pc<fl?bl:fl;
   if(d===1&&b[i].close<fl)d=-1;else if(d===-1&&b[i].close>fu)d=1;
  }
  dir[i]=d;line[i]=d===1?fl:fu;
 }
 return {line,dir};
}
/**
 * Session VWAP (resets at 00:00 UTC). Returns all-null unless EVERY candle carries volume: a VWAP without volume would be a
 * fabrication, so it is refused. Note that exchange volume of a token is not volume of the OTC spot or CFD market.
 */
export function vwap(b:Bar[]):Series{
 const out=nul(b.length);if(b.some(x=>x.volume===null))return out;
 let day=-1,pv=0,v=0;
 for(let i=0;i<b.length;i++){
  const d=Math.floor(b[i].timestamp/86_400_000);if(d!==day){day=d;pv=0;v=0;}
  const tp=(b[i].high+b[i].low+b[i].close)/3;pv+=tp*b[i].volume!;v+=b[i].volume!;out[i]=v>0?pv/v:null;
 }
 return out;
}
/** Percentile rank (0–100) of s[i] within the previous `look` defined values. */
export function percentileRank(s:Series,i:number,look=100):number|null{
 const v=s[i];if(v===null||v===undefined)return null;
 const w=s.slice(Math.max(0,i-look+1),i+1).filter((x):x is number=>x!==null);if(w.length<20)return null;
 return 100*w.filter(x=>x<=v).length/w.length;
}
/** Confirmed swing points: a high/low is only reported `right` candles after it formed, so nothing repaints. */
export function swings(b:Bar[],left=2,right=2){
 const highs:{i:number;price:number}[]=[],lows:{i:number;price:number}[]=[];
 for(let i=left;i<b.length-right;i++){
  let hi=true,lo=true;
  for(let j=i-left;j<=i+right;j++){if(j===i)continue;if(b[j].high>=b[i].high)hi=false;if(b[j].low<=b[i].low)lo=false;}
  if(hi)highs.push({i,price:b[i].high});if(lo)lows.push({i,price:b[i].low});
 }
 return {highs,lows};
}
export const last=<T,>(a:T[],k=0):T|undefined=>a[a.length-1-k];

/** Slow stochastic: raw %K over `k` candles, smoothed by `smoothK`, %D = SMA(%K, d). Flat ranges (high = low) give 50, not NaN. */
export function stochastic(b:Bar[],k=5,d=3,smoothK=3){
 const raw=nul(b.length);
 for(let i=k-1;i<b.length;i++){let hh=-Infinity,ll=Infinity;for(let j=i-k+1;j<=i;j++){hh=Math.max(hh,b[j].high);ll=Math.min(ll,b[j].low);}raw[i]=hh===ll?50:100*(b[i].close-ll)/(hh-ll);}
 const first=raw.findIndex(x=>x!==null),K=nul(b.length),D=nul(b.length);
 if(first<0)return {k:K,d:D};
 const sk=sma(raw.slice(first) as number[],smoothK);for(let i=0;i<sk.length;i++)K[first+i]=sk[i];
 const f2=K.findIndex(x=>x!==null);
 if(f2>=0){const sd=sma(K.slice(f2) as number[],d);for(let i=0;i<sd.length;i++)D[f2+i]=sd[i];}
 return {k:K,d:D};
}
/** Keltner channel: EMA(close, p) ± mult × ATR(atrP). */
export function keltner(b:Bar[],p=20,atrP=20,mult=1.5){
 const mid=ema(b.map(x=>x.close),p),a=atr(b,atrP),upper=nul(b.length),lower=nul(b.length);
 for(let i=0;i<b.length;i++)if(mid[i]!==null&&a[i]!==null){upper[i]=mid[i]!+mult*a[i]!;lower[i]=mid[i]!-mult*a[i]!;}
 return {mid,upper,lower};
}
/** Simple moving average of candle volume; null until `p` candles carry a volume. */
export function volumeSma(b:Bar[],p=20):Series{
 const out=nul(b.length);
 for(let i=p-1;i<b.length;i++){let s=0,ok=true;for(let j=i-p+1;j<=i;j++){if(b[j].volume===null){ok=false;break;}s+=b[j].volume!;}if(ok)out[i]=s/p;}
 return out;
}
