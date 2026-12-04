'use client';
import {useState} from 'react';
import {AdminShell,useLoad,type Call} from '../shell';

const VERIF:Record<string,string>={'verified-port':'Verified port','needs-source':'Needs original source','not-implemented':'Not built yet',archived:'Archived'};
const WEIGHT_LABEL:Record<string,string>={higherTimeframeTrend:'Higher-timeframe trend',marketStructure:'Market structure',familyAgreement:'Strategy-family agreement',momentum:'Momentum',news:'News & macro'};

/** Data availability, M1-vs-M3 comparison and signal export for the MarketPulse strategies. */
function Extras({call}:{call:Call}){
 const [data,setData]=useState<any>(null),[cmp,setCmp]=useState<any>(null),[asset,setAsset]=useState('BTC'),[busy,setBusy]=useState(''),[err,setErr]=useState('');
 const go=async(k:string,fn:()=>Promise<void>)=>{setBusy(k);try{await fn();setErr('');}catch(e){setErr(String((e as Error).message));}finally{setBusy('');}};
 const save=(name:string,json:unknown)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(json,null,1)],{type:'application/json'}));a.download=name;a.click();URL.revokeObjectURL(a.href);};
 return <>
  <article><h2>Data availability</h2><p>Candles each strategy can use right now. A strategy whose timeframe is missing or stale switches itself off instead of guessing.</p>
   <p className="rowbtns"><button disabled={busy==='data'} onClick={()=>go('data',async()=>setData(await call('/api/admin/strategies/data')))}>{busy==='data'?'Checking…':'Check data'}</button></p>
   {err&&<p className="warning">{err}</p>}
   {data&&<div className="tablewrap"><table className="compact"><thead><tr><th>Asset</th><th>TF</th><th>Candles</th><th>Newest completed (UTC)</th><th>Source</th><th>Volume</th><th>Status</th></tr></thead><tbody>{data.rows.map((r:any)=><tr key={r.asset+r.tf}><td>{r.asset}</td><td>{r.tf}</td><td className="num">{r.candles}</td><td className="nowrap">{r.newest?new Date(r.newest).toISOString().replace('T',' ').slice(0,16):'—'}</td><td>{r.source??'—'}</td><td>{r.volume??'—'}</td><td>{r.error?`error: ${r.error}`:r.status}</td></tr>)}</tbody></table></div>}</article>
  <article><h2>M1 vs M3: does aggregating help?</h2><p>Compares only methodologically similar pairs on the loaded candles, cost-adjusted with a simulated cost. It never assumes M3 is better, and it withholds a verdict below 30 closed trades each.</p>
   <p className="rowbtns"><select value={asset} onChange={e=>setAsset(e.target.value)}><option>BTC</option><option>GOLD</option></select><button disabled={busy==='cmp'} onClick={()=>go('cmp',async()=>setCmp(await call(`/api/admin/strategies/compare?asset=${asset}`)))}>{busy==='cmp'?'Comparing…':'Compare'}</button></p>
   {cmp?.pairs?.map((p:any)=><div key={p.method}><h3>{p.method}</h3><div className="tablewrap"><table className="compact"><thead><tr><th/><th>Closed</th><th>Win rate</th><th>Net expectancy R</th><th>Profit factor</th><th>Max DD R</th></tr></thead><tbody>{[['M1',p.m1],['M3',p.m3]].map(([k,b]:any)=><tr key={k}><td>{k}</td><td className="num">{b?.overall.closed??'—'}</td><td className="num">{b?.overall.winRate===null?'withheld':b?.overall.winRate!==undefined?`${b.overall.winRate}%`:'—'}</td><td className="num">{b?.overall.netExpectancy??'—'}</td><td className="num">{b?.overall.profitFactor??'—'}</td><td className="num">{b?.overall.maxDrawdownR??'—'}</td></tr>)}</tbody></table></div><p><b>{p.verdict}</b></p></div>)}</article>
  <article><h2>Export signals</h2><p>Downloads the recorded paper-trading signals (strategy, version, parameters, entry/stop/target, outcome) as JSON.</p>
   <p className="rowbtns"><button disabled={busy==='exp'} onClick={()=>go('exp',async()=>save(`marketpulse-signals-${new Date().toISOString().slice(0,10)}.json`,await call('/api/admin/strategies/export')))}>Download signals</button></p></article>
 </>;
}
function Strategies({call}:{call:Call}){
 const {data,error,load,setError}=useLoad<any>(call,'/api/admin/strategies');
 const [msg,setMsg]=useState(''),[edit,setEdit]=useState<Record<string,Record<string,number>>>({}),[w,setW]=useState<Record<string,number>|null>(null);
 const run=async(fn:()=>Promise<unknown>,ok:string)=>{try{await fn();setMsg(ok);setError('');}catch(e){setMsg('');setError(String((e as Error).message));}finally{void load();}};
 if(!data)return <article>{error?<p className="warning">{error}</p>:<p>Loading…</p>}</article>;
 const weights=w??data.weights,sum=Object.values(weights as Record<string,number>).reduce((a,b)=>a+b,0);
 return <>
  {(error||msg)&&<article>{error&&<p className="warning">{error}</p>}{msg&&<p>{msg}</p>}</article>}
  <article className={data.storage.mode==='memory'?'notice':''}><small>STORAGE</small><h2>{data.storage.mode==='local-json'?'Local JSON (persistent)':'In-memory (not persistent)'}</h2><p>{data.storage.note}</p>
   <p>Strategy configuration uses validated numeric parameters only. No scripts are ever executed, and original private Indie/Pine source is never exposed.</p></article>
  <article><h2>Strategies ({data.strategies.length})</h2>
   <div className="tablewrap"><table><thead><tr><th>Strategy</th><th>Validation</th><th>Enabled</th><th>Parameters</th><th>Paper results</th><th/></tr></thead><tbody>{data.strategies.map((s:any)=>{
    const e=edit[s.id]??{},dirty=Object.keys(e).length>0;
    return <tr key={s.id}><td>{s.name}<small style={{display:'block'}}>{s.platform} · {s.family} · {s.assets.join('/')} · {s.timeframes.join(', ')}</small>{!s.runnable&&<small style={{display:'block'}}>{s.sourceNote}</small>}</td>
     <td>{s.verification==='proposed'?'':(VERIF[s.verification]??s.verification)}</td>
     <td><input type="checkbox" checked={s.enabled} disabled={!s.runnable} title={s.runnable?'':'Cannot be enabled until the original source / implementation exists'} onChange={ev=>run(()=>call('/api/admin/strategies',{method:'PUT',body:{id:s.id,enabled:ev.target.checked}}),`${s.name}: ${ev.target.checked?'enabled':'disabled'}.`)}/></td>
     <td>{Object.keys(s.defaults).length?<div className="grid">{Object.entries(s.params as Record<string,number>).map(([k,v])=><label key={k}><small>{k} {s.bounds[k]?`(${s.bounds[k][0]}–${s.bounds[k][1]})`:''}</small><input type="number" step="any" className="narrow" value={e[k]??v} onChange={ev=>setEdit({...edit,[s.id]:{...e,[k]:+ev.target.value}})}/></label>)}</div>:<span className="muted">none</span>}</td>
     <td>{s.stats.closed} closed · {s.stats.winRate!==null?`${s.stats.winRate}% win (n=${s.stats.closed})`:'win rate withheld'}<small style={{display:'block'}}>{s.stats.open} open · {s.stats.expired} expired</small></td>
     <td className="rowbtns">{dirty&&<button onClick={()=>run(()=>call('/api/admin/strategies',{method:'PUT',body:{id:s.id,params:e}}).then(()=>setEdit(({[s.id]:_,...r})=>r)),`${s.name}: parameters saved (new version).`)}>Save</button>}</td></tr>;})}</tbody></table></div></article>
  <article><h2>Consensus weights</h2><p>Defaults come from the specification and are not validated against data. They must add up to 1 (now {sum.toFixed(2)}).</p>
   <div className="grid">{Object.entries(weights as Record<string,number>).map(([k,v])=><label key={k}><small>{WEIGHT_LABEL[k]??k}</small><input type="number" step="0.05" min={0} max={1} value={v} onChange={ev=>setW({...weights,[k]:+ev.target.value})}/></label>)}</div>
   <p className="rowbtns"><button disabled={!w||Math.abs(sum-1)>0.001} onClick={()=>run(()=>call('/api/admin/strategies',{method:'PUT',body:{weights:w}}).then(()=>setW(null)),'Weights saved.')}>Save weights</button><button onClick={()=>setW({...data.defaultWeights})}>Reset to defaults</button></p></article>
  <article><h2>Version history</h2><div className="tablewrap"><table className="compact"><thead><tr><th>When (UTC)</th><th>Strategy</th><th>Rev</th><th>Change</th><th>Enabled</th><th>Parameters</th></tr></thead><tbody>{data.versions.map((v:any,i:number)=><tr key={i}><td className="nowrap">{v.at.replace('T',' ').slice(0,19)}</td><td>{v.strategyId}</td><td>{v.revision}</td><td>{v.change}</td><td>{String(v.enabled)}</td><td>{JSON.stringify(v.params)}</td></tr>)}{!data.versions.length&&<tr><td colSpan={6}>No changes yet. Every change creates an entry, and the revision is included in each recorded signal.</td></tr>}</tbody></table></div></article>
  <Extras call={call}/>
  <p className="muted">Strategy engine and provider errors are in the general <a href="/admin">Operations</a> Logs page. Not built: a separate per-strategy log viewer and strategy import (arbitrary scripts are never executed).</p>
 </>;
}
export default function Page(){return <AdminShell title="Strategy administration" sub="Enable, tune and version strategies" active="/admin/strategies">{({call})=><Strategies call={call}/>}</AdminShell>;}
