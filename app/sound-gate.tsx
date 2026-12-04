'use client';
import {useEffect} from 'react';
import {installAutoUnlock,setSoundEnabled,useSound} from './sound';

/** Mounted once in the root layout: unlocks audio on the first interaction, and gives every page a speaker button. */
export default function SoundGate(){
 const {enabled,unlocked}=useSound();
 useEffect(()=>{installAutoUnlock();},[]);
 return <div className="soundgate">
  {enabled&&!unlocked&&<span className="soundhint" role="status">Sound is on. Click or tap anywhere once to activate it.</span>}
  <button type="button" className={'soundfab'+(enabled?'':' off')} onClick={()=>setSoundEnabled(!enabled)} aria-pressed={enabled}
   aria-label={enabled?'Sound on. Click to mute alerts':'Sound off. Click to turn alert sounds on'} title={enabled?'Alert sounds are on (click to mute)':'Alert sounds are off (click to turn on)'}>
   {enabled?'🔊':'🔇'}</button>
 </div>;
}
