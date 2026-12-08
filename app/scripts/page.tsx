'use client';
import {useCallback,useEffect,useState} from 'react';
import ThemeToggle from '../theme-toggle';
import {SCRIPT_META as SCRIPTS} from '../../lib/scripts/meta';

/** Copies text; falls back to a hidden textarea where the async clipboard API is unavailable (e.g. plain http). */
async function copyText(text:string):Promise<boolean>{
 try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);return true;}}catch{/* fall through */}
 try{const t=document.createElement('textarea');t.value=text;t.setAttribute('readonly','');t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();const ok=document.execCommand('copy');document.body.removeChild(t);return ok;}catch{return false;}
}
function CodePanel({title,subtitle,code,button,steps,file}:{title:string;subtitle:string;code:string;button:string;steps:string[];file:string}){
 const [state,setState]=useState<'idle'|'ok'|'fail'>('idle');
 const copy=async()=>{const ok=await copyText(code);setState(ok?'ok':'fail');setTimeout(()=>setState('idle'),2200);};
 return <article className="codepanel"><div className="sectionhead"><div><h2>{title}</h2><p>{subtitle}</p></div>
   <button className={'copybtn '+state} onClick={copy} aria-live="polite">{state==='ok'?'✓ Copied':state==='fail'?'Copy failed: select the code and copy it':button}</button></div>
  <ol className="list">{steps.map(s=><li key={s}>{s}</li>)}</ol>
  <pre className="codebox" tabIndex={0} aria-label={`${title} source code`}><code>{code}</code></pre>
  <small className="muted">{code.split('\n').length} lines · suggested file name: {file}</small></article>;
}

type Info={priceUsd:number;paymentInstructions:string;persistent:boolean};
type Order={id:string;status:'pending'|'approved'|'rejected'|'revoked';items:string[];granted:string[];priceUsd:number;amountUsd:number;paid:boolean;createdAt:string;adminNote:string};
type Source={pine:string;indie:string};
type Created={id:string;code:string;items:string[];amountUsd:number;paymentInstructions:string;persistent:boolean};
const KEY='mp-script-order';
const usd=(n:number)=>'$'+(Number.isInteger(n)?n:n.toFixed(2));
const STATUS:Record<Order['status'],string>={pending:'Waiting for payment and admin approval',approved:'Approved',rejected:'Declined',revoked:'Access withdrawn'};

async function post(url:string,body:unknown){
 const r=await fetch(url,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw Object.assign(Error(j.error||`Request failed (${r.status})`),{status:r.status});
 return j;
}
function CopyField({label,value}:{label:string;value:string}){
 const [st,setSt]=useState<'idle'|'ok'|'fail'>('idle');
 return <div className="codeonce"><code>{value}</code><button className={'copybtn '+st} onClick={async()=>{setSt((await copyText(value))?'ok':'fail');setTimeout(()=>setSt('idle'),2000);}}>{st==='ok'?'✓ Copied':st==='fail'?'Copy failed':label}</button></div>;
}

export default function Scripts(){
 const [id,setId]=useState(SCRIPTS[0].id),s=SCRIPTS.find(x=>x.id===id)!;
 const [info,setInfo]=useState<Info|null>(null),[order,setOrder]=useState<Order|null>(null),[creds,setCreds]=useState<{id:string;code:string}|null>(null);
 const [src,setSrc]=useState<Record<string,Source>>({}),[srcErr,setSrcErr]=useState('');
 const [picks,setPicks]=useState<string[]>([]),[name,setName]=useState(''),[contact,setContact]=useState(''),[note,setNote]=useState('');
 const [busy,setBusy]=useState(''),[errCheck,setErrCheck]=useState(''),[errReq,setErrReq]=useState(''),[created,setCreated]=useState<Created|null>(null);
 const [oid,setOid]=useState(''),[ocode,setOcode]=useState('');

 const check=useCallback(async(c:{id:string;code:string},quiet=false)=>{
  try{const o=await post('/api/scripts/access',c);setOrder(o);setCreds(c);localStorage.setItem(KEY,JSON.stringify(c));setErrCheck('');return true;}
  catch(e){
   if(!quiet)setErrCheck((e as Error).message);
   if((e as {status?:number}).status===404){localStorage.removeItem(KEY);setCreds(null);setOrder(null);}
   return false;
  }
 },[]);
 useEffect(()=>{
  fetch('/api/scripts/info',{cache:'no-store'}).then(r=>r.json()).then(setInfo).catch(()=>{});
  try{const c=JSON.parse(localStorage.getItem(KEY)||'null');if(c?.id&&c?.code)void check(c,true);}catch{/* no saved order */}
 },[check]);

 const unlocked=!!order&&order.status==='approved'&&order.paid&&order.granted.includes(id);
 // The script text is requested only for the selected strategy and only once the server says it is released.
 useEffect(()=>{
  if(!unlocked||!creds||src[id])return;
  let live=true;setSrcErr('');
  post('/api/scripts/code',{...creds,scriptId:id}).then(j=>{if(live)setSrc(m=>({...m,[id]:{pine:j.pine,indie:j.indie}}));}).catch(e=>{if(live)setSrcErr((e as Error).message);});
  return()=>{live=false;};
 },[unlocked,creds,id,src]);

 const toggle=(x:string)=>setPicks(p=>p.includes(x)?p.filter(y=>y!==x):[...p,x]);
 const submit=async()=>{
  setBusy('order');setErrReq('');
  try{
   const j:Created=await post('/api/scripts/orders',{name,contact,note,items:picks});
   setCreated(j);const c={id:j.id,code:j.code};setCreds(c);localStorage.setItem(KEY,JSON.stringify(c));await check(c,true);
   setPicks([]);setNote('');
  }catch(e){setErrReq((e as Error).message);}finally{setBusy('');}
 };
 const forget=()=>{localStorage.removeItem(KEY);setCreds(null);setOrder(null);setSrc({});setCreated(null);};
 const price=info?.priceUsd??10,total=picks.length*price;
 const tag=(x:string)=>order?.granted.includes(x)&&order.status==='approved'?'✓ ':order?.items.includes(x)?'⏳ ':'🔒 ';

 return <div className="shell"><aside><div className="brand shark-brand"><img src="/brand-icon/64" alt="" width={44} height={44}/><div>Blue Shark<span>MARKET PULSE</span></div></div>
  <nav>{[['Overview','overview'],['Markets & signals','markets'],['News','news'],['Calendar','calendar'],['Alerts','alerts']].map(([t,k])=><a key={k} href={'/#'+k}>{t}</a>)}<a href="/strategies">Strategies</a><a href="/orderflow">Order flow</a><a href="/scripts" className="active">Chart scripts</a><a href="/admin/strategies">Strategy admin ↗</a></nav>
  <div className="sidefoot">PUBLIC DATA / EXPERIMENTAL<br/>Hypothetical levels only<br/>No trading execution</div></aside>
 <main>
  <header><div><small>CHART SCRIPTS · PAID ACCESS</small><h1>TradingView &amp; Exness scripts</h1><p>Locked by default. Request the scripts you want, pay the admin {usd(price)} per script, and once the admin approves you can copy each one: a separate button for TradingView Pine Script and another for the Exness Terminal (Indie).</p></div><div className="actions"><ThemeToggle/></div></header>
  <section className="two stretch"><CodePanel title="Blue Shark Macro Direction · Pine v6" subtitle="Experimental automatic macro proxy score for metals; 5–60 minute charts." code={"//@version=6\nindicator(\"Blue Shark Macro Direction\", overlay=false)\nvote(sym) =>\n    [p,e,t] = request.security(sym,\"60\",[close[1],ta.ema(close,20)[1],time_close[1]],lookahead=barmerge.lookahead_on,ignore_invalid_symbol=true)\n    na(p) or na(e) or na(t) or time-t>10800000 ? float(na) : p<e ? 1.0 : p>e ? -1.0 : 0.0\nd = vote(\"TVC:DXY\")\ny = vote(\"TVC:US10Y\")\nz = vote(\"TVC:US02Y\")\nf = ta.ema(close,20)\ns = ta.ema(close,50)\nr = ta.rsi(close,14)\nscore = d+y+z+(f>s?1:f<s?-1:0)+(r>55?1:r<45?-1:0)\nvalid = timeframe.isintraday and timeframe.in_seconds()<=3600 and not na(score)\nconfirmed = valid ? (barstate.isconfirmed ? score : score[1]) : na\nplot(confirmed,\"Macro score\",color=confirmed>=4?color.green:confirmed<=-4?color.red:color.gray,style=plot.style_columns)\nhline(4)\nhline(-4)\nalertcondition(barstate.isconfirmed and valid and score>=4 and score[1]<4,\"Bullish\",\"Bullish metals bias\")\nalertcondition(barstate.isconfirmed and valid and score<=-4 and score[1]>-4,\"Bearish\",\"Bearish metals bias\")"} button="Copy Macro Pine" file="blue-shark-macro.pine" steps={['Use on Gold or Silver.','Scores at or above +4 are bullish; at or below -4 bearish; otherwise WAIT. Missing data suppresses score.']}/><CodePanel title="Blue Shark Macro Direction · Indie" subtitle="Manual macro inputs; not a live external data feed. Disable verified input when stale." code={"# indie:lang_version = 5\nfrom math import nan, isnan\nfrom indie import indicator, param, plot, color\nfrom indie.algorithms import Ema, Rsi\n\n@indicator('Blue Shark Macro Direction - Manual')\n@param.bool('ready', default=False, title='Macro inputs verified and current')\n@param.int('usd', default=0, min=-1, max=1, title='DXY: rising +1, falling -1')\n@param.int('us10', default=0, min=-1, max=1, title='US10Y: rising +1, falling -1')\n@param.int('us2', default=0, min=-1, max=1, title='US2Y: rising +1, falling -1')\n@plot.line(title='Macro score', color=color.AQUA)\n@plot.line(title='Bullish threshold', color=color.GREEN)\n@plot.line(title='Bearish threshold', color=color.RED)\ndef Main(self, ready, usd, us10, us2):\n    fast = Ema.new(self.close, 20)[1]\n    slow = Ema.new(self.close, 50)[1]\n    rsi = Rsi.new(self.close, 14)[1]\n    if not ready or isnan(fast) or isnan(slow) or isnan(rsi):\n        return nan, 4.0, -4.0\n    trend = 1 if fast > slow else -1 if fast < slow else 0\n    momentum = 1 if rsi > 55 else -1 if rsi < 45 else 0\n    score = float(-usd - us10 - us2 + trend + momentum)\n    return score, 4.0, -4.0"} button="Copy Macro Indie" file="blue-shark-macro.indie" steps={['Compare DXY, US10Y and US2Y to their hourly EMA20.','Set rising +1, falling -1, flat 0; enable verified only when all inputs are current.','Manual inputs apply to all historical bars; do not use for backtesting.']}/></section>
  <article><h2>How it works</h2><ol className="list">
   <li><b>Choose</b> the scripts you want below and send a request. Each script costs <b>{usd(price)}</b>.</li>
   <li><b>Save your access code.</b> It is shown once, right after you send the request. It is your key: without it nobody can open your order.</li>
   <li><b>Pay the admin</b> using the payment instructions shown after you send the request. Payments are confirmed by the admin by hand; this site does not take card or online payments.</li>
   <li><b>Copy</b> your scripts once the admin has confirmed payment and approved the request. Come back to this page: it remembers your order on this device, or enter your order ID and code.</li></ol></article>
  <article className="notice"><strong>Read this first.</strong> These scripts were generated from the Blue Shark Market Pulse strategy rules, but they are separate implementations and <b>have not been compiled or run</b> on TradingView or the Exness Terminal by this project. Treat them as starting points: if the platform reports an error, fix or ask the admin before relying on one. They draw hypothetical levels and never place orders. They have no news filter, no paper-trading record, and use a simulated cost, not your Exness spread. Nothing here is shown to be profitable, and a paid script is not a promise of results.</article>

  {created&&<article className="notice"><h2>Request sent: save your access code now</h2>
   <p>Order <b>{created.id}</b> · {created.items.length} script{created.items.length===1?'':'s'} · <b>{usd(created.amountUsd)}</b> to pay. This code is shown <b>once</b>. It is also saved in this browser, but write it down: if you clear your browser data you will need it.</p>
   <CopyField label="Copy order ID" value={created.id}/><CopyField label="Copy access code" value={created.code}/>
   <h3>Payment</h3><p style={{whiteSpace:'pre-wrap'}}>{created.paymentInstructions}</p>
   <p className="muted">After you pay, the admin confirms and approves. Quote your order ID when you pay.</p>
   {!created.persistent&&<p className="warning">This site is running without permanent storage, so a restart can erase open requests. Keep your payment proof and message the admin if your order is missing.</p>}
   <p><button onClick={()=>setCreated(null)}>I have saved my code</button></p></article>}

  {order&&<article><div className="sectionhead"><div><h2>Your order {order.id}</h2><p><span className={'pill '+order.status}>{STATUS[order.status]}</span> · {order.items.length} script{order.items.length===1?'':'s'} · {usd(order.amountUsd)} · {order.paid?'payment confirmed':'payment not confirmed yet'}</p></div>
    <div className="rowbtns"><button onClick={()=>creds&&check(creds)}>Refresh status</button><button onClick={forget}>Forget on this device</button></div></div>
   {order.adminNote&&<p><b>Message from the admin:</b> {order.adminNote}</p>}
   {order.status==='pending'&&<p className="muted">Pay the admin as instructed. When payment is confirmed and the request is approved, the copy buttons appear below. Press “Refresh status” to check.</p>}
   <ul className="list">{order.items.map(x=><li key={x}>{SCRIPTS.find(m=>m.id===x)?.name??x}: {order.granted.includes(x)&&order.status==='approved'?'released':order.status==='pending'?'waiting':'locked'}</li>)}</ul></article>}

  <div className="selectors"><div><small>STRATEGY {order?'· ✓ released  ⏳ requested  🔒 locked':'· 🔒 locked'}</small><div className="chiprow" role="tablist" aria-label="Strategy">{SCRIPTS.map(x=><button key={x.id} role="tab" aria-selected={x.id===id} className={x.id===id?'active':''} onClick={()=>setId(x.id)}>{tag(x.id)}{x.id.toUpperCase()}</button>)}</div></div></div>
  <article><div className="sectionhead"><div><h2>{s.id.toUpperCase()} · {s.name}</h2><p>{s.summary} <b>Use on a {s.chart} chart.</b></p></div></div></article>

  {unlocked?(src[id]?<section className="two stretch">
   <CodePanel title="TradingView · Pine Script v6" subtitle="Paste into the Pine Editor." code={src[id].pine} button="Copy TradingView Pine Script" file={`${s.id}.pine`}
    steps={['Open a chart on TradingView and set the timeframe shown above.','Open the Pine Editor (bottom panel), clear it, paste the code, then press “Add to chart”.','Create alerts from the indicator’s alert conditions (Alert → Condition → this indicator).']}/>
   <CodePanel title="Exness Terminal · Indie" subtitle="Paste into the Indicators editor." code={src[id].indie} button="Copy Exness Indie script" file={`${s.id}.py`}
    steps={['Open the Exness Terminal chart and set the timeframe shown above.','Indicators → Create indicator, replace the template with the code, then save and add it to the chart.','Indie has no alert-condition keyword: create alerts on the Buy / Sell marker plots in the terminal if it offers them.']}/>
  </section>:<article><p className="muted">{srcErr?<span className="warning">{srcErr}</span>:'Loading your script…'}</p></article>)
  :<article className="lockcard"><div className="lockicon" aria-hidden>🔒</div><div><h2>This script is locked</h2>
    <p>{order&&order.items.includes(id)?order.status==='pending'?'Your request is waiting for payment confirmation and admin approval.':'This script is not released on your order.':`Request access to unlock the TradingView and Exness copy buttons for ${s.id.toUpperCase()}. Price: ${usd(price)}.`}</p>
    {!(order&&order.items.includes(id))&&<p><button onClick={()=>{setPicks(p=>p.includes(id)?p:[...p,id]);document.getElementById('request')?.scrollIntoView({behavior:'smooth'});}}>Add {s.id.toUpperCase()} to my request</button></p>}</div></article>}

  <section className="two stretch" id="request">
   <article><h2>Request scripts</h2><p>Tick the scripts you want. {usd(price)} each.</p>
    <div className="pickgrid">{SCRIPTS.map(x=><label key={x.id} className="lockrow"><input type="checkbox" checked={picks.includes(x.id)} onChange={()=>toggle(x.id)}/> <span><b>{x.id.toUpperCase()}</b> · {x.name} <small className="muted">({x.chart})</small></span></label>)}</div>
    <div className="formgrid"><label>Your name<input value={name} maxLength={80} autoComplete="name" onChange={e=>setName(e.target.value)} placeholder="Full name"/></label>
     <label>Email, WhatsApp number or @handle<input value={contact} maxLength={120} autoComplete="email" onChange={e=>setContact(e.target.value)} placeholder="you@example.com or +92…"/></label>
     <label>Note for the admin (optional)<textarea value={note} maxLength={500} rows={3} onChange={e=>setNote(e.target.value)} placeholder="Anything the admin should know"/></label></div>
    <p><b>Total: {usd(total)}</b> for {picks.length} script{picks.length===1?'':'s'}</p>
    {errReq&&<p className="warning" role="alert">{errReq}</p>}
    <p><button className="copybtn" disabled={busy==='order'||!picks.length} onClick={submit}>{busy==='order'?'Sending…':'Send request to the admin'}</button></p>
    <p className="muted">Your name and contact are seen only by the admin, who uses them to arrange payment.</p></article>
   <article><h2>Already requested?</h2><p>Enter your order ID and access code to check the status or unlock your scripts on this device.</p>
    <div className="formgrid"><label>Order ID<input value={oid} onChange={e=>setOid(e.target.value)} placeholder="SO-XXXXXXXX" autoComplete="off" spellCheck={false}/></label>
     <label>Access code<input value={ocode} onChange={e=>setOcode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" spellCheck={false}/></label></div>
    {errCheck&&<p className="warning" role="alert">{errCheck}</p>}
    <p><button disabled={busy==='check'||!oid||!ocode} onClick={async()=>{setBusy('check');await check({id:oid.trim().toUpperCase(),code:ocode.trim()});setBusy('');}}>{busy==='check'?'Checking…':'Check my order'}</button></p>
    {info&&<><h3>Payment</h3><p style={{whiteSpace:'pre-wrap'}}>{info.paymentInstructions}</p></>}</article>
  </section>

  <article><h2>Where these scripts differ from the website</h2><ul className="list">
   <li>The website blocks setups around high-impact news. The scripts cannot read the calendar, so stay out of the market around releases yourself.</li>
   <li>Signals fire only on completed candles; higher-timeframe values use the previous completed candle, so they do not repaint.</li>
   <li>The “room to the next swing” filter uses the most recent confirmed swing, a simplification of the website’s nearest-swing search.</li>
   <li>Indie has no triangle or arrow shapes, so signals are text labels. Higher-timeframe data uses Indie’s <code>calc_on</code>; timeframe strings such as <code>'5m'</code>, <code>'1h'</code> and <code>'1D'</code> follow the Indie documentation.</li>
   <li>Not included as scripts yet: VWAP reclaim, liquidity sweep, opening-range breakout and 30-week stage analysis.</li>
  </ul></article>
  <footer>Experimental technical analysis for decision support, not investment advice. Test any script on a demo account first.</footer>
 </main></div>;
}
