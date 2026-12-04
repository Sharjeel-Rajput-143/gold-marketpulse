'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
const KEY='bs-mascot-motion';
export default function SharkMascot(){
 const path=usePathname();
 const [ready,setReady]=useState(false),[paused,setPaused]=useState(false),[reduced,setReduced]=useState(false);
 useEffect(()=>{
  const media=matchMedia('(prefers-reduced-motion: reduce)'),sync=()=>setReduced(media.matches);
  sync();try{setPaused(localStorage.getItem(KEY)==='paused')}catch{}setReady(true);
  media.addEventListener('change',sync);return()=>media.removeEventListener('change',sync);
 },[]);
 if(!ready||reduced||path==='/join'||path?.startsWith('/join/'))return null;
 return <><div className={'bs-swim-layer'+(paused?' bs-swim-paused':'')} aria-hidden="true"><div className="bs-swim-traveler"><img src="/blueshark-swim.svg" alt="" width="100" height="53"/><span className="bs-swim-bubble one"/><span className="bs-swim-bubble two"/></div></div>
 <button type="button" className="bs-motion-toggle" aria-pressed={paused} title={paused?'Show swimming shark':'Hide swimming shark'} aria-label={paused?'Show swimming shark':'Hide swimming shark'} onClick={()=>{const next=!paused;setPaused(next);try{localStorage.setItem(KEY,next?'paused':'playing')}catch{}}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{paused?<path d="m8 5 12 7-12 7Z"/>:<><path d="M9 5v14M15 5v14"/></>}</svg></button></>;
}
