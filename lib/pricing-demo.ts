/** Synthetic, deterministic examples for explaining the workflow. Never used in market analysis. */
export const DEMO_SCENARIOS=[
 {id:'gold-up',asset:'Gold',direction:'Bullish',note:'Example: a completed breakout and supporting momentum suggest an upward bias.',step:1},
 {id:'btc-down',asset:'Bitcoin',direction:'Bearish',note:'Example: a completed breakdown and weakening momentum suggest a downward bias.',step:-1},
 {id:'gold-wait',asset:'Gold',direction:'Wait',note:'Example: conflicting indicators leave no clear directional setup.',step:0},
] as const;
export type DemoScenario=typeof DEMO_SCENARIOS[number];
export function demoCandles(s:DemoScenario){
 let last=100;
 return Array.from({length:18},(_,i)=>{
  const open=last,delta=s.step===0?[1,-2,1,2,-2,-1][i%6]:s.step*([2,3,-1,2,1,3][i%6]);
  const close=open+delta;last=close;
  return {open,close,high:Math.max(open,close)+.8+(i%3)*.4,low:Math.min(open,close)-.8-(i%2)*.5};
 });
}

export const TICKS_PER_CANDLE=24;
export const DEMO_TICK_MS=125;
const PATTERN=[2,3,-1,2,1,3];
const RANGE=[1,-2,1,2,-2,0];
function candleMove(s:DemoScenario,i:number){return (s.step===0?RANGE[i%6]:s.step*PATTERN[i%6])*.001;}
function openAt(s:DemoScenario,i:number){
 const cycles=Math.floor(i/6),remainder=i%6;
 const cycle=Array.from({length:6},(_,j)=>candleMove(s,j)).reduce((a,b)=>a+b,0);
 let partial=0;for(let j=0;j<remainder;j++)partial+=candleMove(s,j);
 return 100*Math.exp(cycles*cycle+partial);
}
/** Deterministic miniature tick path. Only past ticks contribute to the forming candle's high and low. */
function sampledCandle(s:DemoScenario,i:number,ticks:number){
 const open=openAt(s,i),move=candleMove(s,i);let high=open,low=open,close=open;
 for(let k=1;k<=ticks;k++){
  const progress=k/TICKS_PER_CANDLE;
  const wiggle=Math.sin(progress*Math.PI)*(Math.sin(progress*4*Math.PI+i*1.27)*.0016);
  close=open*Math.exp(move*progress+wiggle);
  high=Math.max(high,close);low=Math.min(low,close);
 }
 return {index:i,open,high,low,close,closed:ticks===TICKS_PER_CANDLE};
}
/** A rolling 18-candle chart, with 17 completed bars and a forming candle. Loop after 12 minutes. */
export function demoFrame(s:DemoScenario,tick:number){
 const elapsed=Math.max(0,Math.floor(Number.isFinite(tick)?tick:0))%(240*TICKS_PER_CANDLE);
 const current=17+Math.floor(elapsed/TICKS_PER_CANDLE),ticks=elapsed%TICKS_PER_CANDLE;
 const candles=Array.from({length:18},(_,j)=>{const i=current-17+j;return sampledCandle(s,i,i===current?ticks:TICKS_PER_CANDLE);});
 return {candles,progress:ticks/TICKS_PER_CANDLE,seconds:Math.ceil((TICKS_PER_CANDLE-ticks)*DEMO_TICK_MS/1000)};
}
