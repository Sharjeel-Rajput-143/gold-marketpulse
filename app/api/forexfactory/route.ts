import {NextResponse} from 'next/server';
import {FF_URL,parseForexFactory} from '../../../lib/forexfactory';
export const dynamic='force-dynamic';
export async function GET(){
 try{
 const response=await fetch(FF_URL,{next:{revalidate:900},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('Calendar HTTP '+response.status);
 const now=Date.now(),updatedAt=new Date().toISOString();
 const events=parseForexFactory(await response.json(),now).filter(e=>Date.parse(e.time)>now&&(e.impact==='HIGH'||(e.currency==='USD'&&e.impact==='MEDIUM')));
 return NextResponse.json({events,updatedAt},{headers:{'Cache-Control':'public, s-maxage=900, stale-while-revalidate=300'}});
 }catch{return NextResponse.json({events:[],error:'Forex Factory calendar unavailable'},{status:503});}
}
