'use client';
import Link from 'next/link';
import {useState} from 'react';
import LiveMarketChart from './live-market-chart';
import EventReleaseClock from './event-release-clock';
import {eventSortTime,eventDayEnd} from '../lib/event-clock';
import type {Snapshot,TechSnapshot,Asset} from '../lib/types';
import type {ChartInterval} from '../lib/live-chart';
export function OverviewHero({data,tech,now,alertCount,error}:{data:Snapshot|null;tech:TechSnapshot|null;now:number;alertCount:number;error:string}){
 const valid=tech?.items.filter(i=>!('error'in i)&&!i.notes.some(n=>n.toLowerCase().includes('stale'))&&now-Date.parse(i.at)>=0&&now-Date.parse(i.at)<180000)??[];
 const next=(data?.events??[]).filter(e=>e.impact==='HIGH'&&e.status==='upcoming'&&!e.stale&&eventDayEnd(e)>now).sort((a,b)=>eventSortTime(a)-eventSortTime(b))[0];
 return <section className="ov-hero"><div className="ov-hero-copy"><div className="ov-brandline"><img src="/blueshark-mark.svg" width="44" height="44" alt=""/><span><small>BLUESHARK MARKETPULSE</small><strong>Trading intelligence terminal</strong></span></div><h2>See the market.<br/><span>Understand the setup.</span></h2><p>Live candles, market context and rule-based strategy research for gold and Bitcoin — in one workspace.</p><div className="ov-actions"><Link className="smp-primary" href="/strategies?asset=GOLD&tf=M15">Explore strategy signals ↗</Link><Link className="ov-secondary" href="/join">Explore BlueShark Pro</Link></div><div className="ov-metrics"><div><small>Market coverage</small><strong>GOLD · BTC</strong></div><div><small>Fresh technical views</small><strong>{tech?valid.length:'—'}</strong></div><div><small>Saved alerts</small><strong>{alertCount}</strong></div></div></div><div className="ov-hero-event"><small className="ov-kicker">NEXT HIGH-IMPACT EVENT</small>{next?<><h3>{next.title}</h3><EventReleaseClock event={next} now={now} stale={!!error}/><Link href="/calendar" className="text-link">Prepare with the calendar ↗</Link></>:<><h3>{!data&&!error?'Loading economic calendar':'No upcoming event confirmed'}</h3><p>{error?'Calendar refresh failed.':'Coverage depends on official sources.'}</p><Link href="/calendar" className="text-link">View calendar ↗</Link></>}<div className="ov-method"><strong>Plan before reacting</strong><p>Check the news, confirm closed candles and review risk before interpreting a setup.</p></div></div></section>;
}
export function OverviewLiveChart(){
 const [asset,setAsset]=useState<Asset>('GOLD'),[tf,setTf]=useState<ChartInterval>('1m');
 return <article className="ov-live"><div className="td-head"><div><small className="ov-kicker">LIVE WORKSPACE</small><h2>Market pulse</h2><p>Live candles and next-candle direction estimates.</p></div><div className="ov-chart-controls"><div role="group" aria-label="Chart market">{(['GOLD','BTC'] as const).map(a=><button key={a} aria-pressed={asset===a} onClick={()=>setAsset(a)}>{a==='GOLD'?'Gold':'Bitcoin'}</button>)}</div><select aria-label="Overview chart timeframe" value={tf} onChange={e=>setTf(e.target.value as ChartInterval)}>{(['1m','2m','5m','15m','30m','1h','4h','1d'] as const).map(t=><option key={t}>{t}</option>)}</select></div></div><LiveMarketChart key={asset+tf} asset={asset} tf={tf} height={360}/><Link href="/markets" className="text-link">Compare all technical views ↗</Link></article>;
}
