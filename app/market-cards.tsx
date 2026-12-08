'use client';
import {useEffect,useState} from 'react';
import PressureHeatmap from './pressure-heatmap';
type Asset='GOLD'|'BTC'|'NASDAQ'|'XAG';
type Data={source:string;at:number|null;momentum:{minutes:number;pct:number|null}[];pairs:{asset:Asset;r:number|null;n:number;stale:boolean}[]};
const names:Record<Asset,string>={GOLD:'Gold',BTC:'Bitcoin',NASDAQ:'NASDAQ',XAG:'Silver'};
export default function MarketCards({asset}:{asset:Asset}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false);
 useEffect(()=>{let active=true;let busy=false;const load=async()=>{if(busy)return;busy=true;try{const r=await fetch('/api/market-cards?asset='+asset,{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();if(active){setData(d);setError(false);}}catch{if(active){setData(null);setError(true);}}finally{busy=false;}};void load();const timer=setInterval(load,120000);return()=>{active=false;clearInterval(timer);};},[asset]);
 return <section className="two stretch" aria-label={names[asset]+' heatmap and hedging correlations'} style={{marginTop:12}}>
 <PressureHeatmap key={asset} asset={asset}/>
 <article><h3>Hedging correlations</h3><small>5m log returns · up to 288 matched intervals</small>{(data?.pairs??(Object.keys(names) as Asset[]).filter(k=>k!==asset).map(k=>({asset:k,r:null,n:0,stale:true}))).map(p=><div key={p.asset} style={{marginTop:9}}><div style={{display:'flex',justifyContent:'space-between',fontSize:12}}><strong>{names[p.asset]}</strong><span>{p.r===null?'—':p.r.toFixed(2)} · {p.n} pairs{p.stale?' · stale/unavailable':''}</span></div><div style={{height:12,position:'relative',background:'rgba(128,128,128,.12)',borderRadius:4}}><span style={{position:'absolute',left:'50%',height:'100%',width:1,background:'currentColor',opacity:.5}}/>{p.r!==null&&<span style={{position:'absolute',height:'100%',left:(p.r<0?50+p.r*50:50)+'%',width:Math.abs(p.r)*50+'%',background:p.r<0?'#2563eb':'#d97706',opacity:p.stale?.4:1,borderRadius:3}}/>}</div></div>)}<div style={{display:'flex',justifyContent:'space-between',fontSize:11,marginTop:4}}><span>−1 inverse</span><span>0</span><span>+1 together</span></div><p className="muted">Historical correlation, not a hedge ratio or trade recommendation. Minimum 60 pairs.</p></article>
 <small style={{gridColumn:'1/-1'}}>Correlation source: Yahoo Finance futures / BTC spot, not Exness. Refreshes every 2 minutes; correlations can change.</small></section>;
}