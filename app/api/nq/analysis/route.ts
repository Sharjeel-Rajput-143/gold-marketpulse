import {getExnessBars} from '../../../../lib/exness/market';
import {analyzeNq} from '../../../../lib/nq/analysis';
import {publicLimit,noStore} from '../../../../lib/security/guard';
import type {TF} from '../../../../lib/strategies/types';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const denied=publicLimit(req);if(denied)return denied;
 const frames:TF[]=['M5','M15','M30','H1','H4'];
 const results=await Promise.all(frames.map(async tf=>{try{const d=await getExnessBars('USTEC',tf);return {...analyzeNq(d.bars,tf),symbol:d.instrument,source:'Exness bid candles',fetchedAt:d.fetchedAt};}catch{return {tf,status:'UNAVAILABLE',reason:'Exness history unavailable',bias:'WAIT',votes:[],agreement:null,indicators:null,closedAt:null};}}));
 return Response.json({results,generatedAt:Date.now(),execution:false},{headers:noStore});
}