import {getAll,completed,freshness} from './strategies/data';
import {analyzeTimeframe} from './strategies/regime';
import {getSnapshot} from './sync';
import {livePrices} from './prices';
import {sessionClock,rangeFor,priorReference,rangeHistory,priceAction,parseInternational,officialCalendar,sessionNews,sessionBias,M15,type CalendarItem} from './gold-sessions';

let cached:{at:number;items:CalendarItem[];complete:boolean;status:string}|null=null;
let pending:Promise<{items:CalendarItem[];complete:boolean;status:string}>|undefined;
async function international(){
 const key=process.env.TRADING_ECONOMICS_API_KEY;
 if(!key)return {items:[],complete:false,status:'needs-key'};
 if(cached&&Date.now()-cached.at<60_000)return {items:cached.items,complete:cached.complete,status:cached.status};
 if(pending)return pending;
 pending=(async()=>{
  try{
   const now=Date.now(),date=(n:number)=>new Date(n).toISOString().slice(0,10);
   const url=new URL('https://api.tradingeconomics.com/calendar/country/japan,china,australia,new%20zealand,united%20states,united%20kingdom,euro%20area/'+date(now-86400_000)+'/'+date(now+7*86400_000));
   url.search=new URLSearchParams({c:key,f:'json'}).toString();
   const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(9000)});
   if(!r.ok)throw Error('provider');
   const raw=await r.json(),items=parseInternational(raw);
   if(!items.length)throw Error('no usable events');
   const complete=raw.length<1000,status=complete?'available':'possibly-truncated';
   cached={at:Date.now(),items,complete,status};return {items,complete,status};
  }catch{return {items:cached&&Date.now()-cached.at<3600_000?cached.items.map(e=>({...e,stale:true})):[],complete:false,status:'unavailable'};}
 })().finally(()=>{pending=undefined;});
 return pending;
}
export async function goldSession(id:'asian'|'new-york'){
 const [data,snapshot,prices,calendar]=await Promise.all([getAll('GOLD',['M15','H1']),getSnapshot().catch(()=>null),livePrices().catch(()=>null),international()]);
 const now=Date.now(),clock=sessionClock(id,now),w=clock.window,set=data.sets.M15,bars=completed(set?.bars??[]).filter(b=>b.timestamp+M15<=now);
 const range=w?rangeFor(bars,w.start,w.end,now):null,opening=w&&now>=w.start+2*M15?rangeFor(bars,w.start,w.start+2*M15,now):null;
 const previous=w?priorReference(id,w.start,bars,now):null;
 const references=w?(id==='asian'?[{name:'Previous New York',range:priorReference('new-york',w.start,bars,now)}]:[{name:'Asian range',range:priorReference('asian',w.start,bars,now)},{name:'London before New York open',range:priorReference('london',w.start,bars,now,true)}]):[];
 const history=rangeHistory(id,bars,now);
 const last=clock.active&&w?bars.filter(b=>b.timestamp>=w.start&&b.timestamp+M15<=now).at(-1)??null:null;
 // Never compare an opening-range candle against its own high or low.
 const openingAction=last&&opening&&last.timestamp>=opening.end?priceAction(last,opening):'UNAVAILABLE';
 const ref=references[0]?.range??null,referenceAction=priceAction(last,ref);
 const frames=(['M15','H1'] as const).map(tf=>{
  const s=data.sets[tf],b=completed(s?.bars??[]).filter(x=>x.timestamp+(tf==='M15'?M15:3600_000)<=now);
  return {tf,source:s?.source??null,stale:freshness(b,tf,now).stale,analysis:b.length>=80?analyzeTimeframe(tf,b):null};
 });
 const [m,h]=frames;const trend=m.analysis&&h.analysis&&!m.stale&&!h.stale?m.analysis.overall===h.analysis.overall?m.analysis.overall:'NEUTRAL':null;
 const spot=prices?.prices.GOLD,age=spot?.providerAt?now-Date.parse(spot.providerAt):NaN;
 const spotFresh=!!spot&&spot.source==='Gold API XAU/USD spot'&&age>=0&&age<=180_000;
 // Use international feed when available to avoid counting the same release twice.
 const events=calendar.complete?calendar.items:[...calendar.items,...officialCalendar(snapshot?.events??[]).filter(e=>!calendar.items.some(x=>x.country===e.country&&x.title.toLowerCase()===e.title.toLowerCase()&&x.time.slice(0,10)===e.time.slice(0,10)))];
 const news=sessionNews(id,events,calendar.complete,now);
 const bias=sessionBias({active:clock.active,fresh:!!range&&!!last&&!m.stale&&!h.stale,spotFresh,trend,action:openingAction,newsRisk:news.risk});
 return {at:new Date(now).toISOString(),id,clock,range,opening,previous,references,history,openingAction,referenceAction,frames,spot:spot??null,spotFresh,news,calendarStatus:calendar.status,bias,source:set?.source??null,note:'PAXG proxy candles, not broker XAUUSD. Session windows are weekday analytical windows; holidays and broker closures are not verified. Heuristic conditions are not calibrated trade predictions.'};
}
