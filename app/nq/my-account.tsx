'use client';
import {useCallback,useEffect,useState} from 'react';
import {positionPnl,totalPnl} from '../../lib/nq-pnl';
import {PnlCell,PnlTotal,rowTint} from './pnl';

type Pos={id:string;side:'BUY'|'SELL';lots:number;openPrice:number|null;at:string|null};
type Desk={
 account:{id:string;balance:number;equity:number;usedMargin:number;otherInstrumentPositions:number};
 positions:Pos[];pendingOrders:number;signal:{direction:string;reason:string;fresh:boolean;bid?:number|null;ask?:number|null};
 settings:{gap:number|null;stopPoints:number|null;lots:number;maxSlots:number};
};
const num=(n:number|null|undefined,d=2)=>n===null||n===undefined?'—':n.toLocaleString(undefined,{maximumFractionDigits:d});
const when=(s:string|null)=>s?new Date(s).toLocaleString([], {hour12:false}):'—';
const box:React.CSSProperties={border:'1px solid rgba(128,128,128,.35)',borderRadius:8,padding:12,margin:'12px 0'};

/**
 * "Connect your Exness account": each visitor uses their OWN Exness API credentials. They are sent once over HTTPS, checked with a read-only
 * request, and sealed into an httpOnly session cookie (browser session only; not stored on the server and not readable by page scripts).
 * The form fields are wiped right after connecting. This panel monitors the account and can close USTEC positions on demand.
 */
export default function MyAccount(){
 const [state,setState]=useState<'checking'|'out'|'in'>('checking'),[desk,setDesk]=useState<Desk|null>(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const [accountId,setAccountId]=useState(''),[apiKey,setApiKey]=useState(''),[secret,setSecret]=useState('');

 const load=useCallback(async()=>{
  try{
   const r=await fetch('/api/nq/me',{cache:'no-store'});
   if(r.status===401){setState('out');setDesk(null);return;}
   const j=await r.json();
   if(!r.ok){setState('in');setMsg((j.error??'Could not read your account')+(j.reason?` (${j.reason})`:''));return;}
   setState('in');setDesk(j);setMsg('');
  }catch{setMsg('Could not reach the server.');}
 },[]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(state!=='in')return;const t=setInterval(()=>void load(),10000);return()=>clearInterval(t);},[state,load]);

 async function connect(e:React.FormEvent){
  e.preventDefault();setBusy(true);setMsg('');
  try{
   const r=await fetch('/api/nq/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId,apiKey,secret}),cache:'no-store'});
   const j=await r.json().catch(()=>({}));
   if(!r.ok){setMsg((j.error??'Connection failed')+(j.reason?` (${j.reason})`:''));return;}
   setApiKey('');setSecret('');setAccountId('');await load();
  }catch{setMsg('Connection failed.');}finally{setBusy(false);}
 }
 async function disconnect(){await fetch('/api/nq/session',{method:'DELETE'}).catch(()=>{});setState('out');setDesk(null);setMsg('Disconnected. Your key is no longer held by this browser.');}
 async function close(id?:string){
  if(!window.confirm(id?`Close USTEC position ${id} now?`:'Close ALL open USTEC positions on your account now?'))return;
  setBusy(true);setMsg('');
  try{
   const r=await fetch('/api/nq/me',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'close',...(id?{id}:{})}),cache:'no-store'});
   const j=await r.json().catch(()=>({}));
   setMsg(r.ok?(j.closed?.length?j.closed.map((c:{id:string;status:string;errorCode?:string})=>`${c.id}: ${c.status}${c.errorCode?' / '+c.errorCode:''}`).join(' · '):'No open USTEC positions.'):(j.error??'Close failed')+(j.reason?` (${j.reason})`:''));
  }catch{setMsg('Close failed.');}finally{setBusy(false);await load();}
 }

 if(state==='checking')return <article style={box}><h2>Your Exness account</h2><p>Checking…</p></article>;
 if(state==='out')return <article style={box}><h2>Connect your Exness account</h2>
  <p>Use your own Exness Trading API key. It is checked with a read-only request, then kept for 2 hours (renewing while you stay active) in an encrypted cookie that page scripts cannot read, so a page refresh does not log you out. It is not saved on the server. Press Disconnect to end it sooner.</p>
  <form onSubmit={e=>void connect(e)} style={{display:'grid',gap:8,maxWidth:520}}>
   <input value={accountId} onChange={e=>setAccountId(e.target.value)} placeholder="Account number" inputMode="numeric" autoComplete="off" aria-label="Exness account number"/>
   <input value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder="API key" autoComplete="off" spellCheck={false} aria-label="Exness API key"/>
   <textarea value={secret} onChange={e=>setSecret(e.target.value)} placeholder="Private key (128 hex characters or PEM)" rows={3} autoComplete="off" spellCheck={false} aria-label="Exness private key" style={{fontFamily:'monospace'}}/>
   <div><button type="submit" disabled={busy||!accountId||!apiKey||!secret}>{busy?'Connecting…':'Connect'}</button></div>
  </form>
  {msg&&<p><strong>{msg}</strong></p>}
  <p><small>Monitoring, the signal and manual close work for your account. Automatic opening and flipping run only for the portal owner's own server-side account, because the server cannot trade for you after you leave.</small></p>
 </article>;
 return <article style={box}>
  <h2>Your Exness account {desk?`· ${desk.account.id}`:''}</h2>
  {desk&&<>
   <p>Equity {num(desk.account.equity)} · balance {num(desk.account.balance)} · margin used {num(desk.account.usedMargin)} · EMA 9/20 signal <strong>{desk.signal.direction}</strong>{desk.signal.fresh?'':' (not fresh)'} — {desk.signal.reason}</p>
   {desk.positions.length>0&&<PnlTotal total={totalPnl(desk.positions,desk.signal.bid,desk.signal.ask,desk.account)} unit="USC" live={desk.signal.bid!=null}/>}
   {desk.positions.length?<table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th align="left">ID</th><th align="left">Side</th><th align="left">Lots</th><th align="left">Open price</th><th align="left">Now</th><th align="left" title="Estimate from the live quote; BUY gains above its open price, SELL gains below it">P/L (est.)</th><th align="left">Opened</th><th/></tr></thead><tbody>
    {desk.positions.map(p=>{const v=positionPnl(p,desk.signal.bid,desk.signal.ask);const now=p.side==='BUY'?desk.signal.bid:desk.signal.ask;return <tr key={p.id} style={rowTint(v)}><td>{p.id}</td><td>{p.side}</td><td>{p.lots}</td><td>{num(p.openPrice)}</td><td>{num(now)}</td><PnlCell v={v}/><td>{when(p.at)}</td><td><button disabled={busy} onClick={()=>void close(p.id)}>Close</button></td></tr>;})}
   </tbody></table>:<p>No open USTEC positions.</p>}
   {desk.pendingOrders>0&&<p>{desk.pendingOrders} pending USTEC order(s) on your account.</p>}
   <p>{desk.account.otherInstrumentPositions} position(s) on other instruments are never read, changed or closed here.</p>
  </>}
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   <button disabled={busy||!desk?.positions.length} onClick={()=>void close()}>Close all USTEC</button>
   <button disabled={busy} onClick={()=>void disconnect()}>Disconnect</button>
  </div>
  {msg&&<p><strong>{msg}</strong></p>}
 </article>;
}
