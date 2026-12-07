import {NextResponse} from 'next/server';
import type {Event} from '../../../lib/types';
export const dynamic='force-dynamic';
const URL='https://nfs.faireconomy.media/ff_calendar_thisweek.json';
export async function GET(){
 try{
 const response=await fetch(URL,{next:{revalidate:900},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('Calendar HTTP '+response.status);
 const raw:unknown=await response.json();
 if(!Array.isArray(raw))throw new Error('Invalid calendar response');
 const now=Date.now(),updatedAt=new Date().toISOString();
 const events:Event[]=raw.flatMap((r)=>{
 if(!r||r.country!=='USD'||typeof r.title!=='string'||typeof r.date!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(r.date))return [];
 const t=Date.parse(r.date);
 if(!Number.isFinite(t)||t<=now)return [];
 const title:string=r.title;
 if(r.impact!=='High'&&!/\b(CPI|PPI|PCE|GDP|NFP)\b|non.farm employment|unemployment claims|federal funds rate/i.test(title))return [];
 const type=/CPI|PPI|PCE/i.test(title)?'inflation':/FOMC|Federal Funds/i.test(title)?'fomc':/employment|payroll|claims/i.test(title)?'jobs':'other';
 const e:Event={id:'ff:'+title+':'+t,type,title,country:'US',currency:'USD',time:new Date(t).toISOString(),timezone:'America/New_York',timePrecision:'datetime',impact:r.impact==='High'?'HIGH':r.impact==='Medium'?'MEDIUM':'LOW',previous:typeof r.previous==='string'&&r.previous?r.previous:null,forecast:typeof r.forecast==='string'&&r.forecast?r.forecast:null,actual:null,affects:['BTC','GOLD'],url:'https://www.forexfactory.com/calendar',updatedAt,verification:'unverified',status:'upcoming',sourceIds:['forexfactory']};
 return [e];
 });
 return NextResponse.json({events,updatedAt},{headers:{'Cache-Control':'public, s-maxage=900, stale-while-revalidate=300'}});
 }catch{return NextResponse.json({events:[],error:'Forex Factory calendar unavailable'},{status:503});}
}
