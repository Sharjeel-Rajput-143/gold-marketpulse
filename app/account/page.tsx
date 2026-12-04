'use client';
import Link from 'next/link';
import {useCallback,useEffect,useState} from 'react';
import ThemeToggle from '../theme-toggle';
import LoadingSkeleton from '../loading-skeleton';
type Order={id:string;status:string;created_at:string;checkout_url:string|null};
type Account={configured:boolean;required:boolean;checkout:boolean;user:{email:string;expiresAt:string|null;active:boolean}|null;orders?:Order[]};
async function request(path:string,body?:object){
 const r=await fetch(path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const j=await r.json();if(!r.ok)throw Error(j.error??'Request failed');return j;
}
export default function AccountPage(){
 const [data,setData]=useState<Account|null>(null),[mode,setMode]=useState<'login'|'signup'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState('');
 const load=useCallback(async()=>{try{setData(await request('/api/account'));setError('');}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{void load()},[load]);
 async function action(path:string,body:object,name:string){
  setBusy(name);setMessage('');setError('');
  try{const result=await request(path,body);if(result.url){window.location.assign(result.url);return;}
   if(body&&'action' in body&&body.action==='signup'){setMessage(result.message);setMode('login');}
   else{await load();setMessage(result.paid?'Payment confirmed. Membership active.':result.message??'');}
   setPassword('');
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 return <main className="smp-public smp-account"><header className="smp-top"><Link href="/join" className="smp-brand">◈ SharkMarketPulse</Link><ThemeToggle/></header>
 <article className="smp-accountcard"><small>MEMBERSHIP</small><h1>{data?.user?'Your account':'Unlock SharkMarketPulse'}</h1><p>$4.99 / 30 days · 4.99 USDT · Manual renewal</p>
 {error&&<p role="alert" className="warning">{error}</p>}{message&&<p role="status">{message}</p>}
 {!data&&!error&&<LoadingSkeleton kind="lines" label="Loading account"/>}
 {!data&&error&&<button onClick={()=>void load()}>Retry</button>}
 {data&&!data.configured&&<><p>Account registration and checkout are not configured yet. No payment can be collected.</p>{!data.required&&<Link className="smp-primary" href="/">Open free preview</Link>}</>}
 {data?.configured&&!data.user&&<form className="smp-form" onSubmit={e=>{e.preventDefault();void action('/api/account',{action:mode,email,password},mode)}}>
 <label>Email<input type="email" autoComplete="email" value={email} required onChange={e=>setEmail(e.target.value)}/></label>
 <label>Password<input type="password" minLength={10} maxLength={128} autoComplete={mode==='signup'?'new-password':'current-password'} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <button className="smp-primary" disabled={!!busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button>
 <button type="button" disabled={!!busy} onClick={()=>{setMode(mode==='login'?'signup':'login');setError('');}}>{mode==='login'?'Create a new account':'Already registered? Sign in'}</button>
 <small>Email confirmation required. Never enter your exchange account password here.</small></form>}
 {data?.user&&<><div className="smp-membershipstatus"><div><strong>{data.user.email}</strong><p>{data.user.active?'Active until '+new Date(data.user.expiresAt!).toLocaleDateString():'No active subscription'}</p></div>{data.user.active&&<Link href="/" className="smp-primary">Open terminal ↗</Link>}</div>
 <div className="smp-payment"><h2>{data.user.active?'Renew access':'Activate access'}</h2><p>Pay 4.99 USDT for 30 days. Your access is activated only after Binance confirms the payment.</p>
 <button className="smp-primary" disabled={!data.checkout||!!busy} onClick={()=>void action('/api/membership',{action:'create'},'checkout')}>{busy==='checkout'?'Creating checkout…':'Binance Pay · 4.99 USDT'}</button>
 {!data.checkout&&<small>Checkout is not enabled or not available in your region.</small>}<small>Bybit Pay · Not enabled</small></div>
 <h2>Payment history</h2>{!data.orders?.length?<p>No orders yet.</p>:data.orders.map(o=><div className="smp-order" key={o.id}><div><strong>{o.status==='paid'?'Confirmed':'Pending verification'}</strong><small>{new Date(o.created_at).toLocaleString()} · 4.99 USDT · {o.id.slice(0,8)}</small></div>{o.status!=='paid'&&<div className="smp-actions">{o.checkout_url&&<a href={o.checkout_url} rel="noreferrer">Open checkout</a>}<button disabled={!!busy} onClick={()=>void action('/api/membership',{action:'verify',id:o.id},o.id)}>{busy===o.id?'Checking…':'Verify payment'}</button></div>}</div>)}
 <button disabled={!!busy} onClick={()=>void action('/api/account',{action:'logout'},'logout')}>Sign out</button></>}
 <p><Link href="/membership-info">Membership information</Link> · <Link href="/join">Back to pricing</Link></p></article></main>;
}
