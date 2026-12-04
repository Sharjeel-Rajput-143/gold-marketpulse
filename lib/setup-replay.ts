import type {Bar} from './strategies/types';
const STEP=15*60000,LOOKBACK=20,HOLD=8,RR=1.5;
function valid(b:Bar,now:number){return b.closed&&Number.isSafeInteger(b.timestamp)&&b.timestamp+STEP<=now&&[b.open,b.high,b.low,b.close].every(v=>Number.isFinite(v)&&v>0)&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close);}
function continuous(bars:Bar[]){return bars.every((b,i)=>!i||b.timestamp-bars[i-1].timestamp===STEP);}
function setup(bars:Bar[]){
 if(bars.length!==LOOKBACK+1||!continuous(bars))return null;
 const previous=bars.slice(0,-1),trigger=bars.at(-1)!,high=Math.max(...previous.map(b=>b.high)),low=Math.min(...previous.map(b=>b.low));
 if(high<=low)return null;
 const direction=trigger.close>high?'UP':trigger.close<low?'DOWN':null;
 return direction?{direction,stop:(high+low)/2,high,low,trigger}:null;
}
/** Independent fixed-rule replay: enter next open; 1.5R target; 8 M15 bars max; simultaneous stop/target = stop. */
export function replayBreakouts(input:Bar[],now:number){
 const bars=[...new Map(input.filter(b=>valid(b,now)).map(b=>[b.timestamp,b])).values()].sort((a,b)=>a.timestamp-b.timestamp);
 const last=bars.at(-1),current=setup(bars.slice(-LOOKBACK-1)),fresh=!!last&&now-last.timestamp-STEP<=2*STEP;
 let target=0,stop=0,timeout=0,ambiguous=0,skipped=0,sumR=0;
 const outcomes:{time:number;direction:string;result:string;r:number}[]=[];
 for(let i=LOOKBACK;i<bars.length-HOLD;i++){
  const plan=setup(bars.slice(i-LOOKBACK,i+1));if(!plan)continue;
  const next=bars.slice(i+1,i+1+HOLD);if(!continuous([bars[i],...next])){skipped++;continue;}
  const entry=next[0].open,sign=plan.direction==='UP'?1:-1,risk=(entry-plan.stop)*sign;
  if(risk<=0){skipped++;continue;}
  const tp=entry+sign*risk*RR;if(tp<=0){skipped++;continue;}
  let result='Timeout',r=(next.at(-1)!.close-entry)*sign/risk,used=HOLD;
  for(let k=0;k<next.length;k++){
   const b=next[k],sl=sign===1?b.low<=plan.stop:b.high>=plan.stop,hit=sign===1?b.high>=tp:b.low<=tp;
   if(sl){if(hit)ambiguous++;result='Stop';r=Math.min(-1,(b.open-entry)*sign/risk);used=k+1;break;}
   if(hit){result='Target';r=RR;used=k+1;break;}
  }
  if(result==='Stop')stop++;else if(result==='Target')target++;else timeout++;
  sumR+=r;outcomes.push({time:next[0].timestamp,direction:plan.direction,result,r});
  i+=used; // no overlapping hypothetical trades
 }
 const count=target+stop+timeout;
 return {rule:'20-bar close breakout · next open · midpoint stop · 1.5R · 2h max',bars:bars.length,from:bars[0]?.timestamp??null,to:last?last.timestamp+STEP:null,fresh,current:fresh&&current?{direction:current.direction,close:current.trigger.close,closedAt:current.trigger.timestamp+STEP,referenceHigh:current.high,referenceLow:current.low,stop:current.stop}:null,count,target,stop,timeout,ambiguous,skipped,meanR:count?sumR/count:null,targetRate:count>=30?Math.round(target/count*100):null,outcomes:outcomes.slice(-8)};
}
