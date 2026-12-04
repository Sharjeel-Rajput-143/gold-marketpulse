'use client';
import {useEffect,useState} from 'react';
import ToolbarIcon from './toolbar-icon';

type Theme='light'|'dark';
/** Switches between light and dark. The choice is saved; with no saved choice the OS preference is followed live. */
export default function ThemeToggle(){
 const [theme,setTheme]=useState<Theme|null>(null);
 useEffect(()=>{
  const current=()=>(document.documentElement.dataset.theme==='light'?'light':'dark') as Theme;
  setTheme(current());
  const mq=matchMedia('(prefers-color-scheme: light)');
  const onSystem=()=>{if(!localStorage.getItem('mp-theme')){const t:Theme=mq.matches?'light':'dark';document.documentElement.dataset.theme=t;setTheme(t);}};
  mq.addEventListener('change',onSystem);return()=>mq.removeEventListener('change',onSystem);
 },[]);
 const next:Theme=theme==='light'?'dark':'light';
 return <button type="button" className="themetoggle icon-control" aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`} disabled={!theme}
  onClick={()=>{document.documentElement.dataset.theme=next;try{localStorage.setItem('mp-theme',next);}catch{}setTheme(next);}}>
  <ToolbarIcon name={next==='dark'?'moon':'sun'}/></button>;
}
