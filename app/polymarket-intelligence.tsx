'use client';
import {useEffect,useState} from 'react';
type Market={id:string;question:string;outcomes:{name:string;probability:number|null}[];volume:number|null;liquidity:number|null;endDate:string|null;url:string};
type Response={markets:Market[];scanned?:number;updatedAt?:string;error?:string};
function Remaining({date,now}:{date:string|null;now:number}){
 if(!date||!Number.isFinite(Date.parse(date)))return <span>End time unavailable</span>;
 const diff=Date.parse(date)-now;
 if(diff<=0)return <span>Market closing or closed</span>;
 const seconds=Math.floor(diff/1000),days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),secs=seconds%60;
 return <strong aria-label="Time remaining">{days>0?days+'d ':''}{String(hours).padStart(2,'0')}:{String(minutes).padStart(2,'0')}:{String(secs).padStart(2,'0')}</strong>;
}
export default function PolymarketIntelligence(){
 const [state,setState]=useState<Response|null>(null),[now,setNow]=useState(Date.now()),[loading,setLoading]=useState(true);
 useEffect(()=>{
  let mounted=true;
  async function load(){try{const response=await fetch('/api/polymarket',{cache:'no-store'});const json:Response=await response.json();if(mounted)setState(response.ok?json:{markets:[],error:json.error||'Feed unavailable'});}catch{if(mounted)setState({markets:[],error:'Unable to connect to prediction markets'});}finally{if(mounted)setLoading(false);}}
  void load();const refresh=setInterval(()=>void load(),60000);const clock=setInterval(()=>setNow(Date.now()),1000);
  return()=>{mounted=false;clearInterval(refresh);clearInterval(clock);};
 },[]);
 return <article id="prediction-markets" aria-label="Prediction market expectations">
  <div className="sectionhead"><div><h2>Upcoming news expectations</h2><p>Public Polymarket probabilities · refreshed every minute · countdowns update every second</p></div></div>
  {loading&&!state&&<p>Loading public prediction markets…</p>}
  {state?.error&&<p role="status">Prediction markets temporarily unavailable: {state.error}. Economic news remains available below.</p>}
  {state&&!state.error&&state.markets.length===0&&<p>No matching macro markets found in the latest {state.scanned??0} public markets. This is not a prediction of no news.</p>}
  {state?.markets.map(m=><div className="item" key={m.id} style={{padding:'14px 0'}}>
   <small>Prediction market · <Remaining date={m.endDate} now={now}/></small>
   <a href={m.url} target="_blank" rel="noopener noreferrer">{m.question} ↗</a>
   <div className="badges">{m.outcomes.map(o=><span key={o.name} className="badge">{o.name}: {o.probability===null?'N/A':(o.probability*100).toFixed(1)+'%'}</span>)}</div>
   <small>Volume: {m.volume===null?'N/A':'$'+Math.round(m.volume).toLocaleString('en-US')} · Liquidity: {m.liquidity===null?'N/A':'$'+Math.round(m.liquidity).toLocaleString('en-US')}</small>
  </div>)}
  <p className="muted">These are market-implied expectations, not verified economic forecasts or automatic BUY/SELL signals. Market end time may differ from the actual economic release time.</p>
 </article>;
}
