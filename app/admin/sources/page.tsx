'use client';
import {useState} from 'react';
import {AdminShell,ago,until,useLoad,type Call} from '../shell';

const blank={id:'',name:'',type:'news-rss',url:'',asset:'BOTH',intervalSec:300,priority:5,enabled:true};
function Sources({call}:{call:Call}){
 const {data,error,busy,load,setError}=useLoad<any>(call,'/api/admin');
 const [msg,setMsg]=useState(''),[form,setForm]=useState<any>(blank),[edit,setEdit]=useState<Record<string,any>>({});
 const act=async(fn:()=>Promise<any>,ok?:string)=>{try{setMsg('');const r=await fn();if(ok)setMsg(ok);return r;}catch(e){setError(String((e as Error).message));}finally{void load();}};
 const test=async(body:any)=>{try{const r=await call('/api/admin/sources',{method:'POST',body});setMsg(r.ok?`✓ Reachable: ${r.count} item(s) in ${r.ms} ms${r.rateLimit?` · ${r.rateLimit}`:''}. Sample: ${r.sample.join(' | ')||'none'}`:`✗ ${r.error} (${r.ms} ms)`);setError('');}catch(e){setError(String((e as Error).message));}};
 if(!data)return <article>{error?<p className="warning">{error}</p>:<p>Loading…</p>}</article>;
 return <>
  {(error||msg)&&<article>{error&&<p className="warning">{error}</p>}{msg&&<p>{msg}</p>}</article>}
  <article><div className="sectionhead"><h2>Data sources ({data.providers.length})</h2><div className="actions"><button onClick={()=>act(()=>call('/api/admin/sync',{method:'POST',body:{}}),'Sync of all due sources finished.')}>Sync all due</button><button onClick={load} disabled={busy}>Refresh</button></div></div>
   <p>Only official APIs, RSS feeds and explicitly permitted public endpoints. New URLs must be https and are checked against SSRF rules (no IP addresses, internal hosts or private networks). Built-in sources can be enabled/disabled and retuned but not re-pointed.</p>
   <div className="tablewrap"><table><thead><tr><th>Source</th><th>Status</th><th>Enabled</th><th>Interval (s)</th><th>Priority</th><th>Last success</th><th>Next</th><th>Actions</th></tr></thead>
    <tbody>{data.providers.map((p:any)=>{const e=edit[p.id]??{};const v=(k:string)=>e[k]??p[k];return <tr key={p.id}>
     <td>{p.name}<small style={{display:'block'}}>{p.type} · {p.asset}{p.official?' · official':''}{p.builtin?' · built-in':''}</small>{p.note&&<small style={{display:'block'}}>{p.note}</small>}{p.health?.lastError&&<small className="down" style={{display:'block'}}>{p.health.lastError}</small>}</td>
     <td className={p.status==='healthy'?'up':['offline','blocked','degraded'].includes(p.status)?'down':''}>{p.status}{p.stale&&p.enabled?' · stale':''}</td>
     <td><input type="checkbox" checked={v('enabled')} onChange={ev=>setEdit({...edit,[p.id]:{...e,enabled:ev.target.checked}})}/></td>
     <td><input type="number" className="narrow" min={30} value={v('intervalSec')} onChange={ev=>setEdit({...edit,[p.id]:{...e,intervalSec:+ev.target.value}})}/></td>
     <td><input type="number" className="narrow" min={1} max={99} value={v('priority')} onChange={ev=>setEdit({...edit,[p.id]:{...e,priority:+ev.target.value}})}/></td>
     <td>{ago(p.health?.lastSuccess)}</td><td>{p.enabled&&p.status!=='needs-key'?until(p.health?.nextSync):'—'}</td>
     <td className="rowbtns">{edit[p.id]&&<button onClick={()=>act(async()=>{await call('/api/admin/sources',{method:'PUT',body:{...p,...e}});setEdit(({[p.id]:_,...rest})=>rest);},'Saved.')}>Save</button>}
      <button onClick={()=>test({id:p.id})}>Test</button><button disabled={!p.enabled} onClick={()=>act(()=>call('/api/admin/sync',{method:'POST',body:{ids:[p.id]}}),`Synced ${p.id}.`)}>Sync</button>
      {!p.builtin&&<button onClick={()=>confirm(`Delete ${p.name}?`)&&act(()=>call('/api/admin/sources?id='+p.id,{method:'DELETE'}),'Deleted.')}>Delete</button>}</td></tr>;})}</tbody></table></div></article>
  <article><h2>Add an approved RSS / GDELT source</h2>
   <form className="grid" onSubmit={ev=>{ev.preventDefault();void act(()=>call('/api/admin/sources',{method:'PUT',body:form}).then(()=>setForm(blank)),'Source added.');}}>
    <input placeholder="id (e.g. my-feed)" value={form.id} onChange={e=>setForm({...form,id:e.target.value})}/><input placeholder="Display name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/>
    <input placeholder="https://… feed URL" value={form.url} onChange={e=>setForm({...form,url:e.target.value})} style={{gridColumn:'1/-1'}}/>
    <select value={form.type} onChange={e=>setForm({...form,type:e.target.value})}><option value="news-rss">RSS / Atom</option><option value="news-gdelt">GDELT JSON</option></select>
    <select value={form.asset} onChange={e=>setForm({...form,asset:e.target.value})}><option>BOTH</option><option>BTC</option><option>GOLD</option></select>
    <input type="number" min={60} value={form.intervalSec} onChange={e=>setForm({...form,intervalSec:+e.target.value})} title="Interval (seconds)"/><input type="number" min={1} max={99} value={form.priority} onChange={e=>setForm({...form,priority:+e.target.value})} title="Priority (1 = highest)"/>
    <button type="button" onClick={()=>test({source:form})}>Test connection</button><button>Add source</button></form></article>
 </>;
}
export default function Page(){return <AdminShell title="Data sources" sub="Enable, tune, test and add approved sources" active="/admin/sources">{({call})=><Sources call={call}/>}</AdminShell>;}
