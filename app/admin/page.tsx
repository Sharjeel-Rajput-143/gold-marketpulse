'use client';
import LoadingSkeleton from '../loading-skeleton';
import {AdminShell,ago,until,useLoad,type Call} from './shell';

const cls=(s:string)=>s==='healthy'?'up':['offline','blocked','degraded'].includes(s)?'down':'';
function Overview({call}:{call:Call}){
 const {data:d,error,busy,load}=useLoad<any>(call,'/api/admin');
 if(!d)return <article>{error?<p className="warning">{error}</p>:<LoadingSkeleton kind="outlook" label="Loading operations data"/>}</article>;
 const t=d.totals;
 return <>
  <article className={d.storage.mode==='memory'?'notice':''}><small>STORAGE</small><h2>{d.storage.mode==='local-json'?'Local JSON (persistent)':'In-memory (not persistent)'}</h2><p>{d.storage.note}</p>
   <details className="brief-details"><summary>Storage details</summary><p>News, calendar, providers and rules are stored per server instance. Alert history stays in the browser. No global user analytics.</p></details></article>
  <section className="three">{[['Collected news',t.news],['Upcoming events',t.upcomingEvents],['Manual events',t.manualEvents],['Healthy sources',t.activeSources],['Failed / degraded',t.failedSources],['Disabled',t.disabledSources]].map(([k,v])=><article key={String(k)}><small>{k}</small><h2>{v}</h2></article>)}</section>
  <p className="muted">Direction accuracy is available in Gold outlook. Alert history is browser-local.</p>
  <article><div className="sectionhead"><h2>Provider health</h2><button onClick={load} disabled={busy}>{busy?'Loading…':'Refresh'}</button></div>
   <div className="tablewrap"><table><thead><tr><th>Provider</th><th>Status</th><th>OK / Failed</th><th>Response</th><th>Last success</th><th>Next sync</th><th>Rate limit</th><th>Last error</th></tr></thead>
    <tbody>{d.providers.map((p:any)=><tr key={p.id}><td>{p.name}<small style={{display:'block'}}>{p.type} · every {p.intervalSec}s · prio {p.priority}</small></td>
     <td className={cls(p.status)}>{p.status}{p.stale&&p.enabled?' · stale':''}</td><td>{p.health?`${p.health.okCount} / ${p.health.failCount}`:'—'}</td><td>{p.health?.lastMs?p.health.lastMs+' ms':'—'}</td>
     <td>{ago(p.health?.lastSuccess)}</td><td>{p.enabled&&p.status!=='needs-key'?until(p.health?.nextSync):'—'}</td><td>{p.health?.rateLimit??'—'}</td><td>{p.status==='needs-key'?`${p.requiresKey} not set`:p.health?.lastError??'—'}</td></tr>)}</tbody></table></div></article>
  <p className="muted">Snapshot {d.at}</p>
 </>;
}
export default function Admin(){return <AdminShell title="Data &amp; operations" sub="Provider availability and ingestion diagnostics" active="/admin">{({call})=><Overview call={call}/>}</AdminShell>;}
