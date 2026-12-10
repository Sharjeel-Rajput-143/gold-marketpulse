import type {Event} from './types';

export const FF_URL='https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const COUNTRY:Record<string,string>={USD:'US',EUR:'EU',GBP:'GB',JPY:'JP',CAD:'CA',AUD:'AU',NZD:'NZ',CHF:'CH',CNY:'CN'};

/** Every timed row of the Forex Factory weekly feed (past and upcoming) as calendar events. Callers filter. */
export function parseForexFactory(raw:unknown,now=Date.now()):Event[]{
 if(!Array.isArray(raw))throw new Error('Invalid calendar response');
 const updatedAt=new Date(now).toISOString();
 return raw.flatMap((r):Event[]=>{
  if(!r||!COUNTRY[r.country]||typeof r.title!=='string'||typeof r.date!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(r.date))return [];
  const t=Date.parse(r.date);
  if(!Number.isFinite(t))return [];
  const title:string=r.title;
  const type=/CPI|PPI|PCE/i.test(title)?'inflation':/FOMC|Federal Funds/i.test(title)?'fomc':/employment|payroll|claims/i.test(title)?'jobs':'other';
  return [{id:'ff:'+r.country+':'+title+':'+t,type,title,country:COUNTRY[r.country],currency:r.country,time:new Date(t).toISOString(),timezone:'America/New_York',timePrecision:'datetime',impact:r.impact==='High'?'HIGH':r.impact==='Medium'?'MEDIUM':'LOW',previous:typeof r.previous==='string'&&r.previous?r.previous:null,forecast:typeof r.forecast==='string'&&r.forecast?r.forecast:null,actual:null,affects:['BTC','GOLD'],url:'https://www.forexfactory.com/calendar',updatedAt,verification:'unverified',status:t<=now?'released':'upcoming',sourceIds:['forexfactory']}];
 });
}
