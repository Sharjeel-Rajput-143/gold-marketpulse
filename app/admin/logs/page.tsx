'use client';
import {useState} from 'react';
import {AdminShell,useLoad,type Call} from '../shell';

function Logs({call}:{call:Call}){
 const {data,error,busy,load}=useLoad<any>(call,'/api/admin');
 const [level,setLevel]=useState('all');
 const logs=(data?.logs??[]).filter((l:any)=>level==='all'||l.level===level);
 return <article><div className="sectionhead"><h2>Application & provider logs</h2><div className="actions"><select value={level} onChange={e=>setLevel(e.target.value)}><option value="all">All levels</option><option>error</option><option>warn</option><option>info</option></select><button onClick={load} disabled={busy}>Refresh</button></div></div>
  {error&&<p className="warning">{error}</p>}<p>Most recent 100 entries (retention cap: 500). Provider failures and recoveries are recorded here.</p>
  <div className="tablewrap"><table><thead><tr><th>Time (UTC)</th><th>Level</th><th>Source</th><th>Message</th></tr></thead><tbody>{logs.map((l:any,i:number)=><tr key={i}><td className="nowrap">{l.t.replace('T',' ').slice(0,19)}</td><td className={l.level==='error'?'down':l.level==='info'?'up':''}>{l.level}</td><td>{l.source}</td><td>{l.msg}</td></tr>)}{!logs.length&&<tr><td colSpan={4}>No log entries.</td></tr>}</tbody></table></div></article>;
}
export default function Page(){return <AdminShell title="Logs" sub="Provider failures, recoveries and admin actions" active="/admin/logs">{({call})=><Logs call={call}/>}</AdminShell>;}
