import {XMLParser} from 'fast-xml-parser';
import {normalize,cleanText,safeHttpUrl} from './news';
import {parseBeaSchedule,parseFomcCalendar,parseFredReleaseDates} from './calendar';
import {parseBlsIcs,parseBlsMonth,parseBojSchedule} from './official-calendars';
import {HttpError,safeFetch} from './security/url';
import type {Rule} from './analysis';
import type {Event,News,Quote,SourceConfig} from './types';

export type ProviderResult={news?:News[];events?:Event[];quote?:Quote;count:number;rateLimit?:string|null};
const xml=new XMLParser({ignoreAttributes:false,attributeNamePrefix:'@_',processEntities:false,trimValues:true});
const arr=<T,>(v:T|T[]|undefined):T[]=>v===undefined?[]:Array.isArray(v)?v:[v];
const text=(v:unknown)=>typeof v==='object'&&v!==null&&'#text' in v?(v as {'#text':unknown})['#text']:v;
const rl=(h:Headers)=>{const r=h.get('x-ratelimit-remaining')??h.get('ratelimit-remaining'),l=h.get('x-ratelimit-limit')??h.get('ratelimit-limit');return r?`${r}${l?`/${l}`:''} remaining`:null;};

export function parseFeed(body:string,src:SourceConfig,rules:Rule[],now=Date.now()):News[]{
 const doc=xml.parse(body);
 const items:Record<string,unknown>[]=arr(doc?.rss?.channel?.item??doc?.['rdf:RDF']?.item??doc?.feed?.entry);
 if(!items.length)throw Error('No feed items found');
 return items.slice(0,80).flatMap(i=>{
  const l=i.link,link=typeof l==='object'&&l!==null?(arr(l as Record<string,string>|Record<string,string>[])[0]?.['@_href']):text(l);
  const n=normalize({title:text(i.title),summary:text(i.description)??text(i.summary)??text(i['content:encoded']),url:link,publishedAt:(text(i.pubDate)??text(i['dc:date'])??text(i.published)??text(i.updated)) as string},src,rules,now);
  return n?[n]:[];
 });
}
export function parseGdelt(body:string,src:SourceConfig,rules:Rule[],now=Date.now()):News[]{
 let j:{articles?:{url:string;title:string;seendate:string;domain:string;language?:string}[]};
 try{j=JSON.parse(body);}catch{throw Error('GDELT returned a non-JSON response (likely rate limited)');}
 if(!Array.isArray(j.articles))throw Error('No GDELT articles');
 return j.articles.slice(0,80).flatMap(a=>{
  const m=String(a.seendate).match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if(!m||(a.language&&!/english/i.test(a.language)))return [];
  const n=normalize({title:a.title,url:a.url,publishedAt:`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`},src,rules,now);
  return n?[{...n,source:cleanText(a.domain,60)||src.name}]:[];
 });
}
async function price(src:SourceConfig):Promise<ProviderResult>{
 const r=await safeFetch(src.url,{accept:'application/json'});
 const j=JSON.parse(r.body);
 const isBtc=src.id==='coingecko-btc';
 const p=Number(isBtc?j.bitcoin?.usd:j.price);
 if(!Number.isFinite(p)||p<=0)throw Error('Invalid price in response');
 const ch=isBtc&&Number.isFinite(Number(j.bitcoin?.usd_24h_change))?+Number(j.bitcoin.usd_24h_change).toFixed(2):null;
 return {quote:{asset:isBtc?'BTC':'GOLD',price:p,at:new Date().toISOString(),source:src.name.split(' – ')[0],changePct24h:ch},count:1,rateLimit:rl(r.headers)};
}
async function calendar(src:SourceConfig,now:number):Promise<ProviderResult>{
 if(src.id==='bls-calendar'){
  try{
   const r=await safeFetch(src.url,{accept:'text/calendar, text/plain',maxBytes:3_000_000});
   const events=parseBlsIcs(r.body,now);if(!events.length)throw Error('No usable iCalendar events');
   return {events,count:events.length};
  }catch{
   // Official monthly HTML is a fallback if the iCalendar feed is unavailable or changed.
   const date=new Date(now),months=[0,1].map(i=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+i,1)));
   const events=(await Promise.all(months.map(async d=>{
    const url='https://www.bls.gov/schedule/'+d.getUTCFullYear()+'/'+String(d.getUTCMonth()+1).padStart(2,'0')+'_sched_list.htm';
    const r=await safeFetch(url,{accept:'text/html',maxBytes:3_000_000});
    const rows=parseBlsMonth(r.body,now);if(!rows.length)throw Error('BLS monthly calendar parse failed');return rows;
   }))).flat();
   return {events,count:events.length};
  }
 }
 if(src.id==='boj-calendar'){
  const r=await safeFetch(src.url,{accept:'text/html',maxBytes:3_000_000});
  const events=parseBojSchedule(r.body,now);if(!events.length)throw Error('BOJ calendar parse failed');
  return {events,count:events.length};
 }
 if(src.id==='fred-releases'){
  const key=process.env.FRED_API_KEY;if(!key)throw Error('FRED_API_KEY is not set');
  const today=new Date(now).toISOString().slice(0,10);
  const u=`${src.url}?api_key=${encodeURIComponent(key)}&file_type=json&realtime_start=${today}&realtime_end=9999-12-31&include_release_dates_with_no_data=true&order_by=release_date&sort_order=asc&limit=1000`;
  let r;try{r=await safeFetch(u,{accept:'application/json'});}catch(e){throw e instanceof HttpError?new HttpError(e.status,`FRED HTTP ${e.status}`):e;}
  const events=parseFredReleaseDates(JSON.parse(r.body),now);return {events,count:events.length,rateLimit:rl(r.headers)};
 }
 const r=await safeFetch(src.url,{accept:'text/html',maxBytes:3_000_000});
 const events=src.id==='fed-fomc-calendar'?parseFomcCalendar(r.body,now):src.id==='bea-schedule'?parseBeaSchedule(r.body,now):(()=>{throw Error('No parser for this calendar source');})();
 if(!events.length)throw Error('Page loaded but no events could be parsed (layout may have changed)');
 return {events,count:events.length};
}

/** Runs one source. Throws HttpError for HTTP failures so the health tracker can classify blocked/rate-limited endpoints. */
export async function runProvider(src:SourceConfig,rules:Rule[],now=Date.now()):Promise<ProviderResult>{
 if(src.requiresKey&&!process.env[src.requiresKey])throw Error(`${src.requiresKey} is not set`);
 switch(src.type){
  case 'news-rss':{const r=await safeFetch(src.url,{accept:'application/rss+xml, application/xml, text/xml'});const news=parseFeed(r.body,src,rules,now);return {news,count:news.length,rateLimit:rl(r.headers)};}
  case 'news-gdelt':{const r=await safeFetch(src.url,{accept:'application/json',timeoutMs:25000});const news=parseGdelt(r.body,src,rules,now);return {news,count:news.length,rateLimit:rl(r.headers)};}
  case 'price':return price(src);
  case 'calendar':return calendar(src,now);
 }
}
export {safeHttpUrl};
