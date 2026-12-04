'use client';
import {useMemo,useState} from 'react';
import {KIND_OPTIONS,DIR_LABEL,type AlertKind} from '../lib/alertinfo';
import {alertGroups,filterGroups,type SavedAlert,type AlertGroup} from '../lib/alert-view';
import LoadingSkeleton from './loading-skeleton';
import ToolbarIcon from './toolbar-icon';
const LIMIT=8;
const date=(v:string)=>new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const day=(v:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(v);
const age=(v:string,now:number)=>{const m=Math.max(0,Math.floor((now-Date.parse(v))/60000));return m===0?'Just now':m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':Math.floor(m/1440)+'d ago';};
const assetName=(a:string)=>a==='BTC'?'Bitcoin':a==='GOLD'?'Gold':a;
function Glyph({kind}:{kind:AlertKind}){
 return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{kind==='news'?<><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h8M8 12h8m-8 4h5"/></>:kind==='event'?<><rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16m-12 4h3"/></>:kind==='outlook'?<><path d="M4 17l6-6 4 4 6-8m-6 0h6v6"/></>:kind==='strategy'?<><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="m12 12 8-8"/></>:kind==='trade'?<><rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4h6v3M4 12h16"/></>:<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 13h4"/>}</svg>;
}
function AlertRow({group,now}:{group:AlertGroup;now:number}){
 const {alert:a,info:i,records}=group,tone=i.direction==='UP'?'up':i.direction==='DOWN'?'down':i.direction==='MIXED'?'warn':'muted';
 return <li className={'af-row af-'+i.kind}><span className={'af-icon af-tone-'+tone}><Glyph kind={i.kind}/></span><div className="af-main"><div className="af-meta"><span className="af-kind">{i.kindLabel}</span>{i.asset&&<span className="af-asset">{assetName(i.asset)}</span>}{records.length>1&&<span className="af-repeat">{records.length} occurrences</span>}</div><h3>{i.text}</h3><div className="af-sub">{i.direction&&<span className={'af-direction '+tone}>{DIR_LABEL[i.direction]}</span>}{i.window&&<span className="af-window">{i.kind==='event'?i.window:'At alert: '+i.window}</span>}</div>{records.length>1&&<details className="af-history"><summary>Occurrence history</summary><ul>{records.map(r=><li key={r.id}><time dateTime={r.at}>{date(r.at)} PKT</time><span>{r.title}</span></li>)}</ul></details>}</div><div className="af-time"><time dateTime={a.at} title={date(a.at)+' PKT'}>{age(a.at,now)}</time><small>{date(a.at)}</small></div></li>;
}
export default function AlertsFeed({alerts,onClear,now,compact=false,onMore,ready=true}:{alerts:SavedAlert[];onClear:()=>void;now:number;compact?:boolean;onMore?:()=>void;ready?:boolean}){
 const [kind,setKind]=useState('ALL'),[asset,setAsset]=useState('ALL'),[query,setQuery]=useState(''),[limit,setLimit]=useState(compact?4:LIMIT);
 const groups=useMemo(()=>alertGroups(alerts),[alerts]);
 const rows=useMemo(()=>filterGroups(groups,kind,asset,query),[groups,kind,asset,query]);
 const today=day(now),count=rows.reduce((n,g)=>n+g.records.length,0),todayCount=alerts.filter(a=>day(Date.parse(a.at))===today).length;
 const counts=useMemo(()=>Object.fromEntries(['ALL',...KIND_OPTIONS.map(x=>x[0]),'other'].map(k=>[k,groups.filter(g=>k==='ALL'||g.info.kind===k).length])),[groups]);
 const reset=()=>{setKind('ALL');setAsset('ALL');setQuery('');setLimit(LIMIT);};
 return <article className={'af-panel'+(compact?' af-compact':'')} id="alerts">
 <div className="af-header"><div><h2>{compact?'Recent alerts':'Alert history'} <span className="af-count">{alerts.length}</span></h2>{!compact&&<p>Saved on this device · Historical, indicative bias</p>}</div>{!compact&&<button className="af-clear" onClick={onClear} disabled={!ready||!alerts.length}>Clear history</button>}</div>
 {!compact&&ready&&<><div className="af-stats"><div><small>Saved alerts</small><strong>{alerts.length}</strong></div><div><small>Today · PKT</small><strong>{todayCount}</strong></div><div><small>Grouped entries</small><strong>{groups.length}</strong></div></div><div className="af-tabs" role="group" aria-label="Alert category">{([['ALL','All alerts'],...KIND_OPTIONS,...(counts.other?[['other','Other']]:[])]).map(([k,label])=><button key={k} type="button" aria-pressed={kind===k} onClick={()=>{setKind(k);setLimit(LIMIT)}}>{label}<span>{counts[k]??0}</span></button>)}</div><div className="af-filters"><label><span>Search alerts</span><input value={query} placeholder="Search headlines or signals…" onChange={e=>{setQuery(e.target.value);setLimit(LIMIT)}}/></label><label><span>Market</span><select value={asset} onChange={e=>{setAsset(e.target.value);setLimit(LIMIT)}}><option value="ALL">All markets</option><option value="GOLD">Gold</option><option value="BTC">Bitcoin</option></select></label>{(kind!=='ALL'||asset!=='ALL'||query)&&<button onClick={reset}>Reset</button>}</div></>}
 {!ready?<LoadingSkeleton kind="news" count={3} label="Loading alert history"/>:!rows.length?<div className="af-empty"><ToolbarIcon name="bell"/><strong>{alerts.length?'No matching alerts':'No alerts yet'}</strong><p>{alerts.length?'Try a different filter or search.':'Market changes and event reminders will appear here.'}</p>{alerts.length>0&&<button onClick={reset}>Reset filters</button>}</div>:<><ul className="af-list">{rows.slice(0,limit).map(g=><AlertRow key={g.alert.id} group={g} now={now}/>)}</ul>{!compact&&<div className="af-pagination"><small>Showing {Math.min(limit,rows.length)} of {rows.length} entries · {count} saved alerts</small>{rows.length>limit&&<button onClick={()=>setLimit(l=>l+LIMIT)}>Show {Math.min(LIMIT,rows.length-limit)} more</button>}</div>}</>}
 {compact&&<div className="af-pagination"><button onClick={onMore}>View all alerts →</button></div>}</article>;
}
