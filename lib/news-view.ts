import type {News,Asset} from './types';
export type NewsAsset=Asset|'ALL';
export type NewsMode='important'|'all';
export type NewsSort='latest'|'impact';
const rank={HIGH:3,MEDIUM:2,LOW:1};
export function headlineParts(n:News){
 const title=n.title.trim(),i=title.lastIndexOf(' - '),suffix=i>=0?title.slice(i+3).trim():'';
 // Google RSS commonly appends a publisher. Retain original title in details.
 if(/^Google News/i.test(n.source)&&i>20&&suffix.length>=2&&suffix.length<=65&&!/[?!;:]/.test(suffix))return {title:title.slice(0,i).trim(),publisher:suffix};
 return {title,publisher:n.source};
}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
export function newsView(items:News[],opts:{asset:NewsAsset;mode:NewsMode;sort:NewsSort;query:string;now:number}){
 const q=opts.query.trim().toLowerCase();
 const matched=items.filter(n=>(opts.asset==='ALL'||n.asset===opts.asset||n.asset==='BOTH')&&(opts.mode==='all'||n.impact!=='LOW')&&Number.isFinite(Date.parse(n.publishedAt))&&Date.parse(n.publishedAt)<=opts.now+60_000&&(!q||[n.title,n.source,n.category].some(x=>x.toLowerCase().includes(q))))
 .sort((a,b)=>(opts.sort==='impact'?rank[b.impact]-rank[a.impact]:0)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 const seen=new Map<string,number>(),rows:{news:News;related:News[]}[]=[];
 for(const n of matched){
  const title=normalize(headlineParts(n).title);
  const keys=['id:'+n.id,...(n.clusterId?['cluster:'+n.clusterId]:[]),...(title.length>=24?['title:'+n.publishedAt.slice(0,10)+':'+title]:[])];
  const found=keys.map(k=>seen.get(k)).find(i=>i!==undefined);
  if(found!==undefined){rows[found].related.push(n);for(const k of keys)if(!seen.has(k))seen.set(k,found);continue;}
  const index=rows.length;rows.push({news:n,related:[]});for(const k of keys)seen.set(k,index);
 }
 return rows;
}
export function newsDirection(n:News,asset:Asset,related:News[]=[]){
 if(n.asset!==asset&&n.asset!=='BOTH')return null;
 const directions=[n,...related].filter(x=>x.asset===asset||x.asset==='BOTH').map(x=>x.sentiment?.[asset]?.direction);
 if(directions.includes('BULLISH')&&directions.includes('BEARISH'))return 'Mixed bias';
 const dir=directions[0];
 return dir==='BULLISH'?'Potential up':dir==='BEARISH'?'Potential down':'No clear bias';
}
