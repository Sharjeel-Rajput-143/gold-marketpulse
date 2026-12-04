'use client';
import {useEffect,useState} from 'react';
import {AdminShell,useLoad,type Call} from '../shell';

function Rules({call}:{call:Call}){
 const {data,error,setError}=useLoad<any[]>(call,'/api/admin/rules');
 const [text,setText]=useState(''),[msg,setMsg]=useState('');
 useEffect(()=>{if(data)setText(JSON.stringify(data,null,1));},[data]);
 const run=async(fn:()=>Promise<any>,ok:(r:any)=>string)=>{try{const r=await fn();setMsg(ok(r));setError('');}catch(e){setMsg('');setError(String((e as Error).message));}};
 return <>
  {(error||msg)&&<article>{error&&<p className="warning">{error}</p>}{msg&&<p>{msg}</p>}</article>}
  <article><h2>Sentiment rules and weights</h2>
   <p>Each rule matches a headline pattern and applies a separate effect (−3…+3) to BTC and GOLD, multiplied by its weight (0–5). Hedged headlines (“could”, “may”, “?”) count at half weight; negated headlines are ignored. Invalid or unsafe patterns reject the whole save. After saving, run “Reprocess” to re-score stored news.</p>
   <textarea rows={22} spellCheck={false} value={text} onChange={e=>setText(e.target.value)}/>
   <p className="rowbtns"><button onClick={()=>run(async()=>{let rules;try{rules=JSON.parse(text);}catch{throw Error('Invalid JSON');}return call('/api/admin/rules',{method:'PUT',body:rules});},r=>`Saved ${r.count} rules.`)}>Save rules</button>
    <button onClick={()=>run(()=>call('/api/admin/sync',{method:'POST',body:{reprocess:true}}),r=>`Re-scored ${r.processed} stored headlines.`)}>Reprocess stored news</button></p></article>
 </>;
}
export default function Page(){return <AdminShell title="Analysis rules" sub="Transparent, editable rule engine" active="/admin/rules">{({call})=><Rules call={call}/>}</AdminShell>;}
