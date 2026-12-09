/**
 * Floating profit/loss for open USTEC positions, by direction. A BUY gains when the market is above its open price and is valued at the
 * bid (where it would be closed); a SELL gains when the market is below its open price and is valued at the ask.
 * Money is the account currency (USC on a Cent account). Per-position figures are ESTIMATES (quote x lots x POINT_VALUE, no swap or
 * commission); the account total uses the exact equity - balance whenever the account holds nothing but USTEC.
 */
export type PnlPosition={side:'BUY'|'SELL';lots:number;openPrice:number|null};
/** Account-currency units per index point per 1.0 lot on USTEC (contract size 0.01 on a Cent account). */
export const POINT_VALUE=1;

export function positionPnl(p:PnlPosition,bid:number|null|undefined,ask:number|null|undefined):number|null{
 if(p.openPrice===null||!Number.isFinite(p.openPrice))return null;
 const mkt=p.side==='BUY'?bid:ask;
 if(mkt===null||mkt===undefined||!Number.isFinite(mkt)||mkt<=0)return null;
 const points=p.side==='BUY'?mkt-p.openPrice:p.openPrice-mkt;
 return Math.round(points*p.lots*POINT_VALUE*100)/100;
}
export type Total={value:number;basis:'account'|'estimate'};
export function totalPnl(ps:PnlPosition[],bid:number|null|undefined,ask:number|null|undefined,acct?:{balance:number;equity:number;otherInstrumentPositions:number}):Total|null{
 if(!ps.length)return null;
 if(acct&&acct.otherInstrumentPositions===0&&Number.isFinite(acct.equity-acct.balance))return {value:Math.round((acct.equity-acct.balance)*100)/100,basis:'account'};
 const each=ps.map(p=>positionPnl(p,bid,ask));
 if(each.some(v=>v===null))return null;
 return {value:Math.round((each as number[]).reduce((a,b)=>a+b,0)*100)/100,basis:'estimate'};
}
export const pnlTone=(v:number|null):'profit'|'loss'|'flat'|'none'=>v===null?'none':v>0?'profit':v<0?'loss':'flat';
export const fmtPnl=(v:number|null)=>v===null?'—':`${v>0?'▲ +':v<0?'▼ −':''}${Math.abs(v).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
