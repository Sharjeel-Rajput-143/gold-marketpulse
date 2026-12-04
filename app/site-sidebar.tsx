'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect,useId,useRef,useState} from 'react';
const groups=[
 ['Market intelligence',[['/','Overview'],['/gold-outlook','Gold outlook'],['/markets','Markets']]],
 ['News & alerts',[['/calendar','Calendar'],['/news','Headlines'],['/alerts','Alerts']]],
 ['Sessions',[['/sessions/asian','Asian session'],['/sessions/new-york','New York session']]],
 ['Tools',[['/strategies','Strategies'],['/orderflow','Order flow'],['/scripts','Chart scripts']]],
 ['Membership',[['/join','Pricing'],['/account','My account']]],
 ['Administration',[['/admin','Operations']]]
] as const;
export default function SiteSidebar({alertCount=0}:{alertCount?:number}){
 const path=usePathname(),[open,setOpen]=useState(false),id=useId(),toggle=useRef<HTMLButtonElement>(null);
 useEffect(()=>{setOpen(false)},[path]);
 return <aside className="site-sidebar" onKeyDown={e=>{if(e.key==='Escape'&&open){setOpen(false);toggle.current?.focus();}}}>
 <div className="site-brandrow"><Link href="/" className="brand" onClick={()=>setOpen(false)}>◈ SharkMarketPulse</Link><button ref={toggle} type="button" className="site-menu-toggle" aria-controls={id} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Close ×':'Menu ☰'}</button></div>
 <nav id={id} aria-label="Main navigation" className={'site-nav'+(open?' is-open':'')}>{groups.map(([label,links])=><div key={label} className="site-nav-group"><small>{label}</small>{links.map(([href,title])=>{const active=href==='/admin'?(path===href||path?.startsWith('/admin/')):path===href;return <Link key={href} href={href} aria-current={active?'page':undefined} className={active?'active':''} onClick={()=>setOpen(false)}>{title}{href==='/alerts'&&alertCount>0&&<span className="count">{alertCount}</span>}</Link>})}</div>)}</nav>
 <div className="sidefoot">Reference data · Research only</div></aside>
}
