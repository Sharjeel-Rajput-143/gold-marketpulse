'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import PriceProfile from './price-profile';
import AnalysisPanel from './analysis-panel';
import MarketReference from '../market-reference';
import MarketCards from '../market-cards';
import ExternalSignals from './external-signals';
import MyAccount from './my-account';
type Status={connection?:{ok:boolean};marketData?:Record<string,{available:boolean;symbol?:string;bid?:number;stale?:boolean}>};
type Signal={direction:string;reason:string;ema9:number|null;ema20:number|null};
type Decision={t:number;mode:string;barAt:number|null;signal:string;action:string;ok:boolean;reason:string;detail?:string};
type Position={id:string;side:'BUY'|'SELL';lots:number;openPrice:number|null;at:string|null;managed:boolean};
type State={
 mode:'off'|'dry'|'live';killed:boolean;halt:string|null;inWindow:boolean;liveEnabled:boolean;configured:boolean;error?:string;
 settings?:{gap:number|null;stopPoints:number|null;lots:number;maxLots:number;maxSlots:number;maxDailyLoss:number|null;maxTradesPerDay:number};
 missing?:{dry:string[];live:string[]};
 account?:{balance:number;equity:number;usedMargin:number;otherInstrumentPositions:number};
 positions?:Position[];pendingOrders?:number;simulated?:{side:'BUY'|'SELL';n:number}|null;
 signal?:{direction:string;reason:string;fresh:boolean;bid:number|null;ask:number|null};
 last?:Decision|null;autopilot?:{mode:string;status:string}|null;log:Decision[];
};
const when=(t:number)=>new Date(t).toLocaleString([], {hour12:false});
const num=(n:number|null|undefined,d=2)=>n===null||n===undefined?'—':n.toLocaleString(undefined,{maximumFractionDigits:d});

export default function NqDesk(){
 const [token,setToken]=useState(''),[status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[signal,setSignal]=useState<Signal|null>(null);
 const [desk,setDesk]=useState<State|null>(null),[msg,setMsg]=useState(''),[confirmText,setConfirmText]=useState(''),[busy,setBusy]=useState(false);
 const tokenRef=useRef('');tokenRef.current=token;
 useEffect(()=>{let active=true,busy=false;const load=async()=>{if(busy)return;busy=true;try{const r=await fetch('/api/market-reference?asset=NASDAQ',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();if(active)setSignal(d.emaSignal??null);}catch{if(active)setSignal(null);}finally{busy=false;}};void load();const timer=setInterval(load,30000);return()=>{active=false;clearInterval(timer);};},[]);

 const refresh=useCallback(async()=>{
  if(!tokenRef.current)return;
  try{
   const r=await fetch('/api/nq/state',{headers:{Authorization:'Bearer '+tokenRef.current},cache:'no-store'});
   if(r.status===401){setDesk(null);setMsg('Admin token rejected.');return;}
   if(!r.ok)throw Error();
   setDesk(await r.json());
  }catch{setMsg('Could not read the trading desk state.');}
 },[]);
 const connected=!!desk;
 useEffect(()=>{if(!connected)return;const t=setInterval(()=>void refresh(),10000);return()=>clearInterval(t);},[connected,refresh]);

 async function check(){setStatus(null);setError('');try{const r=await fetch('/api/exness/status',{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!r.ok)throw Error('Connection check denied or unavailable');setStatus(await r.json());}catch(e){setError(e instanceof Error?e.message:'Check failed');}}
 async function connect(){setMsg('');await refresh();void check();}
 async function act(body:Record<string,unknown>,okText:string){
  setBusy(true);setMsg('');
  try{
   const r=await fetch('/api/nq/control',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
   const j=await r.json().catch(()=>({}));
   setMsg(r.ok?okText:(j.error??'Action failed')+(j.missing?': '+j.missing.join(', '):''));
  }catch{setMsg('Action failed');}
  finally{setBusy(false);await refresh();}
 }
 const m=status?.marketData?.USTEC;
 const mode=desk?.mode??'off';
 const liveReady=!!desk&&(desk.missing?.live.length??1)===0&&!desk.killed;
 const dryReady=!!desk&&(desk.missing?.dry.length??1)===0&&!desk.killed;
 const box:React.CSSProperties={border:'1px solid rgba(128,128,128,.35)',borderRadius:8,padding:12,margin:'12px 0'};
 return <section style={{minWidth:0}}>
  <p>USTEC · Exness · 5-minute EMA 9/20 · up to 7 position slots · no overnight</p>
  <div className="market-summary-grid">
   <section className="market-mini"><small>Execution</small><h3>{mode==='off'?'OFF':mode==='dry'?'DRY-RUN':'LIVE'}</h3><p>{desk?.killed?'Kill switch active':desk?.halt??(connected?(desk.inWindow?'Inside trading window':'Outside window (09:35–15:55 NY)'):'Connect your Exness account below')}</p></section>
   <section className="market-mini"><small>EMA 9/20 signal</small><h3>{(desk?.signal?.direction??signal?.direction)??'WAIT'}</h3><p>{desk?.signal?.reason??signal?.reason??'Fresh Exness data required'}</p></section>
   <section className="market-mini"><small>Account (USC)</small><h3>{connected&&desk.account?num(desk.account.equity):'—'}</h3><p>{connected&&desk.account?`Balance ${num(desk.account.balance)} · margin ${num(desk.account.usedMargin)}`:(m?.symbol??'USTEC')+' · '+(m?.bid!==undefined&&!m.stale?'Quote received':'Connect to verify')}</p></section>
  </div>
  <div className="nq-terminal-grid"><div><MarketReference asset="NASDAQ"/><AnalysisPanel/></div><div><PriceProfile/><MyAccount/><article className="compact-market"><h2>Position capacity</h2><p>{connected?(desk.positions?.length??0)+' / '+(desk.settings?.maxSlots??7)+' slots occupied':'Connect owner account to view capacity'}</p><div className="nq-slots">{Array.from({length:Math.min(20,desk?.settings?.maxSlots??7)},(_,i)=><span key={i} className={connected&&i<(desk.positions?.length??0)?'occupied':''}>{i+1}</span>)}</div><p>Execution: {connected?mode.toUpperCase():'Unverified'} · {desk?.autopilot?.status??'Autopilot status unavailable'}</p></article></div></div><MarketCards asset="NASDAQ"/>
  <ExternalSignals token={token}/>

  <details style={box}><summary><strong>Owner access</strong> — the portal's own server-side account and 24/7 engine (admin token)</summary>
  <article style={box}><h2>Owner access</h2>
   <p>This is only for the portal owner's server-side account. Visitors connect their own account above. The admin token stays in this browser tab's memory only.</p>
   <input type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} placeholder="Admin token"/>{' '}
   <button disabled={!token} onClick={()=>void connect()}>Connect</button>
   {status&&<p>Exness connection: {status.connection?.ok?'Connected':'Unverified'} · {m?.symbol??'USTEC'} {m?.bid!==undefined&&!m.stale?'quote received':'fresh quote unverified'}</p>}
   {error&&<p>{error}</p>}{msg&&<p><strong>{msg}</strong></p>}
  </article>

  {connected&&<>
   <article style={box}><h2>Controls</h2>
    {!desk.configured&&<p>Exness server configuration is missing.</p>}
    {desk.error&&<p>Account read problem: {desk.error}</p>}
    <p><strong>Nothing opens by itself while the engine is OFF.</strong> The Open buttons place the whole ladder once, only when you click. Dry-run runs the full decision logic and records what it would do, without sending an order. Live sends real market orders on the connected <strong>real</strong> account.</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
     <button disabled={busy||!dryReady||mode==='dry'} onClick={()=>void act({action:'arm',mode:'dry'},'Dry-run armed.')}>Arm dry-run</button>
     <input value={confirmText} onChange={e=>setConfirmText(e.target.value)} placeholder='Type LIVE to enable' style={{width:150}} aria-label="Type LIVE to confirm"/>
     <button disabled={busy||!liveReady||confirmText!=='LIVE'||mode==='live'} onClick={()=>{setConfirmText('');void act({action:'arm',mode:'live',confirm:'LIVE'},'LIVE armed.');}}>Arm LIVE</button>
     <button disabled={busy||mode==='off'} onClick={()=>void act({action:'disarm'},'Disarmed.')}>Disarm</button>
     <button disabled={busy||mode==='off'} onClick={()=>void act({action:'run'},'Cycle run.')}>Run one cycle now</button>
     <button disabled={busy||!desk.liveEnabled} title={desk.liveEnabled?'':'Live trading is switched off on the server'} onClick={()=>{if(window.confirm(`Open up to ${desk.settings?.maxSlots??7} BUY positions of ${desk.settings?.lots??0.1} lots NOW on the real account, each with a ${desk.settings?.stopPoints??'?'}-point stop loss?`))void act({action:'open',side:'BUY',confirm:'OPEN'},'Open BUY processed - see the decision log.');}}>Open {desk.settings?.maxSlots??7} × BUY</button>
     <button disabled={busy||!desk.liveEnabled} title={desk.liveEnabled?'':'Live trading is switched off on the server'} onClick={()=>{if(window.confirm(`Open up to ${desk.settings?.maxSlots??7} SELL positions of ${desk.settings?.lots??0.1} lots NOW on the real account, each with a ${desk.settings?.stopPoints??'?'}-point stop loss?`))void act({action:'open',side:'SELL',confirm:'OPEN'},'Open SELL processed - see the decision log.');}}>Open {desk.settings?.maxSlots??7} × SELL</button>
     <button disabled={busy} onClick={()=>{if(window.confirm('Close all open USTEC positions now?'))void act({action:'close'},'Close request processed.');}}>Close USTEC now</button>
     <button disabled={busy} onClick={()=>{if(window.confirm('Activate the kill switch? This disarms the engine until the server restarts or you reset it.'))void act({action:'kill'},'Kill switch active.');}}>Kill switch</button>
     {desk.killed&&<button disabled={busy} onClick={()=>void act({action:'reset'},'Kill switch reset.')}>Reset kill switch</button>}
    </div>
    {desk.missing&&(desk.missing.dry.length>0||desk.missing.live.length>0)&&<p>Server settings still needed — dry-run: {desk.missing.dry.join(', ')||'none'}; live: {desk.missing.live.join(', ')||'none'}.</p>}
    <p>Autopilot: {desk.autopilot?`${desk.autopilot.mode.toUpperCase()} — ${desk.autopilot.status}`:'off (set NQ_AUTOSTART=live or dry on the server to run without any clicks)'}. A manual Disarm or the kill switch pauses it.</p>
    <p>Without autopilot the engine starts disarmed after every server restart. Live trading must also be switched on in the server environment (NQ_LIVE_ENABLED).</p>
   </article>

   <article style={box}><h2>Open USTEC positions · slots {desk.positions?.length??0}/{desk.settings?.maxSlots??7}</h2>
    {desk.positions&&desk.positions.length>0?<table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th align="left">ID</th><th align="left">Side</th><th align="left">Lots</th><th align="left">Open price</th><th align="left">Opened</th><th align="left">Managed</th></tr></thead><tbody>
     {desk.positions.map(p=><tr key={p.id}><td>{p.id}</td><td>{p.side}</td><td>{p.lots}</td><td>{num(p.openPrice)}</td><td>{p.at?when(Date.parse(p.at)):'—'}</td><td>{p.managed?'Engine':'Not opened by engine'}</td></tr>)}
    </tbody></table>:<p>No open USTEC positions.</p>}
    {desk.simulated&&desk.simulated.n>0&&<p>Dry-run: {desk.simulated.n}/{desk.settings?.maxSlots??7} simulated {desk.simulated.side} slot(s) — nothing exists on the account.</p>}
    {desk.pendingOrders?<p>{desk.pendingOrders} pending USTEC order(s) — the engine will not trade until resolved.</p>:null}
    {(desk.positions??[]).some(p=>!p.managed)&&<p><button disabled={busy} onClick={()=>void act({action:'adopt'},'Positions adopted.')}>Let the engine manage these positions</button></p>}
    <p>{desk.account?.otherInstrumentPositions??0} position(s) on other instruments (for example the gold bot) are never read, changed or closed by this desk.</p>
   </article>

   <article style={box}><h2>Execution settings</h2>
    <p>Up to {desk.settings?.maxSlots} slots × {desk.settings?.lots} lots (per-order cap {desk.settings?.maxLots}), at most one new slot per closed 5-minute bar · stop loss {desk.settings?.stopPoints??'not set'} points · no take profit · max {desk.settings?.maxTradesPerDay} trades/day · daily equity-loss limit {desk.settings?.maxDailyLoss??'not set'} · minimum EMA gap {desk.settings?.gap??'not set'} · live switch {desk.liveEnabled?'ON':'OFF'}</p>
    <p>Every order carries the stop loss. Positions are closed before 15:55 New York. A flip closes every opposite position, re-reads the account to confirm they are gone, and only then opens the new one.</p>
   </article>

   <article style={box}><h2>Decision log</h2>
    {desk.log.length?<table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th align="left">Time</th><th align="left">Mode</th><th align="left">Action</th><th align="left">Signal</th><th align="left">Result</th></tr></thead><tbody>
     {desk.log.map((d,i)=><tr key={d.t+'-'+i}><td>{when(d.t)}</td><td>{d.mode}</td><td>{d.action}</td><td>{d.signal}</td><td>{d.ok?'':'⚠ '}{d.reason}{d.detail?` (${d.detail})`:''}</td></tr>)}
    </tbody></table>:<p>No decisions recorded yet.</p>}
   </article>
  </>}
  </details>
 </section>;
}
