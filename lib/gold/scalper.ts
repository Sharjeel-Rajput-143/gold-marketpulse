export const SETTINGS={lots:0.01,maxPositions:2,targetUSC:50,lossUSC:100,live:false} as const;
export type Direction='BUY'|'SELL'|'WAIT';
export type Candle={timestamp:number;open:number;high:number;low:number;close:number;closed:boolean};
export type Quote={bid:number;ask:number;at:number};
export type Signal={direction:Direction;closedAt:number;buyer:number|null;reason:string};
export function pressure(b:Candle[],now:number):number|null{
 const a=b.filter(x=>x.closed&&x.timestamp+60000<=now).sort((x,y)=>x.timestamp-y.timestamp).slice(-3);
 if(a.length!==3||now-a[2].timestamp-60000>=60000||a.some((x,i)=>![x.open,x.high,x.low,x.close,x.timestamp].every(Number.isFinite)||x.high<=x.low||x.close<x.low||x.close>x.high||x.open<x.low||x.open>x.high||(i>0&&x.timestamp-a[i-1].timestamp!==60000)))return null;
 return a.reduce((s,x,i)=>s+(i+1)*(x.close-x.low)/(x.high-x.low),0)*100/6;
}
export type State={side:Direction;entry:number;lastCandle:number;cooldownUntil:number;realized:number;cycles:number;reason:string;flips:number[]};
export const initial=():State=>({side:'WAIT',entry:0,lastCandle:0,cooldownUntil:0,realized:0,cycles:0,reason:'Paper mode stopped',flips:[]});
export function pnl(s:State,q:Quote,ouncesPerLot:number){return s.side==='WAIT'?0:(s.side==='BUY'?q.bid-s.entry:s.entry-q.ask)*ouncesPerLot*SETTINGS.lots*SETTINGS.maxPositions*100;}
export function step(s:State,signal:Signal,q:Quote,now:number,ouncesPerLot:number,maxSpread:number,entryAllowed:boolean):State{
 if(![q.bid,q.ask,q.at,ouncesPerLot,maxSpread].every(Number.isFinite)||q.bid<=0||q.ask<q.bid||now-q.at>10000||q.at>now+1000||ouncesPerLot<=0||maxSpread<=0)return {...s,reason:'WAIT: invalid or stale quote / contract settings'};
 const net=pnl(s,q,ouncesPerLot),fresh=signal.closedAt>s.lastCandle&&signal.closedAt<=now&&now-signal.closedAt<60000;
 const confirmed=fresh&&signal.direction!=='WAIT'&&signal.buyer!==null&&(signal.direction==='BUY'?signal.buyer>=75:signal.buyer<=25);
 const flip=confirmed&&s.side!=='WAIT'&&signal.direction!==s.side;
 if(s.side!=='WAIT'&&(net>=SETTINGS.targetUSC||net<=-SETTINGS.lossUSC||flip)){
 const flips=s.flips.filter(t=>now-t<900000);if(flip)flips.push(now);
 return {...s,side:'WAIT',entry:0,realized:s.realized+net,cycles:s.cycles+1,lastCandle:Math.max(s.lastCandle,signal.closedAt),cooldownUntil:now+(flips.length>=2?900000:120000),flips,reason:net>=SETTINGS.targetUSC?'Paper target booked':net<=-SETTINGS.lossUSC?'Paper loss limit reached':'Paper reversal exit; await fresh opposite setup'};
 }
 if(!fresh)return s;
 const next={...s,lastCandle:signal.closedAt};
 if(s.side!=='WAIT')return {...next,reason:'Monitoring paper basket'};
 if(!entryAllowed||!confirmed||now<s.cooldownUntil||q.ask-q.bid>maxSpread)return {...next,reason:'WAIT: entry protection or confirmation'};
 return {...next,side:signal.direction,entry:signal.direction==='BUY'?q.ask:q.bid,reason:'Opened two simulated positions'};
}
