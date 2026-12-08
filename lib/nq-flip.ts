// Pure dry-run planner. No broker calls or order execution.
export const NQ_PROPOSED_SETTINGS={lots:0.05,takeProfit:null,stopLoss:null,live:false,overnight:false} as const;
export type Side='BUY'|'SELL';
export type Position={side:Side;lots:number};
export function planFlip(input:{enabled:boolean;inWindow:boolean;fresh:boolean;duplicate:boolean;signal:Side|'WAIT';positions:Position[];closeConfirmed?:boolean;closePending?:boolean}){
 const wait=(reason:string)=>({action:'WAIT' as const,reason});
 if(!input.enabled)return wait('Disabled');
 if(!input.inWindow)return wait('Outside window');
 if(!input.fresh)return wait('Stale data');
 if(input.duplicate)return wait('Already handled');
 if(input.signal==='WAIT')return wait('No signal');
 if(input.closePending&&!input.closeConfirmed)return wait('Close not confirmed; needs attention');
 if(input.positions.length>1)return wait('Multiple positions; needs attention');
 const p=input.positions[0];
 if(p?.side===input.signal)return wait('Already in desired direction');
 if(p)return {action:'SIMULATE_CLOSE' as const,reason:'Opposite position; require confirmed close and fresh position read before opening'};
 return {action:'SIMULATE_OPEN' as const,side:input.signal,lots:NQ_PROPOSED_SETTINGS.lots,reason:'Flat account; simulated order only'};
}
