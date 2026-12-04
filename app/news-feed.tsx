'use client';
import LoadingSkeleton from './loading-skeleton';
import Link from 'next/link';
import {useMemo,useState} from 'react';
import type {Asset,Snapshot} from '../lib/types';
import {headlineParts,newsView,newsDirection,type NewsAsset,type NewsMode,type NewsSort} from '../lib/news-view';
import './news-feed.css';
import FeedHealth from './feed-health';
import {feedHealth} from '../lib/feed-health';

const PAGE=12;
const time=(v:string)=>new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
function age(v:string,now:number){const m=Math.max(0,Math.floor((now-Date.parse(v))/60000));return m<1?'Just now':m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':Math.floor(m/1440)+'d ago';}
const safe=(url:string)=>{try{return ['https:','http:'].includes(new URL(url).protocol);}catch{return false;}};
export default function NewsFeed({data,now,lastRefresh,error}:{data:Snapshot|null;now:number;lastRefresh:number;error:string}){
 const [asset,setAsset]=useState<NewsAsset>('GOLD'),[mode,setMode]=useState<NewsMode>('important'),[sort,setSort]=useState<NewsSort>('latest'),[query,setQuery]=useState(''),[limit,setLimit]=useState(PAGE);
 const rows=useMemo(()=>newsView(data?.news??[],{asset,mode,sort,query,now}),[data,asset,mode,sort,query,now]);
 const update=(fn:()=>void)=>{fn();setLimit(PAGE);};
 const {issues:degraded,healthy,active}=feedHealth(data?.sources??[],!!data);
 const cached=!!error||!!data&&now-Date.parse(data.at)>120_000;
 const reset=()=>{setAsset('GOLD');setMode('important');setSort('latest');setQuery('');setLimit(PAGE);};
 return <section className="nf" aria-label="Market headlines">
  <div className="nf-status"><FeedHealth sources={data?.sources??[]} available={!!data&&!cached}/><small>{lastRefresh?'Updated '+age(new Date(lastRefresh).toISOString(),now):'Awaiting update'} · PKT{data&&cached?' · Cached':''}</small>{(data||error)&&<details><summary>Feed details</summary>{data&&<p>{healthy} / {active.length} healthy sources{cached?' · Last snapshot':''}</p>}{error&&<p>Refresh failed. Showing cached headlines.</p>}{degraded.map(s=><p key={s.id}>{s.name} · {s.stale?'Stale':s.status}</p>)}<Link href="/admin/sources">Data sources ↗</Link></details>}</div>
  <div className="nf-guide"><div><strong>Scheduled economic news?</strong><small>Release times, actuals and forecasts.</small></div><Link href="/calendar">Open calendar ↗</Link></div>
  <div className="nf-controls">
   <div className="nf-switch" role="group" aria-label="Market">{([['GOLD','Gold'],['BTC','Bitcoin'],['ALL','All markets']] as const).map(([a,label])=><button type="button" key={a} aria-pressed={asset===a} onClick={()=>update(()=>setAsset(a))}>{label}</button>)}</div>
   <div className="nf-search"><input type="search" aria-label="Search news" placeholder="Search news…" value={query} onChange={e=>update(()=>setQuery(e.target.value))}/><select aria-label="Sort news" value={sort} onChange={e=>update(()=>setSort(e.target.value as NewsSort))}><option value="latest">Latest first</option><option value="impact">Highest impact</option></select></div>
   <div className="nf-switch nf-secondary" role="group" aria-label="Importance">{([['important','Market-moving'],['all','All headlines']] as const).map(([m,label])=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>update(()=>setMode(m))}>{label}</button>)}</div>
  </div>
  <div className="nf-listhead"><h2>{asset==='GOLD'?'Gold news':asset==='BTC'?'Bitcoin news':'Market news'}</h2><small>{data?rows.length+' stories':'Loading…'}</small></div>
  {!data?error?<div className="nf-empty" role="status">Unable to load news.</div>:<LoadingSkeleton kind="news" count={5} label="Loading news headlines"/>:!rows.length?<div className="nf-empty"><strong>No matching stories</strong><p>{mode==='important'?'Try all headlines to include lower-impact news.':'Try another market or search.'}</p>{mode==='important'&&<button type="button" onClick={()=>update(()=>setMode('all'))}>Show all headlines</button>} <button type="button" onClick={reset}>Reset filters</button></div>:<div className="nf-list">
   {rows.slice(0,limit).map(({news:n,related})=>{
    const parts=headlineParts(n),stale=cached||!!data.sources.find(s=>s.id===n.sourceId&&(!s.ok||s.stale));
    const assets:Asset[]=asset==='ALL'?(['GOLD','BTC'] as const).filter(a=>n.asset===a||n.asset==='BOTH'):[asset];
    return <article className="nf-story" key={n.id}>
     <div className="nf-meta"><span title={n.source}>{parts.publisher}</span><span aria-hidden>·</span><time dateTime={n.publishedAt} title={time(n.publishedAt)+' PKT'}>{age(n.publishedAt,now)}</time>{n.category!=='Other'&&<span className="nf-category">{n.category}</span>}{stale&&<span className="nf-stale">Cached</span>}</div>
     <h3>{safe(n.url)?<a href={n.url} target="_blank" rel="noreferrer">{parts.title} <span aria-hidden>↗</span></a>:parts.title}</h3>
     <div className="nf-impact"><span className={'nf-impact-label '+n.impact.toLowerCase()}>{n.impact==='HIGH'?'High impact':n.impact==='MEDIUM'?'Medium impact':'Low impact'}</span>{assets.map(a=>{
      const label=stale?'Bias unavailable':newsDirection(n,a,related);
      return label&&<span key={a} className={'nf-bias '+(label==='Potential up'?'up':label==='Potential down'?'down':'muted')}>{asset==='ALL'?(a==='GOLD'?'Gold':'BTC')+' · ':''}{label==='Potential up'?'↑ ':label==='Potential down'?'↓ ':''}{label}</span>;
     })}</div>
     <details className="nf-details"><summary>Impact details{related.length?' · '+related.length+' similar report'+(related.length===1?'':'s'):''}</summary><p>{n.explanation||'No analysis available.'}</p>{n.summary&&n.summary!==n.title&&<p>{n.summary}</p>}<small>Original: {n.title} · Feed: {n.source} · {time(n.publishedAt)} PKT</small>{n.alsoReportedBy.length>0&&<p>Also reported by: {n.alsoReportedBy.join(', ')}</p>}{related.length>0&&<ul>{related.map((r,i)=><li key={r.id+'-'+i}>{safe(r.url)?<a href={r.url} target="_blank" rel="noreferrer">{r.title} ↗</a>:r.title}</li>)}</ul>}</details>
    </article>;
   })}
  </div>}
  {rows.length>limit&&<div className="nf-more"><button type="button" onClick={()=>setLimit(v=>v+PAGE)}>Show more news</button><small>{Math.min(limit,rows.length)} of {rows.length} stories</small></div>}
  <p className="nf-note">Impact and direction are rule-based estimates, not confirmed price reactions.</p>
 </section>;
}
