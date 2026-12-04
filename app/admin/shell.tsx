'use client';
import {useCallback,useEffect,useState,type ReactNode} from 'react';
import ThemeToggle from '../theme-toggle';
import Brand from '../brand';

export type Call=(path:string,init?:{method?:string;body?:unknown})=>Promise<any>;
const LINKS=[['/admin','Overview'],['/admin/membership','Membership'],['/admin/sources','Sources'],['/admin/events','Calendar events'],['/admin/strategies','Strategies'],['/admin/scripts','Script orders'],['/admin/rules','Analysis rules'],['/admin/logs','Logs']];
export const ago=(v?:string|null)=>{if(!v)return '—';const s=Math.round((Date.now()-Date.parse(v))/1000);return s<60?`${s}s ago`:s<3600?`${Math.round(s/60)}m ago`:s<86400?`${Math.round(s/3600)}h ago`:`${Math.round(s/86400)}d ago`;};
export const until=(v?:string|null)=>{if(!v)return '—';const s=Math.round((Date.parse(v)-Date.now())/1000);return s<=0?'due':s<60?`in ${s}s`:s<3600?`in ${Math.round(s/60)}m`:`in ${(s/3600).toFixed(1)}h`;};

/**
 * Admin frame. The token is kept in sessionStorage (cleared when the tab closes) and sent only as an Authorization header
 * to this app's own /api/admin routes. This is a single-owner access gate, not multi-user authentication.
 */
export function AdminShell({title,sub,active,children}:{title:string;sub:string;active:string;children:(ctx:{call:Call;ready:boolean})=>ReactNode}){
 const [token,setToken]=useState(''),[draft,setDraft]=useState(''),[ready,setReady]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const t=sessionStorage.getItem('mp-admin')||'';if(t){setToken(t);setReady(true);}},[]);
 const call=useCallback<Call>(async(path,init)=>{
  const r=await fetch(path,{method:init?.method??'GET',cache:'no-store',headers:{Authorization:'Bearer '+token,...(init?.body?{'Content-Type':'application/json'}:{})},body:init?.body?JSON.stringify(init.body):undefined});
  const j=await r.json().catch(()=>({}));
  if(r.status===401){setReady(false);sessionStorage.removeItem('mp-admin');throw Error('Access denied. Check the token.');}
  if(!r.ok)throw Error(j.error||`Request failed (${r.status})`);
  return j;
 },[token]);
 return <main className="admin">
  <Brand/><a href="/">← Dashboard</a>
  <header><div><small>ADMIN · PRIVATE</small><h1>{title}</h1><p>{sub}</p></div><ThemeToggle/></header>
  <nav className="adminnav" aria-label="Administration">{LINKS.map(([h,t])=><a key={h} href={h} className={active===h?'active':''} aria-current={active===h?'page':undefined}>{t}</a>)}</nav>
  {!ready?<article><form onSubmit={e=>{e.preventDefault();if(draft.length<20){setError('Token must be at least 20 characters');return;}sessionStorage.setItem('mp-admin',draft);setToken(draft);setReady(true);setError('');}}>
    <input type="password" aria-label="Admin token" autoComplete="off" placeholder="Admin token" value={draft} onChange={e=>setDraft(e.target.value)}/><button>Unlock</button></form>{error&&<p className="warning">{error}</p>}
    <p>Access token is stored in this tab only.</p></article>
   :<>{children({call,ready})}<p><button onClick={()=>{sessionStorage.removeItem('mp-admin');setReady(false);setToken('');}}>Lock</button></p></>}
 </main>;
}
export function useLoad<T>(call:Call,path:string){
 const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{setBusy(true);try{setData(await call(path));setError('');}catch(e){setError(String((e as Error).message));}finally{setBusy(false);}},[call,path]);
 useEffect(()=>{void load();},[load]);
 return {data,error,busy,load,setError};
}
