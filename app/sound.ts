'use client';
import {useSyncExternalStore} from 'react';

/**
 * One sound system for the whole site. Sound is ON by default and the choice is remembered. Browsers only allow audio after the
 * visitor has interacted with the page once, so the audio engine unlocks automatically on the first click, tap or key press
 * anywhere (see installAutoUnlock). Until then alerts are silent and the speaker button shows that it is waiting.
 */
export type Kind='bull'|'bear'|'tp'|'sl'|'risk'|'regime'|'news'|'test';
const KEY='mp-sound';
let ctx:AudioContext|null=null,installed=false,version=0;
const listeners=new Set<()=>void>();
const emit=()=>{version++;listeners.forEach(f=>f());};

export const soundEnabled=()=>{try{return localStorage.getItem(KEY)!=='0';}catch{return true;}};
export const isUnlocked=()=>!!ctx&&ctx.state==='running';

export async function unlock():Promise<boolean>{
 try{
  const AC=window.AudioContext||(window as unknown as {webkitAudioContext:typeof AudioContext}).webkitAudioContext;
  ctx??=new AC();if(ctx.state!=='running')await ctx.resume();
 }catch{/* audio unavailable */}
 emit();return isUnlocked();
}
/** Call from a click handler so the browser accepts it as a user gesture. */
export function setSoundEnabled(on:boolean){
 try{localStorage.setItem(KEY,on?'1':'0');}catch{/* storage blocked */}
 emit();if(on)void unlock().then(ok=>{if(ok)play('test');});
}
export function installAutoUnlock(){
 if(installed||typeof window==='undefined')return;installed=true;
 const events=['pointerdown','keydown','touchstart','click'] as const;
 const handler=()=>{void unlock().then(ok=>{if(ok)events.forEach(e=>window.removeEventListener(e,handler,true));});};
 events.forEach(e=>window.addEventListener(e,handler,{capture:true,passive:true}));
}
const TONES:Record<Kind,{f:number[];type:OscillatorType}>={
 bull:{f:[523,784],type:'sine'},bear:{f:[784,523],type:'sine'},tp:{f:[660,880,1100],type:'triangle'},sl:{f:[300,220],type:'sawtooth'},
 risk:{f:[440,440,440],type:'square'},regime:{f:[392,330],type:'triangle'},news:{f:[600,720],type:'sine'},test:{f:[523,659,784],type:'sine'},
};
/** A different short tone per alert category, generated with the Web Audio API (no audio files). */
export function play(kind:Kind){
 if(!ctx||ctx.state!=='running'||!soundEnabled())return;
 const {f,type}=TONES[kind];let t=ctx.currentTime;
 for(const hz of f){
  const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=hz;
  g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.12,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.2);
  o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+.22);t+=.2;
 }
}
const subscribe=(f:()=>void)=>{listeners.add(f);const s=(e:StorageEvent)=>{if(e.key===KEY)f();};window.addEventListener('storage',s);return()=>{listeners.delete(f);window.removeEventListener('storage',s);};};
/** React hook: {enabled, unlocked}. Server render assumes "on, not yet unlocked". */
export function useSound(){
 const snap=()=>`${soundEnabled()?1:0}${isUnlocked()?1:0}${version}`;
 const s=useSyncExternalStore(subscribe,snap,()=>'100');
 return {enabled:s[0]==='1',unlocked:s[1]==='1'};
}
