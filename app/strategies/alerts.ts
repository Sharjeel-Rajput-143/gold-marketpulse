import {TF_MS,type TF} from '../../lib/strategies/types';
import {play,type Kind} from '../sound';

export type {Kind};
const get=(k:string)=>{try{return localStorage.getItem(k);}catch{return null;}};
const set=(k:string,v:string)=>{try{localStorage.setItem(k,v);}catch{/* storage unavailable */}};
export const alertsEnabled=()=>get('mp-strat-alerts')!=='0';
export const setAlertsEnabled=(on:boolean)=>set('mp-strat-alerts',on?'1':'0');
export const muted=():Record<string,boolean>=>{try{return JSON.parse(get('mp-strat-mute')||'{}');}catch{return {};}};
export const setMuted=(id:string,v:boolean)=>{const m=muted();if(v)m[id]=true;else delete m[id];set('mp-strat-mute',JSON.stringify(m));};

export type Quiet={on:boolean;from:string;to:string};
export const quiet=():Quiet=>{try{return {on:false,from:'22:00',to:'07:00',...JSON.parse(get('mp-strat-quiet')||'{}')};}catch{return {on:false,from:'22:00',to:'07:00'};}};
export const setQuiet=(q:Quiet)=>set('mp-strat-quiet',JSON.stringify(q));
const mins=(hhmm:string)=>{const [h,m]=hhmm.split(':').map(Number);return (h||0)*60+(m||0);};
/** Quiet hours are in Pakistan time. Alerts are still recorded in the list; only the sound and desktop popup are suppressed. */
export function inQuietHours(at=Date.now()):boolean{
 const q=quiet();if(!q.on)return false;
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit',hour12:false}).format(at).split(':').map(Number),now=parts[0]*60+parts[1],a=mins(q.from),b=mins(q.to);
 return a===b?false:a<b?now>=a&&now<b:now>=a||now<b;
}
/** Adds to the shared alert list (same storage the dashboard reads) once per unique id. Returns true when a new alert fired. */
export function push(id:string,title:string,kind:Kind):boolean{
 let seen:string[];try{seen=JSON.parse(get('mp-seen')||'[]');}catch{seen=[];}
 if(seen.includes(id))return false;
 set('mp-seen',JSON.stringify([...seen,id].slice(-2000)));
 let list:{id:string;title:string;at:string}[];try{list=JSON.parse(get('mp-alerts')||'[]');}catch{list=[];}
 set('mp-alerts',JSON.stringify([{id,title,at:new Date().toISOString()},...list].slice(0,100)));
 if(inQuietHours())return true;
 play(kind);
 try{if('Notification' in window&&Notification.permission==='granted')new Notification('MarketPulse strategies',{body:title});}catch{/* ignore */}
 return true;
}

type Mon={id:string;name:string;tf:TF;status:string;direction:string;signalTime:number|null;event:{key:string;title:string;kind:Kind;time:number}|null;mp:boolean};
type Payload={asset:string;tf:TF;monitor:Mon[];regime:{regime:string}|null;consensus:{label:string};newsRisk:string;freshness:{stale:boolean}|null};
const FRESH_BARS=3,bucket=(ms:number)=>Math.floor(Date.now()/ms);
/**
 * Raises alerts for NEW events only: a confirmed signal / TP / SL on a candle that closed within the last 3 candles (so opening the
 * page never replays old signals), a regime or consensus change, imminent high-impact news, and stale data. Duplicates are prevented
 * by an id built from strategy, asset, timeframe, signal candle and lifecycle state.
 */
export function process(p:Payload):number{
 if(!alertsEnabled())return 0;
 const mutes=muted(),tfMs=TF_MS[p.tf];void tfMs;let n=0;
 const key=`mp-strat-last:${p.asset}:${p.tf}`;let last:{regime?:string;consensus?:string}={};try{last=JSON.parse(get(key)||'{}');}catch{/* first run */}
 for(const c of p.monitor){
  if(mutes[c.id])continue;
  const t=TF_MS[c.tf],where=`${p.asset} ${c.tf}`,freshMs=c.tf==='W1'?7*86_400_000:FRESH_BARS*t;
  // state-change events (potential setup, liquidity sweep, squeeze, opening-range breakout, weekly stage / regime changes…)
  if(c.event&&Date.now()-(c.event.time+t)<=freshMs)n+=+push(`strat:${c.id}:${p.asset}:${c.tf}:ev:${c.event.key}`,`${c.name} (${where}): ${c.event.title}.`,c.event.kind);
  if(c.mp&&c.status==='blocked-by-risk-filter')n+=+push(`strat:${c.id}:${p.asset}:${c.tf}:news:${bucket(1_800_000)}`,`${c.name} (${where}): a setup is blocked by the news-risk window around a high-impact release.`,'risk');
  if(!c.signalTime||Date.now()-(c.signalTime+t)>freshMs)continue;
  const dir=c.direction==='BULLISH'?'bullish':'bearish';
  if(c.status==='confirmed')n+=+push(`strat:${c.id}:${p.asset}:${c.tf}:${c.signalTime}:confirmed`,`${c.name} (${where}): confirmed ${dir} setup. Hypothetical, not an order.`,c.direction==='BULLISH'?'bull':'bear');
  else if(c.status==='tp-reached')n+=+push(`strat:${c.id}:${p.asset}:${c.tf}:${c.signalTime}:tp`,`${c.name} (${where}): hypothetical take-profit reached.`,'tp');
  else if(c.status==='sl-reached')n+=+push(`strat:${c.id}:${p.asset}:${c.tf}:${c.signalTime}:sl`,`${c.name} (${where}): hypothetical stop-loss reached.`,'sl');
 }
 const reg=p.regime?.regime;
 if(reg&&last.regime&&last.regime!==reg&&reg!=='Insufficient data')n+=+push(`strat:regime:${p.asset}:${p.tf}:${reg.replace(/\W+/g,'-')}:${bucket(3_600_000)}`,`${p.asset} ${p.tf}: market regime changed to ${reg}.`,'regime');
 if(last.consensus&&last.consensus!==p.consensus.label&&['STRONG_BULLISH','BULLISH','BEARISH','STRONG_BEARISH'].includes(p.consensus.label))n+=+push(`strat:consensus:${p.asset}:${p.tf}:${p.consensus.label}:${bucket(3_600_000)}`,`${p.asset} ${p.tf}: consensus is now ${p.consensus.label.replace('_',' ').toLowerCase()}.`,p.consensus.label.includes('BULL')?'bull':'bear');
 if(p.newsRisk==='HIGH')n+=+push(`strat:newsrisk:${p.asset}:${p.tf}:high:${bucket(1_800_000)}`,`${p.asset}: high-impact news within an hour. Technical setups may be invalidated.`,'risk');
 if(p.freshness?.stale)n+=+push(`strat:stale:${p.asset}:${p.tf}:data:${bucket(900_000)}`,`${p.asset} ${p.tf}: market data is stale, so strategy signals are blocked.`,'risk');
 set(key,JSON.stringify({regime:reg,consensus:p.consensus.label}));
 return n;
}
