'use client';
import {useState} from 'react';
import {AdminShell,ago,useLoad,type Call} from '../shell';

type Order={id:string;createdAt:string;updatedAt:string;name:string;contact:string;note:string;items:string[];granted:string[];priceUsd:number;amountUsd:number;status:'pending'|'approved'|'rejected'|'revoked';paid:boolean;paidAt:string|null;paymentRef:string;adminNote:string};
type Data={orders:Order[];settings:{paymentInstructions:string};priceUsd:number;storage:{mode:string}};
const usd=(n:number)=>'$'+(Number.isInteger(n)?n:n.toFixed(2));

function OrderCard({o,call,reload}:{o:Order;call:Call;reload:()=>void}){
 const [grant,setGrant]=useState<string[]>(o.items),[ref,setRef]=useState(o.paymentRef),[msg,setMsg]=useState(o.adminNote),[paid,setPaid]=useState(false),[busy,setBusy]=useState(''),[err,setErr]=useState(''),[code,setCode]=useState('');
 const act=async(action:string)=>{
  setBusy(action);setErr('');
  try{const r=await call('/api/admin/scripts',{method:'POST',body:{id:o.id,action,paymentReceived:paid,paymentRef:ref,adminNote:msg,grant}});if(r.code)setCode(r.code);reload();}
  catch(e){setErr((e as Error).message);}finally{setBusy('');}
 };
 return <article>
  <div className="sectionhead"><div><h2>{o.id} · {o.name}</h2><p><span className={'pill '+o.status}>{o.status}</span> · {o.items.length} script{o.items.length===1?'':'s'} · asked {usd(o.items.length*o.priceUsd)} · {o.paid?`paid ${usd(o.amountUsd)} (${ago(o.paidAt)})`:'not paid'} · sent {ago(o.createdAt)}</p></div></div>
  <p><b>Contact:</b> {o.contact}{o.note&&<> · <b>Note:</b> {o.note}</>}</p>
  <div className="pickgrid">{o.items.map(x=><label key={x} className="lockrow"><input type="checkbox" checked={grant.includes(x)} onChange={()=>setGrant(g=>g.includes(x)?g.filter(y=>y!==x):[...g,x])}/> <span>{x.toUpperCase()}{o.status==='approved'&&o.granted.includes(x)?' · released':''}</span></label>)}</div>
  <div className="formgrid"><label>Payment reference (your note: method, transaction id)<input value={ref} maxLength={120} onChange={e=>setRef(e.target.value)}/></label>
   <label>Message the customer will see (optional)<input value={msg} maxLength={300} onChange={e=>setMsg(e.target.value)} placeholder="e.g. Paid in full, thank you / Payment not received"/></label></div>
  <label className="lockrow"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> <span>I have received the payment for the ticked scripts ({usd(grant.length*o.priceUsd)})</span></label>
  <p className="rowbtns"><button className="copybtn" disabled={!paid||!grant.length||!!busy} onClick={()=>act('approve')}>{busy==='approve'?'Saving…':o.status==='approved'?'Update released scripts':'Approve and release'}</button>
   <button disabled={!!busy} onClick={()=>act('reject')}>Decline</button>
   <button disabled={!!busy||o.status!=='approved'} onClick={()=>act('revoke')}>Withdraw access</button>
   <button disabled={!!busy} onClick={()=>{if(confirm('Issue a new access code? The old one stops working immediately.'))void act('reset-code');}}>New access code</button></p>
  {code&&<p>New access code (send it to the customer; shown once): <code>{code}</code></p>}
  {err&&<p className="warning">{err}</p>}
 </article>;
}

function Orders({call}:{call:Call}){
 const {data,error,busy,load}=useLoad<Data>(call,'/api/admin/scripts');
 const [text,setText]=useState<string|null>(null),[saved,setSaved]=useState(''),[filter,setFilter]=useState('pending');
 if(error)return <p className="warning">{error}</p>;
 if(!data)return <p className="muted">{busy?'Loading…':''}</p>;
 const orders=data.orders.filter(o=>filter==='all'||o.status===filter),count=(s:string)=>data.orders.filter(o=>o.status===s).length;
 return <>
  {data.storage.mode!=='local-json'&&<article className="notice"><strong>Orders are not stored permanently.</strong> This site is running with in-memory storage, so every request below is lost when the server restarts, and customers lose their order. Set <code>LOCAL_JSON_WRITE=true</code> on a machine with a disk, or move storage to a database, before taking real orders. Keep your own record of every payment.</article>}
  <article><h2>Payment instructions</h2><p>Shown to customers right after they send a request. Say how to pay and how to prove it (method, account, what to quote). This site never handles money: you confirm each payment by hand. Price: <b>{usd(data.priceUsd)}</b> per script.</p>
   <textarea rows={5} maxLength={1500} value={text??data.settings.paymentInstructions} onChange={e=>setText(e.target.value)}/>
   <p className="rowbtns"><button onClick={async()=>{try{await call('/api/admin/scripts',{method:'PUT',body:{paymentInstructions:text??data.settings.paymentInstructions}});setSaved('Saved');setText(null);await load();}catch(e){setSaved(String((e as Error).message));}}}>Save instructions</button>{saved&&<span className="muted">{saved}</span>}</p></article>
  <article><div className="sectionhead"><div><h2>Script orders</h2><p>{count('pending')} waiting · {count('approved')} approved · {data.orders.length} total. Approve only after the money has reached you.</p></div>
   <div className="chiprow">{['pending','approved','rejected','revoked','all'].map(f=><button key={f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f}</button>)}<button onClick={()=>void load()}>{busy?'…':'Refresh'}</button></div></div>
   {!orders.length&&<p className="muted">No {filter==='all'?'':filter+' '}orders.</p>}</article>
  {orders.map(o=><OrderCard key={o.id+o.updatedAt} o={o} call={call} reload={()=>void load()}/>)}
 </>;
}

export default function ScriptOrders(){
 return <AdminShell title="Script orders" sub="Approve paid requests for the TradingView and Exness chart scripts" active="/admin/scripts">{({call})=><Orders call={call}/>}</AdminShell>;
}
