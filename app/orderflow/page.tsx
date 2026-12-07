'use client';
import {useCallback,useEffect,useState} from 'react';
import ThemeToggle from '../theme-toggle';

type Wall={price:number;notional:number;distancePct:number;multiple:number};
type Data={asset:'BTC'|'GOLD';source:string;at:string;notes:string[];errors:string[];printSampleSeconds:number;
 book:{mid:number;spread:number;spreadPct:number;rangePct:number;bands:{pct:number;bid:number;ask:number;imbalance:number|null}[];walls:{bid:Wall[];ask:Wall[]};ladder:{bids:{price:number;notional:number}[];asks:{price:number;notional:number}[];step:number}};
 flow:{minutes:{t:number;buy:number;sell:number;delta:number;cvd:number;close:number}[];windows:{label:string;minutes:number;buy:number;sell:number;delta:number;deltaPct:number|null}[];absorption:{state:string;detail:string}};
 prints:{time:number;price:number;notional:number;side:'buy'|'sell'}[]};

const compact=(n:number)=>{const a=Math.abs(n),s=n<0?'-':'';return a>=1e9?s+(a/1e9).toFixed(2)+'B':a>=1e6?s+(a/1e6).toFixed(2)+'M':a>=1e3?s+(a/1e3).toFixed(a>=1e5?0:1)+'k':s+Math.round(a);};
const px=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const ABS:Record<string,string>={none:'No absorption pattern','sell-absorbed':'Selling is being absorbed','buy-absorbed':'Buying is being absorbed','insufficient-data':'Not enough data'};

function Ladder({d}:{d:Data}){
 const {asks,bids}=d.book.ladder,max=Math.max(1,...asks.map(x=>x.notional),...bids.map(x=>x.notional));
 const row=(x:{price:number;notional:number},side:'ask'|'bid')=><div className={'lrow '+side} key={side+x.price}><span className="lp">{px(x.price)}</span>
  <span className="lbar"><i style={{width:Math.max(1,x.notional/max*100)+'%',opacity:.25+.75*x.notional/max}}/></span><span className="ls">{compact(x.notional)}</span></div>;
 return <div className="ladder" role="img" aria-label="Resting buy and sell order size by price level">
  {[...asks].reverse().map(x=>row(x,'ask'))}
  <div className="lmid">▸ {px(d.book.mid)} · spread {d.book.spread} ({d.book.spreadPct}%)</div>
  {bids.map(x=>row(x,'bid'))}</div>;
}
function DeltaChart({m}:{m:Data['flow']['minutes']}){
 if(m.length<2)return <p className="muted">No trade-flow data.</p>;
 const W=640,H=130,mid=H/2,max=Math.max(1,...m.map(x=>Math.abs(x.delta))),bw=W/m.length;
 const cv=m.map(x=>x.cvd),lo=Math.min(0,...cv),hi=Math.max(0,...cv),span=hi-lo||1;
 const line=m.map((x,i)=>`${(i+.5)*bw},${H-8-((x.cvd-lo)/span)*(H-16)}`).join(' ');
 return <svg viewBox={`0 0 ${W} ${H*2+16}`} className="flowsvg" role="img" aria-label="Buy minus sell volume per minute and cumulative total, last hour">
  <line x1="0" x2={W} y1={mid} y2={mid} stroke="currentColor" opacity=".25"/>
  {m.map((x,i)=><rect key={x.t} x={i*bw+1} width={Math.max(1,bw-2)} y={x.delta>=0?mid-x.delta/max*(mid-4):mid} height={Math.max(1,Math.abs(x.delta)/max*(mid-4))} fill={x.delta>=0?'var(--green)':'var(--red)'}><title>{new Date(x.t).toISOString().slice(11,16)} UTC · delta {compact(x.delta)}</title></rect>)}
  <g transform={`translate(0 ${H+16})`}><polyline points={line} fill="none" stroke="var(--accent,#6aa8ff)" strokeWidth="2"/><text x="4" y="12" fontSize="11" fill="currentColor" opacity=".7">Cumulative delta (60 min)</text></g></svg>;
}

export default function OrderFlow(){
 const [asset,setAsset]=useState<'BTC'|'GOLD'>('BTC'),[d,setD]=useState<Data|null>(null),[err,setErr]=useState(''),[age,setAge]=useState(0);
 const load=useCallback(async()=>{
  try{const r=await fetch('/api/orderflow?asset='+asset,{cache:'no-store'}),j=await r.json();if(!r.ok)throw Error(j.error||'Unavailable');setD(j);setErr('');}
  catch(e){setErr((e as Error).message);}
 },[asset]);
 useEffect(()=>{setD(null);void load();const t=setInterval(()=>{if(!document.hidden)void load();},5000);return()=>clearInterval(t);},[load]);
 useEffect(()=>{const t=setInterval(()=>setAge(d?Math.round((Date.now()-Date.parse(d.at))/1000):0),1000);return()=>clearInterval(t);},[d]);
 const w5=d?.flow.windows[0];
 return <div className="shell"><aside><div className="brand shark-brand"><img src="/brand-icon/64" alt="" width={44} height={44}/><div>Blue Shark<span>MARKET PULSE</span></div></div>
  <nav>{[['Overview','overview'],['Markets & signals','markets'],['News','news'],['Calendar','calendar'],['Alerts','alerts']].map(([t,k])=><a key={k} href={'/#'+k}>{t}</a>)}<a href="/strategies">Strategies</a><a href="/orderflow" className="active">Order flow</a><a href="/scripts">Chart scripts</a><a href="/admin/strategies">Strategy admin ↗</a></nav>
  <div className="sidefoot">PUBLIC DATA / EXPERIMENTAL<br/>Hypothetical levels only<br/>No trading execution</div></aside>
 <main>
  <header><div><small>ORDER FLOW · PUBLIC EXCHANGE DATA</small><h1>Order flow</h1><p>Where resting orders sit and who has been hitting the market. A snapshot from one exchange, refreshed every 5 seconds.</p></div><div className="actions"><ThemeToggle/></div></header>
  <div className="selectors"><div><small>MARKET</small><div className="chiprow" role="tablist" aria-label="Market">{(['BTC','GOLD'] as const).map(a=><button key={a} role="tab" aria-selected={asset===a} className={asset===a?'active':''} onClick={()=>setAsset(a)}>{a==='BTC'?'Bitcoin · BTC/USDT':'Gold token · PAXG/USDT'}</button>)}</div></div></div>
  <article className="notice"><strong>Read this first.</strong> {d?d.source:'Loading…'}. {asset==='GOLD'&&<><b>PAXG is a gold-backed token, not XAU/USD</b>, and its book is much thinner. </>}This is <b>not the Exness order book</b> and it is not recorded over time, so there is no history heatmap, and pulled walls and hidden (iceberg) orders cannot be seen. Orders can be cancelled instantly: a wall shows where size is resting now, not where price will react. Nothing here is a trade signal.</article>
  {err&&!d&&<article><p className="warning">{err}</p></article>}
  {d&&<>
   <section className="statgrid">
    <article><small>MID PRICE</small><h2>{px(d.book.mid)}</h2><p className="muted">spread {d.book.spread} · updated {age}s ago</p></article>
    <article><small>BUY − SELL VOLUME, 5 MIN</small><h2 className={w5&&w5.delta>=0?'up':'down'}>{w5?compact(w5.delta)+' USDT':'—'}</h2><p className="muted">{w5?.deltaPct!=null?`${w5.deltaPct}% of traded value`:''}</p></article>
    <article><small>ABSORPTION (HEURISTIC)</small><h2>{ABS[d.flow.absorption.state]??d.flow.absorption.state}</h2><p className="muted">{d.flow.absorption.detail}</p></article>
   </section>
   <section className="two stretch">
    <article><div className="sectionhead"><div><h2>Resting orders by price</h2><p>Size waiting within ±{d.book.rangePct}% of the mid price, in {compact(d.book.ladder.step)}-wide steps (USDT value). Longer, brighter bars = more size.</p></div></div><Ladder d={d}/></article>
    <article><h2>Depth imbalance</h2><p>Buy-side minus sell-side resting size, as a share of both. Positive means more size waiting to buy.</p>
     <table className="heat"><thead><tr><th>Within</th><th>Bids</th><th>Asks</th><th>Imbalance</th></tr></thead><tbody>
      {d.book.bands.map(b=><tr key={b.pct}><td>±{b.pct}%</td><td className="num">{compact(b.bid)}</td><td className="num">{compact(b.ask)}</td><td><span className="imb"><i className={(b.imbalance??0)>=0?'pos':'neg'} style={{width:Math.min(50,Math.abs(b.imbalance??0)*50)+'%',[(b.imbalance??0)>=0?'left':'right']:'50%'}}/></span> <b className={(b.imbalance??0)>=0?'up':'down'}>{b.imbalance==null?'—':(b.imbalance>0?'+':'')+b.imbalance.toFixed(2)}</b></td></tr>)}</tbody></table>
     <h3>Largest walls</h3><p className="muted">A wall is a price band holding at least 3× the typical size. They can vanish at any moment.</p>
     <table><thead><tr><th>Side</th><th>Price</th><th>Size (USDT)</th><th>From mid</th><th>× typical</th></tr></thead><tbody>
      {[...d.book.walls.ask.map(w=>['Sell',w] as const),...d.book.walls.bid.map(w=>['Buy',w] as const)].map(([s,w])=><tr key={s+w.price}><td className={s==='Buy'?'up':'down'}>{s}</td><td className="num">{px(w.price)}</td><td className="num">{compact(w.notional)}</td><td className="num">{w.distancePct}%</td><td className="num">{w.multiple}×</td></tr>)}
      {!d.book.walls.ask.length&&!d.book.walls.bid.length&&<tr><td colSpan={5} className="muted">No band stands out from the rest of the book.</td></tr>}</tbody></table></article>
   </section>
   <section className="two stretch">
    <article><h2>Who is hitting the market</h2><p>Per minute, aggressive buying minus aggressive selling over the last hour (green above the line = buyers, red = sellers), and the running total below.</p><DeltaChart m={d.flow.minutes}/>
     <table><thead><tr><th>Window</th><th>Aggressive buy</th><th>Aggressive sell</th><th>Delta</th></tr></thead><tbody>{d.flow.windows.map(w=><tr key={w.label}><td>{w.label}</td><td className="num">{compact(w.buy)}</td><td className="num">{compact(w.sell)}</td><td className={'num '+(w.delta>=0?'up':'down')}>{compact(w.delta)} {w.deltaPct!=null&&<small>({w.deltaPct}%)</small>}</td></tr>)}</tbody></table></article>
    <article><h2>Largest recent prints</h2><p>The biggest single trades in the latest {d.printSampleSeconds} seconds of activity. Side = who was the aggressor.</p>
     <table><thead><tr><th>Time (UTC)</th><th>Side</th><th>Price</th><th>Size (USDT)</th></tr></thead><tbody>{d.prints.map((p,i)=><tr key={i}><td>{new Date(p.time).toISOString().slice(11,19)}</td><td className={p.side==='buy'?'up':'down'}>{p.side==='buy'?'Buyer':'Seller'}</td><td className="num">{px(p.price)}</td><td className="num">{compact(p.notional)}</td></tr>)}
      {!d.prints.length&&<tr><td colSpan={4} className="muted">No trade data.</td></tr>}</tbody></table>
     <p className="muted">Single prints are small next to the whole market: one large order is usually split into many trades.</p></article>
   </section>
   {d.errors.length>0&&<article className="notice"><b>Partly unavailable:</b> {d.errors.join('; ')}</article>}
   <article><h2>How to read this page</h2><ul className="list">
    <li><b>Resting orders</b> are limit orders waiting for a match. Bigger bars mean more money queued at that price. Price often pauses near a large wall, but walls are cancelled and re-placed constantly.</li>
    <li><b>Imbalance</b> compares the two sides of the book. It describes the queue right now, and it is easily moved by one trader.</li>
    <li><b>Delta</b> is aggressive buying (market orders hitting the sell side) minus aggressive selling. A rising cumulative delta with a rising price is buyers in control; a rising price with falling cumulative delta is a weaker move.</li>
    <li><b>Absorption</b> flags one-sided aggressive volume that price failed to follow. It is a pattern from the last 5 minutes of candles, it can appear by chance in a quiet market, and it does not see hidden orders.</li>
    <li>Context matters: combine this with the strategy signals, the news calendar and your own risk limits. Test any idea on a demo account first.</li></ul>
    {d.notes.map(n=><p key={n} className="muted">{n}</p>)}</article>
  </>}
  <footer>Experimental market analysis for decision support, not investment advice. Source: public Binance spot data.</footer>
 </main></div>;
}
