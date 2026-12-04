'use client';
import {useState} from 'react';
import {AdminShell,useLoad,type Call} from '../shell';

const PKT=(iso:string)=>new Date(iso).toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
const blank={title:'',when:'',precision:'datetime',impact:'HIGH',previous:'',forecast:'',actual:'',url:'',status:'upcoming',verification:'manual-verified'};
function Events({call}:{call:Call}){
 const {data,error,load,setError}=useLoad<any[]>(call,'/api/admin/events');
 const [form,setForm]=useState<any>(blank),[msg,setMsg]=useState(''),[json,setJson]=useState('');
 const run=async(fn:()=>Promise<any>,ok:string)=>{try{await fn();setMsg(ok);setError('');}catch(e){setError(String((e as Error).message));}finally{void load();}};
 const toBody=(f:any)=>({...f,time:new Date(f.when.length===10?f.when+'T00:00:00Z':f.when+'+05:00').toISOString(),timePrecision:f.precision});
 return <>
  {(error||msg)&&<article>{error&&<p className="warning">{error}</p>}{msg&&<p>{msg}</p>}</article>}
  <article><h2>Add / update a verified event</h2>
   <p>Only enter events you have verified on an official source. Leave previous / forecast / actual blank when unknown; they are stored as null and shown as “—”. Times are entered in <b>PKT</b> and stored in UTC.</p>
   <form className="grid" onSubmit={ev=>{ev.preventDefault();void run(()=>call('/api/admin/events',{method:'PUT',body:toBody(form)}).then(()=>setForm(blank)),'Saved.');}}>
    <input placeholder="Title (e.g. Consumer Price Index, November)" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} style={{gridColumn:'1/-1'}}/>
    <select value={form.precision} onChange={e=>setForm({...form,precision:e.target.value,when:''})}><option value="datetime">Date + time (PKT)</option><option value="date">Date only</option></select>
    {form.precision==='date'?<input type="date" value={form.when} onChange={e=>setForm({...form,when:e.target.value})}/>:<input type="datetime-local" value={form.when} onChange={e=>setForm({...form,when:e.target.value})}/>}
    <select value={form.impact} onChange={e=>setForm({...form,impact:e.target.value})}><option>HIGH</option><option>MEDIUM</option><option>LOW</option></select>
    <select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>upcoming</option><option>released</option><option>postponed</option><option>cancelled</option></select>
    <input placeholder="Previous" value={form.previous} onChange={e=>setForm({...form,previous:e.target.value})}/><input placeholder="Forecast" value={form.forecast} onChange={e=>setForm({...form,forecast:e.target.value})}/><input placeholder="Actual" value={form.actual} onChange={e=>setForm({...form,actual:e.target.value})}/>
    <input placeholder="Official source URL (https)" value={form.url} onChange={e=>setForm({...form,url:e.target.value})} style={{gridColumn:'1/-1'}}/>
    <select value={form.verification} onChange={e=>setForm({...form,verification:e.target.value})}><option value="manual-verified">Verified by me</option><option value="unverified">Unverified</option></select><button>Save event</button></form></article>
  <article><div className="sectionhead"><h2>Manual events ({data?.length??0})</h2><button onClick={()=>{const blob=new Blob([JSON.stringify(data??[],null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='economic-events.json';a.click();URL.revokeObjectURL(a.href);}}>Export JSON</button></div>
   <div className="tablewrap"><table><thead><tr><th>When (PKT)</th><th>Event</th><th>Impact</th><th>Prev / Fcst / Actual</th><th>Status</th><th/></tr></thead>
    <tbody>{(data??[]).map(e=><tr key={e.id}><td>{e.timePrecision==='date'?e.time.slice(0,10):PKT(e.time)}</td><td>{e.title}<small style={{display:'block'}}>{e.verification}</small></td><td>{e.impact}</td><td>{e.previous??'—'} / {e.forecast??'—'} / {e.actual??'—'}</td><td>{e.status}</td>
     <td><button onClick={()=>confirm('Delete this event?')&&run(()=>call('/api/admin/events?id='+e.id,{method:'DELETE'}),'Deleted.')}>Delete</button></td></tr>)}
     {!data?.length&&<tr><td colSpan={6}>No manual events. Official providers still populate the calendar.</td></tr>}</tbody></table></div></article>
  <article><h2>Import JSON</h2><p>Paste an array of event objects (same fields as the form; times in ISO UTC). The whole import is rejected if any record is invalid.</p>
   <textarea rows={6} value={json} onChange={e=>setJson(e.target.value)} placeholder='[{"title":"Consumer Price Index","time":"2026-12-10T13:30:00Z","impact":"HIGH","url":"https://www.bls.gov/schedule/news_release/cpi.htm"}]'/>
   <p><button onClick={()=>run(async()=>{let events;try{events=JSON.parse(json);}catch{throw Error('Invalid JSON');}await call('/api/admin/events',{method:'POST',body:{events}});setJson('');},'Imported.')}>Import (merge)</button></p></article>
 </>;
}
export default function Page(){return <AdminShell title="Economic calendar records" sub="Verified fallback events merged with official provider data" active="/admin/events">{({call})=><Events call={call}/>}</AdminShell>;}
