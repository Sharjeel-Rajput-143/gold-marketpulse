import {createHash} from 'node:crypto';
import {classifyEvent,zonedToUtc} from './calendar';
import type {Event,Impact} from './types';

export const BLS_URL='https://www.bls.gov/schedule/news_release/bls.ics';
export const BOJ_URL='https://www.boj.or.jp/en/about/calendar/';
const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
const month=(s:string)=>months.findIndex(m=>m.startsWith(s.toLowerCase().replace(/\.$/,'').slice(0,3)))+1;
const htmlText=(s:string)=>s.replace(/<br\s*\/?>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
const cells=(row:string)=>[...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>htmlText(m[1]));
const rows=(html:string)=>[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>cells(m[1]));
const validDate=(y:number,m:number,d:number)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;};
const id=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,16);
function event(o:{title:string;type:string;impact:Impact;country:'US'|'JP';zone:string;time:number;exact:boolean;url:string;source:string},now:number):Event{
 const time=new Date(o.time).toISOString();
 return {id:id(o.source+'|'+o.type+'|'+time+'|'+o.title),type:o.type,title:o.title,country:o.country,currency:o.country==='US'?'USD':'JPY',timezone:o.zone,time,timePrecision:o.exact?'datetime':'date',impact:o.impact,previous:null,forecast:null,actual:null,affects:['GOLD','BTC'],url:o.url,updatedAt:new Date(now).toISOString(),verification:'official-page',status:'upcoming',sourceIds:[o.source]};
}
function blsType(title:string){
 // National releases only. Do not mistake state or metropolitan labor reports for NFP.
 if(!/^(?:consumer price index|producer price index|employment situation|job openings and labor turnover(?: survey)?)(?:\s|$)/i.test(title))return null;
 return classifyEvent(title);
}
/** RFC 5545 subset: unfolds continuation lines and supports UTC and known Eastern time TZIDs.
 * Unknown timezone, floating times, recurring events and all-day entries are not guessed.
 */
export function parseBlsIcs(body:string,now=Date.now()):Event[]{
 if(!/BEGIN:VCALENDAR/i.test(body))throw Error('Expected BLS iCalendar');
 const unfolded=body.replace(/\r?\n[ \t]/g,'');
 const out:Event[]=[];
 for(const block of unfolded.matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)\r?\nEND:VEVENT/gi)){
  const lines=block[1].split(/\r?\n/);
  if(lines.some(l=>/^(?:RRULE|RECURRENCE-ID)[;:]/i.test(l)||/^STATUS:CANCELLED$/i.test(l)))continue;
  const title=lines.find(l=>/^SUMMARY:/i.test(l))?.slice(8).replace(/\\[,;]/g,m=>m.slice(1)).replace(/\\n/gi,' ').trim()??'';
  const c=blsType(title),start=lines.find(l=>/^DTSTART[;:]/i.test(l));if(!c||!start)continue;
  const split=start.indexOf(':'),params=start.slice(0,split),raw=start.slice(split+1);
  const d=raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);if(!d)continue;
  const [,y,m,day,h,mi,sec,z]=d;if(!validDate(+y,+m,+day)||+h>23||+mi>59||+sec>59)continue;
  const utc=z==='Z',eastern=/;TZID="?America\/New_York"?(?:;|$)|;TZID="?Eastern Standard Time"?(?:;|$)|;TZID="?US\/Eastern"?(?:;|$)/i.test(params);
  if(!utc&&!eastern)continue;
  const time=utc?Date.UTC(+y,+m-1,+day,+h,+mi,+sec):zonedToUtc(+y,+m,+day,+h,+mi)+ +sec*1000;
  out.push(event({title,...c,country:'US',zone:'America/New_York',time,exact:true,url:'https://www.bls.gov/schedule/news_release/',source:'bls-calendar'},now));
 }
 return out;
}
/** BLS published monthly list: date, Eastern clock, national release title. */
export function parseBlsMonth(html:string,now=Date.now()):Event[]{
 const out:Event[]=[];
 for(const row of rows(html)){
  if(row.length!==3)continue;
  const d=row[0].match(/^(?:[A-Za-z]+,\s*)?([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  const t=row[1].match(/^(\d{1,2}):(\d{2})\s*([AP])M$/i),title=row[2],c=blsType(title);
  if(!d||!t||!c||!validDate(+d[3],month(d[1]),+d[2])||+t[1]<1||+t[1]>12||+t[2]>59)continue;
  out.push(event({title,...c,country:'US',zone:'America/New_York',time:zonedToUtc(+d[3],month(d[1]),+d[2],+t[1]%12+(t[3].toUpperCase()==='P'?12:0),+t[2]),exact:true,url:'https://www.bls.gov/schedule/news_release/',source:'bls-calendar'},now));
 }
 return out;
}
const JP_TYPES:{re:RegExp;type:string;impact:Impact}[]=[
 {re:/statement on monetary policy/i,type:'JP_BOJ_DECISION',impact:'HIGH'},
 {re:/minutes of the monetary policy meeting|summary of opinions at the monetary policy meeting/i,type:'JP_BOJ_MINUTES',impact:'MEDIUM'},
 {re:/^tankan.*summary/i,type:'JP_TANKAN',impact:'HIGH'},
 {re:/corporate goods price index/i,type:'JP_CGPI',impact:'MEDIUM'},
 {re:/indicators for core cpi/i,type:'JP_CORE_CPI',impact:'MEDIUM'},
 {re:/speech by governor/i,type:'JP_BOJ_SPEECH',impact:'MEDIUM'},
 {re:/consumption activity index/i,type:'JP_CONSUMPTION',impact:'MEDIUM'},
];
/** BOJ English release table. Carry row-spanned dates; only explicit clock times count.
 * Anchor the year to the publisher's stated update date, including Dec/Jan transitions.
 */
export function parseBojSchedule(html:string,now=Date.now()):Event[]{
 const update=htmlText(html).match(/last update:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i);
 if(!update||!validDate(+update[3],month(update[1]),+update[2]))throw Error('BOJ update date unavailable');
 const anchor=Date.UTC(+update[3],month(update[1])-1,+update[2]);
 let m=month(update[1]),d=0,y=+update[3];
 const out:Event[]=[];
 for(const row of rows(html)){
  if(row.length!==2&&row.length!==3)continue;
  const date=row.length===3?row[0]:'',clock=row.at(-2)??'',title=row.at(-1)??'';
  if(date){
   const dm=date.match(/^(?:([A-Za-z]+\.?)\s+)?(\d{1,2})$/);
   if(!dm){d=0;continue;}
   if(dm[1]){
    m=month(dm[1]);if(!m){d=0;continue;}
    y=+update[3];const candidate=Date.UTC(y,m-1,+dm[2]);
    if(candidate-anchor< -180*86400_000)y++;else if(candidate-anchor>180*86400_000)y--;
   }
   d=+dm[2];
  }
  const c=JP_TYPES.find(x=>x.re.test(title));
  if(!c||!d||!validDate(y,m,d)||Math.abs(Date.UTC(y,m-1,d)-anchor)>90*86400_000)continue;
  const t=clock.match(/^(\d{1,2}):(\d{2})$/);
  const exact=!!t&&+t[1]<24&&+t[2]<60;
  const time=exact&&t?zonedToUtc(y,m,d,+t[1],+t[2],'Asia/Tokyo'):Date.UTC(y,m-1,d);
  out.push(event({title:'Japan: '+title,type:c.type,impact:c.impact,country:'JP',zone:'Asia/Tokyo',time,exact,url:BOJ_URL,source:'boj-calendar'},now));
 }
 return out;
}
