import {NextResponse} from 'next/server';
export const dynamic='force-dynamic';
const symbols={GOLD:'GC=F',BTC:'BTC-USD',NASDAQ:'NQ=F',XAG:'SI=F'} as const;
type Asset=keyof typeof symbols;
type Bar={t:number;c:number};
async function load(symbol:string):Promise<Bar[]>{
 const r=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=5m&range=5d',{next:{revalidate:120},signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error();
 const j=await r.json(),v=j.chart.result[0],q=v.indicators.quote[0],now=Date.now();
 return v.timestamp.map((t:number,i:number)=>({t:t*1000,c:q.close[i]})).filter((b:Bar)=>Number.isFinite(b.t)&&Number.isFinite(b.c)&&b.c>0&&b.t+300000<=now).sort((a:Bar,b:Bar)=>a.t-b.t);
}
function returns(b:Bar[]){const m=new Map<number,number>();for(let i=1;i<b.length;i++)if(b[i].t-b[i-1].t===300000)m.set(b[i].t,Math.log(b[i].c/b[i-1].c));return m;}
function corr(a:Bar[],b:Bar[]){const x=returns(a),y=returns(b),pairs=[...x].filter(([t])=>y.has(t)).slice(-288).map(([t,v])=>[v,y.get(t)!]);const n=pairs.length;if(n<60)return {r:null,n};const mx=pairs.reduce((s,p)=>s+p[0],0)/n,my=pairs.reduce((s,p)=>s+p[1],0)/n;let xx=0,yy=0,xy=0;for(const [u,v] of pairs){xx+=(u-mx)**2;yy+=(v-my)**2;xy+=(u-mx)*(v-my);}return {r:xx>0&&yy>0?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null,n};}
function momentum(b:Bar[],minutes:number){const last=b[b.length-1];if(!last||Date.now()-last.t>900000)return null;const prev=b.find(x=>x.t===last.t-minutes*60000);return prev?100*(last.c/prev.c-1):null;}
export async function GET(req:Request){const asset=new URL(req.url).searchParams.get('asset') as Asset;if(!Object.prototype.hasOwnProperty.call(symbols,asset))return NextResponse.json({error:'Unsupported asset'},{status:400});const keys=Object.keys(symbols) as Asset[];const rows=await Promise.all(keys.map(async k=>{try{return await load(symbols[k]);}catch{return [] as Bar[];}}));const base=rows[keys.indexOf(asset)];return NextResponse.json({source:'Yahoo Finance: GC=F, BTC-USD, NQ=F, SI=F (reference, not Exness)',at:base[base.length-1]?.t??null,momentum:[5,15,30,60,240].map(m=>({minutes:m,pct:momentum(base,m)})),pairs:keys.filter(k=>k!==asset).map(k=>{const other=rows[keys.indexOf(k)],a=base[base.length-1]?.t,b=other[other.length-1]?.t;return {asset:k,...corr(base,other),stale:!a||!b||Date.now()-Math.min(a,b)>900000};})});}
