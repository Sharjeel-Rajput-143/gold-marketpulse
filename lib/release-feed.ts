import {parseTradingEconomics,fromCalendar,spotSample,retainSamples,assess,conflicting,reactions,type Release,type Sample} from './release-intelligence';
import {safeFetch} from './security/url';
import {calendarEvents} from './sync';
import {livePrices} from './prices';
import {store} from './storage';

const DAY=86400_000, TTL=60_000;
type Feed={state:'ready'|'needs-key'|'unavailable'|'stale';events:Release[];checkedAt:string|null};
let cached:Feed|undefined,attempt=0,pending:Promise<Feed>|undefined;
const day=(t:number)=>new Date(t).toISOString().slice(0,10);
async function provider():Promise<Feed>{
 const key=process.env.TRADING_ECONOMICS_API_KEY;
 if(!key)return {state:'needs-key',events:[],checkedAt:null};
 if(pending)return pending;
 if(cached&&Date.now()-attempt<TTL)return cached;
 attempt=Date.now();
 pending=(async():Promise<Feed>=>{
  try{
   const now=Date.now(), url=new URL(`https://api.tradingeconomics.com/calendar/country/united%20states/${day(now-DAY)}/${day(now+7*DAY)}`);
   url.searchParams.set('c',key);url.searchParams.set('f','json');
   const r=await safeFetch(url.toString(),{accept:'application/json',timeoutMs:8000,maxBytes:2_000_000});
   const events=parseTradingEconomics(JSON.parse(r.body));
   return {state:'ready',events,checkedAt:new Date().toISOString()};
  }catch{
   // Never expose the API key, provider response, or URL to a public caller.
   return {state:cached?.events.length?'stale':'unavailable',events:(cached?.events??[]).map(e=>({...e,stale:true})),checkedAt:cached?.checkedAt??null};
  }
 })().then(r=>{cached=r;return r;}).finally(()=>{pending=undefined;});
 return pending;
}
export async function releaseIntelligence(){
 const now=Date.now();
 const [feed,calendar,prices]=await Promise.all([provider(),calendarEvents(now),livePrices()]);
 // Keep the independent provider records intact; use verified manual/official records when no structured feed is available.
 const events=(feed.state==='ready'||feed.state==='stale'?feed.events:calendar.filter(e=>e.country==='US'&&e.currency==='USD'&&e.impact!=='LOW').map(fromCalendar))
  .filter(e=>Date.parse(e.time)>=now-DAY&&Date.parse(e.time)<=now+7*DAY&&!e.cancelled);
 const st=store(),sample=spotSample(prices.prices.GOLD,Date.now());
 // The request-driven sampling is deliberately not described as continuous monitoring.
 const samples=await st.update<Sample[]>('release-spot-samples',[],old=>retainSamples(old,sample,Date.now()));
 const current=Date.now();
 const rows=events.map(e=>{const analysis=assess(e,current),mixed=conflicting(e,events,current);return {...e,analysis,mixed,reactions:reactions(e,samples,mixed?'UNKNOWN':analysis.bias,current)};});
 const released=rows.filter(e=>Date.parse(e.time)<=current).sort((a,b)=>b.time.localeCompare(a.time));
 return {at:new Date(current).toISOString(),feed:feed.state,checkedAt:feed.checkedAt,storage:st.mode,spot:sample?{price:sample.price,at:new Date(sample.at).toISOString(),source:sample.source}:null,upcoming:rows.filter(e=>Date.parse(e.time)>current).slice(0,20),recent:released.slice(0,30)};
}
export type ReleaseSnapshot=Awaited<ReturnType<typeof releaseIntelligence>>;
