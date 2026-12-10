import {getExnessBars} from '../exness/market';
import {exnessQuote} from '../exness/quotes';
import {analyzeGold} from './analysis';
import {pressure,type Quote,type Signal} from './scalper';

export type ScalperFeed={signal:Signal|null;quote:Quote|null;symbol?:string;live:false};
/** Read-only market inputs for the paper scalper: closed candles and a fresh streamed quote. Never places orders. */
export async function scalperFeed():Promise<ScalperFeed>{
 try{
  const [m1,m5,m15,q]=await Promise.all([getExnessBars('XAUUSD','M1'),getExnessBars('XAUUSD','M5'),getExnessBars('XAUUSD','M15'),exnessQuote('XAUUSD')]);
  const now=Date.now(),a=analyzeGold(m1.bars,'M1',now),b=analyzeGold(m5.bars,'M5',now),c=analyzeGold(m15.bars,'M15',now);
  const buyer=pressure(m1.bars,now),direction=a.status==='RECENT'&&b.status==='RECENT'&&c.status==='RECENT'&&a.bias===b.bias&&a.bias===c.bias?a.bias:'WAIT';
  const quote=q.via==='stream'&&!q.stale&&q.ask!==null&&now-q.at<=10000&&q.at<=now+1000?{bid:q.bid,ask:q.ask,at:q.at}:null;
  return {signal:{direction:direction as Signal['direction'],closedAt:a.closedAt??0,buyer,reason:direction==='WAIT'?'Timeframes or anti-trap filters not aligned':a.reason},quote,symbol:m1.instrument,live:false};
 }catch{return {signal:null,quote:null,live:false};}
}
