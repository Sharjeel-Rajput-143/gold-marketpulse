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
