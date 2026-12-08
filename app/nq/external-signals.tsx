'use client';
import {useEffect,useRef,useState} from 'react';

/** External Signal Consensus: informational only, never connected to order execution. Public view without a token (Twelve Data left out); the owner's admin token adds every provider. */
type Tf='M1'|'M5'|'M15'|'M30'|'H1'|'H4'|'D1';
const TFS:Tf[]=['M1','M5','M15','M30','H1','H4','D1'],PRIORITY:Tf[]=['M5','M15','H1'];
type Group={score:number|null;rating:string;counts:{buy:number;sell:number;neutral:number}}|null;
type Reading={provider:string;instrument:string;timeframe:Tf;rating:string;score:number|null;providerRating:string|null;providerScore:number|null;ma:Group;oscillators:Group;counts:{buy:number;sell:number;neutral:number}|null;excluded:string[];
 indicators:Record<string,number|null>|null;levels:{pivots:{pp:number;r1:number;r2:number;r3:number;s1:number;s2:number;s3:number}|null;support:number[];resistance:number[]}|null;
 providerTimestamp:number|null;fetchedAt:number;status:string;lagMs:number|null;price:number|null;reason?:string};
type Provider={provider:string;label:string;instrument:string|null;market:string;external:boolean;available:boolean;reason?:string;readings:Record<Tf,Reading>};
type Cons={timeframe:Tf;published:boolean;reason?:string;score:number|null;label:string|null;sources:{provider:string;rating:string;score:number;weight:number;status:string}[];excluded:{provider:string;reason:string}[];bullish:number;bearish:number;neutral:number;agreementPct:number|null;status:string;lastProviderTimestamp:number|null};
type Payload={generatedAt:number;notice:string;providers:Provider[];consensus:{byTimeframe:Record<Tf,Cons>;overall:{published:boolean;label:string|null;score:number|null;timeframes:Tf[];status:string;reason?:string};exnessReference:Record<Tf,{rating:string;score:number|null;status:string}>};
 exnessEma:{direction:string;reason:string;at:number|null}|null;access:{provider:string;url:string;status:string;summary:string}[];quote:{bid:number;ask:number|null;spread:number|null;via:string;stale:boolean;at:number;source:string}|null;historyRecorded:number};

const GREEN='#1f9d55',RED='#d64545',GRAY='#7b8190';
const tone=(v:number|null|undefined)=>v===null||v===undefined?GRAY:v>0?GREEN:v<0?RED:GRAY;
const label=(r:string)=>r==='UNAVAILABLE'?'—':r.replace('_',' ');
const stat=(s:string)=>s==='LIVE'?GREEN:s==='DELAYED'?'#c98a1b':s==='STALE'?RED:GRAY;
const fx=(n:number|null|undefined,d=2)=>n===null||n===undefined?'—':n.toLocaleString(undefined,{maximumFractionDigits:d});
const time=(t:number|null)=>t===null?'—':new Date(t).toLocaleString([], {hour12:false,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});

function Badge({text,color,title}:{text:string;color:string;title?:string}){return <span title={title} style={{display:'inline-block',padding:'1px 6px',borderRadius:4,fontSize:12,fontWeight:600,color:'#fff',background:color,whiteSpace:'nowrap'}}>{text}</span>;}
function Status({s}:{s:string}){return <span style={{fontSize:11,fontWeight:700,color:stat(s)}}>{s}</span>;}

export default function ExternalSignals({token='',initial}:{token?:string;initial?:unknown}){
 const [data,setData]=useState<Payload|null>((initial as Payload|undefined)??null),[err,setErr]=useState(''),[tf,setTf]=useState<Tf>('M15'),[quote,setQuote]=useState<Payload['quote']>((initial as Payload|undefined)?.quote??null);
 const tokenRef=useRef(token);tokenRef.current=token;
 const auth=():Record<string,string>=>tokenRef.current?{Authorization:'Bearer '+tokenRef.current}:{};
 useEffect(()=>{
  let on=true,busy=false;
  const load=async()=>{if(busy)return;busy=true;try{
   const r=await fetch('/api/nq/external-signals',{headers:auth(),cache:'no-store'});
   if(!r.ok)throw Error(r.status===401?'Owner token rejected':'External signals unavailable');
   const j=await r.json() as Payload;if(on){setData(j);setQuote(j.quote);setErr('');}
  }catch(e){if(on)setErr(e instanceof Error?e.message:'Failed');}finally{busy=false;}};
  void load();const t=setInterval(load,30000);return()=>{on=false;clearInterval(t);};
 },[]);
 useEffect(()=>{
  let on=true,busy=false;
  const q=async()=>{if(busy)return;busy=true;try{const r=await fetch('/api/nq/external-signals?quote=1',{headers:auth(),cache:'no-store'});if(r.ok){const j=await r.json();if(on&&j.quote)setQuote(j.quote);}}catch{/* keep last */}finally{busy=false;}};
  const t=setInterval(q,3000);return()=>{on=false;clearInterval(t);};
 },[]);

 const box:React.CSSProperties={border:'1px solid rgba(128,128,128,.35)',borderRadius:8,padding:12,margin:'12px 0'};
 const th:React.CSSProperties={textAlign:'left',padding:'4px 6px',fontSize:12,whiteSpace:'nowrap',borderBottom:'1px solid rgba(128,128,128,.3)'};
 const td:React.CSSProperties={padding:'4px 6px',fontSize:13,verticalAlign:'top'};
 if(!data)return <article style={box}><h2>External Signal Consensus</h2><p>{err||'Loading external signals…'}</p></article>;
 const ov=data.consensus.overall,cons=data.consensus.byTimeframe[tf];
 const order=['live-index','investing','twelve-data','exness'];
 const providers=[...data.providers].sort((a,b)=>order.indexOf(a.provider)-order.indexOf(b.provider));
 const ordered=TFS,unavailable=providers.filter(p=>!p.available),withData=providers.filter(p=>p.readings[tf].rating!=='UNAVAILABLE');
 const overallStatus=ov.published?ov.status:'UNAVAILABLE';

 return <article style={box}>
  <h2 style={{marginTop:0}}>External Signal Consensus</h2>
  <p style={{margin:'0 0 8px',fontSize:13}}>{data.notice}</p>
  <div style={{display:'flex',flexWrap:'wrap',gap:12,alignItems:'center',marginBottom:8}}>
   <div><small>Overall external direction</small><div>{ov.published&&ov.label?<Badge text={ov.label} color={tone(ov.score)}/>:<Badge text="NOT PUBLISHED" color={GRAY}/>} <Status s={overallStatus}/></div>
    <small>{ov.published?`mean of published ${ov.timeframes.join(', ')} consensus`:ov.reason}</small></div>
   <div><small>Exness EMA 9/20 (bot signal)</small><div>{data.exnessEma?<Badge text={data.exnessEma.direction} color={data.exnessEma.direction==='BUY'?GREEN:data.exnessEma.direction==='SELL'?RED:GRAY}/>:<Badge text="—" color={GRAY}/>}</div></div>
   <div><small>Exness USTEC CFD (broker, execution price)</small><div>{quote?`${fx(quote.bid)} / ${fx(quote.ask)}`:'—'} {quote&&<small>· {quote.via}{quote.stale?' · stale':''}</small>}</div></div>
   <div><small>Last updated</small><div>{time(data.generatedAt)}</div></div>
  </div>
  <p style={{margin:'0 0 8px',fontSize:12}}>External providers use NQ futures / Nasdaq-100 data; the Exness rating uses USTEC CFD candles. They are different prices and are never mixed.</p>

  <div style={{overflowX:'auto'}}>
  <table style={{borderCollapse:'collapse',width:'100%',minWidth:560}}>
   <thead><tr><th style={th}>Source</th>{ordered.map(t=><th key={t} style={{...th,cursor:'pointer',background:t===tf?'rgba(128,128,128,.18)':undefined}} onClick={()=>setTf(t)} title={PRIORITY.includes(t)?'Priority timeframe':''}>{PRIORITY.includes(t)?<strong>{t}</strong>:t}</th>)}</tr></thead>
   <tbody>
    {providers.map(p=><tr key={p.provider}>
     <td style={{...td,minWidth:130,maxWidth:190}} title={p.reason}><strong>{p.label}</strong><br/><small>{p.external?'external':'reference (broker CFD)'}{!p.available?' · unavailable':''}</small></td>
     {ordered.map(t=>{const x=p.readings[t];return <td key={t} style={{...td,background:t===tf?'rgba(128,128,128,.12)':undefined}} title={x.reason??`${x.providerRating??''} · provider time ${time(x.providerTimestamp)}`}>
      {x.rating==='UNAVAILABLE'?<Badge text="—" color={GRAY} title={x.reason}/>:<><Badge text={label(x.rating)} color={tone(x.score)}/><br/><Status s={x.status}/></>}</td>;})}
    </tr>)}
    <tr style={{borderTop:'2px solid rgba(128,128,128,.4)'}}>
     <td style={td}><strong>External consensus</strong><br/><small>≥2 valid external sources</small></td>
     {ordered.map(t=>{const c=data.consensus.byTimeframe[t];return <td key={t} style={{...td,background:t===tf?'rgba(128,128,128,.12)':undefined}} title={c.reason}>
      {c.published&&c.label?<><Badge text={c.label} color={tone(c.score)}/><br/><small>{c.agreementPct}% agree</small> <Status s={c.status}/></>:<Badge text="—" color={GRAY} title={c.reason}/>}</td>;})}
    </tr>
   </tbody>
  </table>
  </div>

  {unavailable.length>0&&<ul style={{margin:'8px 0 0',paddingLeft:18,fontSize:12}}>{unavailable.map(p=><li key={p.provider}><strong>{p.label}:</strong> {p.reason}</li>)}</ul>}

  <h3 style={{marginBottom:4}}>{tf} detail</h3>
  <p style={{margin:'0 0 6px',fontSize:13}}>
   {cons.published&&cons.label?<>Consensus <Badge text={cons.label} color={tone(cons.score)}/> score {fx(cons.score,2)} · bullish {cons.bullish} · bearish {cons.bearish} · neutral {cons.neutral} · provider agreement {cons.agreementPct}% (agreement between sources, not a probability of success) · <Status s={cons.status}/></>:<>No consensus: {cons.reason}</>}
   {cons.excluded.filter(e=>!unavailable.some(u=>u.provider===e.provider)).length>0&&<><br/><small>Excluded: {cons.excluded.filter(e=>!unavailable.some(u=>u.provider===e.provider)).map(e=>`${e.provider} (${e.reason})`).join('; ')}</small></>}
  </p>
  <div style={{overflowX:'auto'}}>
  <table style={{borderCollapse:'collapse',width:'100%',minWidth:760}}>
   <thead><tr>{['Provider / instrument','Rating','MAs','Oscillators','B / S / N','RSI 14','MACD hist','ADX','ATR','CCI','MA20/50/100','Support','Resistance','Pivots (PP, R1, S1)','Provider time','Fetched','Status'].map(h=><th key={h} style={th}>{h}</th>)}</tr></thead>
   <tbody>
    {withData.length===0&&<tr><td style={td} colSpan={17}>No provider has data for {tf}.</td></tr>}
    {withData.map(p=>{const x=p.readings[tf],i=x.indicators,l=x.levels;
     const above=i&&x.price!==null?[i.sma20,i.sma50,i.sma100].filter(v=>v!==null&&x.price!==null&&x.price>(v as number)).length:null;
     const maDir=above===null?'—':above===3?'above all (bullish)':above===0?'below all (bearish)':`above ${above}/3`;
     return <tr key={p.provider} style={{borderTop:'1px solid rgba(128,128,128,.2)'}}>
      <td style={{...td,minWidth:120}}><strong>{p.label}</strong><br/><small>{x.instrument}</small></td>
      <td style={{...td,minWidth:120}}><Badge text={label(x.rating)} color={tone(x.score)}/><br/><small>{x.providerRating}</small>{x.excluded.length>0&&<><br/><small title={x.excluded.join('; ')}>{x.excluded.length} excluded</small></>}</td>
      <td style={td}>{x.ma?<Badge text={label(x.ma.rating)} color={tone(x.ma.score)}/>:'—'}</td>
      <td style={td}>{x.oscillators?<Badge text={label(x.oscillators.rating)} color={tone(x.oscillators.score)}/>:'—'}</td>
      <td style={td}>{x.counts?`${x.counts.buy} / ${x.counts.sell} / ${x.counts.neutral}`:'—'}</td>
      <td style={td}>{fx(i?.rsi14,1)}</td><td style={td}>{fx(i?.macdHist,2)}</td><td style={td}>{fx(i?.adx14,1)}</td><td style={td}>{fx(i?.atr14,1)}</td><td style={td}>{fx(i?.cci20,0)}</td>
      <td style={td}>{maDir}</td>
      <td style={td}>{l&&l.support.length?l.support.map(v=>fx(v)).join(', '):'—'}</td><td style={td}>{l&&l.resistance.length?l.resistance.map(v=>fx(v)).join(', '):'—'}</td>
      <td style={td}>{l?.pivots?`${fx(l.pivots.pp)}, ${fx(l.pivots.r1)}, ${fx(l.pivots.s1)}`:'—'}</td>
      <td style={td}>{time(x.providerTimestamp)}</td><td style={td}>{time(x.fetchedAt)}</td>
      <td style={td}><Status s={x.status}/></td>
     </tr>;})}
   </tbody>
  </table>
  </div>
  <p style={{fontSize:12,margin:'8px 0 0'}}>Ratings are normalised to +2 strong buy · +1 buy · 0 neutral · −1 sell · −2 strong sell. LIVE = newest closed candle is current; DELAYED = up to 30 minutes behind; STALE sources are excluded from consensus. Provider time is separate from fetch time.</p>
  <details style={{marginTop:8}}><summary>Provider access report</summary>
   <ul style={{fontSize:13}}>{data.access.map(a=><li key={a.provider}><strong>{a.provider}</strong> — {a.status}: {a.summary}</li>)}</ul>
  </details>
 </article>;
}
