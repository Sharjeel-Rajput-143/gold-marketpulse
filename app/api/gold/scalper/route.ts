import {getExnessBars} from '../../../../lib/exness/market';
import {exnessQuote} from '../../../../lib/exness/quotes';
import {analyzeGold} from '../../../../lib/gold/analysis';
import {pressure} from '../../../../lib/gold/scalper';
import {publicLimit,noStore} from '../../../../lib/security/guard';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 try{
 const [m1,m5,m15,q]=await Promise.all([getExnessBars('XAUUSD','M1'),getExnessBars('XAUUSD','M5'),getExnessBars('XAUUSD','M15'),exnessQuote('XAUUSD')]);
 const now=Date.now(),a=analyzeGold(m1.bars,'M1',now),b=analyzeGold(m5.bars,'M5',now),c=analyzeGold(m15.bars,'M15',now);
 const buyer=pressure(m1.bars,now),direction=a.status==='RECENT'&&b.status==='RECENT'&&c.status==='RECENT'&&a.bias===b.bias&&a.bias===c.bias?a.bias:'WAIT';
 const quote=q.via==='stream'&&!q.stale&&q.ask!==null&&now-q.at<=10000&&q.at<=now+1000?{bid:q.bid,ask:q.ask,at:q.at}:null;
 return Response.json({signal:{direction,closedAt:a.closedAt??0,buyer,reason:direction==='WAIT'?'Timeframes or anti-trap filters not aligned':a.reason},quote,symbol:m1.instrument,live:false},{headers:noStore});
 }catch{return Response.json({signal:null,quote:null,live:false},{headers:noStore});}
}
