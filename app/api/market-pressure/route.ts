import {NextResponse} from 'next/server';
import {exnessQuote} from '../../../lib/exness/quotes';
import type {ExnessBase} from '../../../lib/exness/market';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const bases={GOLD:'XAUUSD',BTC:'BTCUSD',NASDAQ:'USTEC',XAG:'XAGUSD'} as const;
export async function GET(req:Request){
 const asset=new URL(req.url).searchParams.get('asset');
 if(!asset||!Object.prototype.hasOwnProperty.call(bases,asset))return NextResponse.json({error:'Unsupported asset'},{status:400});
 try{const q=await exnessQuote(bases[asset as keyof typeof bases] as ExnessBase);
 if(q.stale||q.via==='1-minute candle'||Date.now()-q.at>15000||q.at>Date.now()+5000)return NextResponse.json({error:'Fresh quote unavailable'},{status:503});
 return NextResponse.json({bid:q.bid,price:q.ask===null?q.bid:(q.bid+q.ask)/2,at:q.at,source:q.via==='stream'?'Exness stream midpoint':'Exness S1 bid',kind:q.via},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'Exness quote unavailable'},{status:503});}
}