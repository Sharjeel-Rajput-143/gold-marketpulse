import {createHash} from 'node:crypto';
import {classify,type Rule} from './analysis';
import type {Category,News,SourceConfig} from './types';

const sha=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,20);
const ENTITIES:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—',hellip:'…'};
/** Strips tags/entities from external text. Output is plain text only; React escapes it again on render. */
export function cleanText(v:unknown,max=400):string{
 let s=typeof v==='string'?v:typeof v==='object'&&v!==null&&'#text' in v?String((v as {'#text':unknown})['#text']):'';
 // Strip markup, decode entities, then strip again: feeds often ship HTML as escaped text (&lt;p&gt;).
 const strip=(x:string)=>x.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ');
 const decode=(x:string)=>x
  .replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(Math.min(parseInt(h,16),0x10ffff)))
  .replace(/&#(\d+);/g,(_,d)=>String.fromCodePoint(Math.min(+d,0x10ffff)))
  .replace(/&([a-z]+);/gi,(m,n)=>ENTITIES[n.toLowerCase()]??m);
 s=strip(decode(strip(s))).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
 return s.length>max?s.slice(0,max-1).trimEnd()+'…':s;
}
export const safeHttpUrl=(s:unknown)=>{try{const u=new URL(String(s).trim());return u.protocol==='https:'||u.protocol==='http:'?u.toString():'';}catch{return '';}};

const STOP=new Set('a an the of to in on for and or as at by with from is are was were be this that it its after before over into amid says say said new vs'.split(' '));
export const tokens=(title:string)=>new Set(title.toLowerCase().replace(/ - [^-]*$/,'').replace(/[^a-z0-9$%. ]/g,' ').split(/\s+/).filter(w=>w.length>1&&!STOP.has(w)));
export function similarity(a:Set<string>,b:Set<string>):number{
 if(!a.size||!b.size)return 0;
 let inter=0;for(const w of a)if(b.has(w))inter++;
 return inter/(a.size+b.size-inter);
}

export type RawItem={title:unknown;summary?:unknown;url:unknown;publishedAt:string|number|Date|undefined};
export function normalize(raw:RawItem,src:SourceConfig,rules:Rule[],now=Date.now()):News|null{
 const title=cleanText(raw.title,300),url=safeHttpUrl(raw.url),ts=raw.publishedAt===undefined?NaN:new Date(raw.publishedAt).getTime();
 if(!title||!url||!Number.isFinite(ts))return null;
 // Feeds with a date in the future (clock skew) are clamped rather than trusted.
 const published=Math.min(ts,now);
 const summary=cleanText(raw.summary,280);
 const c=classify({title,summary,sourceAsset:src.asset,official:src.official,sourceCategory:src.id.startsWith('fed')?'Monetary policy':src.id.startsWith('sec')?'Regulation':undefined as Category|undefined},rules);
 return {id:sha(url),title,summary:summary===title?'':summary,url,publishedAt:new Date(published).toISOString(),collectedAt:new Date(now).toISOString(),source:src.name,sourceId:src.id,...c,clusterId:'',alsoReportedBy:[]};
}

const WINDOW_MS=48*3600000,THRESHOLD=0.6;
/**
 * Merges new items into the stored list. Exact duplicates (same URL) are dropped; different outlets reporting the same
 * story (token similarity ≥ 0.6 within 48h) are grouped into one cluster whose primary item is the highest-priority source
 * (earliest report breaks ties). Returns items sorted newest-first with cluster metadata rebuilt.
 */
export function mergeNews(existing:News[],incoming:News[],priority:Record<string,number>,max=500):News[]{
 const byId=new Map<string,News>();
 for(const n of existing)byId.set(n.id,n);
 for(const n of incoming){const old=byId.get(n.id);byId.set(n.id,old?{...n,collectedAt:old.collectedAt}:n);}
 const all=[...byId.values()].sort((a,b)=>a.publishedAt.localeCompare(b.publishedAt));
 const clusters:{primary:News;tok:Set<string>;members:News[]}[]=[];
 for(const n of all){
  const tok=tokens(n.title),t=Date.parse(n.publishedAt);
  const hit=clusters.find(c=>Math.abs(Date.parse(c.primary.publishedAt)-t)<WINDOW_MS&&c.members.every(m=>m.source!==n.source||m.id===n.id)&&similarity(c.tok,tok)>=THRESHOLD);
  if(hit){hit.members.push(n);if((priority[n.sourceId]??99)<(priority[hit.primary.sourceId]??99))hit.primary=n;}
  else clusters.push({primary:n,tok,members:[n]});
 }
 const out:News[]=[];
 for(const c of clusters){
  const clusterId=sha(c.primary.id);
  const others=[...new Set(c.members.filter(m=>m.id!==c.primary.id).map(m=>m.source).filter(s=>s!==c.primary.source))];
  // Non-primary members stay in the list (so they are not re-ingested) but share the clusterId and are hidden by the UI.
  for(const m of c.members)out.push({...m,clusterId,alsoReportedBy:m.id===c.primary.id?others:[]});
 }
 return out.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).slice(0,max);
}
/** Items to display: one per cluster (the primary). */
export function primaries(news:News[]):News[]{
 const best=new Map<string,News>();
 for(const n of news){const cur=best.get(n.clusterId);if(!cur||n.alsoReportedBy.length>cur.alsoReportedBy.length)best.set(n.clusterId,n);}
 return news.filter(n=>best.get(n.clusterId)===n);
}
