import {getExnessBars} from '../../../../lib/exness/market';
import {analyzeGold} from '../../../../lib/gold/analysis';
import {publicLimit,noStore} from '../../../../lib/security/guard';
import type {TF} from '../../../../lib/strategies/types';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 const frames:TF[]=['M1','M5','M15','M30','H1','H4'];
 const results=await Promise.all(frames.map(async tf=>{try{const d=await getExnessBars('XAUUSD',tf);return {...analyzeGold(d.bars,tf),bars:d.bars.slice(-300),symbol:d.instrument,source:'Exness bid candles',fetchedAt:d.fetchedAt};}catch{return {tf,status:'UNAVAILABLE',reason:'Exness history unavailable',bias:'WAIT',votes:[],agreement:null,indicators:null,closedAt:null};}}));
 const filtered=results.map((f,i)=>{
  if(f.bias!=='BUY'&&f.bias!=='SELL')return f;
  const higher=results[i+1];
  if(higher&& (higher.status!=='RECENT'||higher.bias!==f.bias))return {...f,bias:'WAIT',reason:'Higher timeframe does not confirm direction'};
  return f;
 });
 return Response.json({results:filtered,generatedAt:Date.now(),execution:false},{headers:noStore});
}