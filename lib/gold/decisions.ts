import {SETTINGS,type Quote,type Signal,type State} from './scalper';

/**
 * Explains what the paper engine did with each new closed candle, for later review. It only READS the result of `step`; it never
 * changes a decision or a threshold. The pressure limits below mirror `step`'s confirmation rule (BUY >= 75, SELL <= 25).
 */
export const BUY_PRESSURE=75,SELL_PRESSURE=25;
export type FrameNote={tf:string;bias:string;reason:string;buyVotes:number;sellVotes:number};
/** data-pending and data-missed are about candle availability; only `rejected` and `flip-rejected` are strategy decisions. */
export type Kind='entry'|'rejected'|'exit-target'|'exit-loss'|'exit-flip'|'flip-rejected'|'no-data'|'data-pending'|'data-missed';
export type RejectKey='not-aligned'|'pressure'|'news'|'paused'|'cooldown'|'spread';
export type Decision={at:number;sessionId:number;kind:Kind;candle:number|null;signal:string;holding:string;buyer:number|null;bid:number|null;ask:number|null;
 keys:RejectKey[];reasons:string[];frames:FrameNote[];pnl?:number;afterFlip?:boolean;/** how long this candle was DATA_PENDING before being judged */waitedMs?:number};
type Ctx={sessionId:number;now:number;news:{clear:boolean;reason:string};paused:boolean;maxSpread:number};

function pressureProblem(s:Signal):string|null{
 if(s.buyer===null)return 'Candle pressure unavailable';
 if(s.direction==='BUY'&&s.buyer<BUY_PRESSURE)return `Buyer pressure ${s.buyer.toFixed(0)}% is below ${BUY_PRESSURE}%`;
 if(s.direction==='SELL'&&s.buyer>SELL_PRESSURE)return `Buyer pressure ${s.buyer.toFixed(0)}% is above ${SELL_PRESSURE}%`;
 return null;
}

export function explain(prev:State,next:State,signal:Signal&{frames?:FrameNote[]},quote:Quote,ctx:Ctx):Decision|null{
 const base={at:ctx.now,sessionId:ctx.sessionId,candle:signal.closedAt||null,signal:signal.direction,holding:prev.side,buyer:signal.buyer,bid:quote.bid,ask:quote.ask,keys:[] as RejectKey[],reasons:[] as string[],frames:signal.frames??[]};
 if(prev.side==='WAIT'&&next.side!=='WAIT')return {...base,kind:'entry',reasons:[`Opened ${next.side}: all timeframes aligned and pressure confirmed`]};
 if(prev.side!=='WAIT'&&next.side==='WAIT'){
  const pnl=Math.round((next.realized-prev.realized)*100)/100;
  const kind:Kind=pnl>=SETTINGS.targetUSC?'exit-target':pnl<=-SETTINGS.lossUSC?'exit-loss':'exit-flip';
  return {...base,kind,pnl,reasons:[next.reason]};
 }
 // From here on nothing opened or closed. Only a candle the engine has just consumed is worth recording.
 if(!(signal.closedAt>prev.lastCandle&&next.lastCandle===signal.closedAt))return null;
 if(prev.side!=='WAIT'){
  if(signal.direction==='WAIT'||signal.direction===prev.side)return null;
  const p=pressureProblem(signal);
  return p?{...base,kind:'flip-rejected',keys:['pressure'],reasons:[p]}:null;
 }
 const keys:RejectKey[]=[],reasons:string[]=[];
 const no=(k:RejectKey,r:string)=>{keys.push(k);reasons.push(r);};
 if(signal.direction==='WAIT')no('not-aligned','M1, M5 and M15 are not aligned'+(signal.frames?.length?': '+signal.frames.map(f=>`${f.tf} ${f.bias} (${f.reason})`).join(' · '):''));
 else{const p=pressureProblem(signal);if(p)no('pressure',p);}
 if(!ctx.news.clear)no('news',ctx.news.reason);
 if(ctx.paused)no('paused','New entries are paused');
 if(ctx.now<prev.cooldownUntil)no('cooldown',`Cooling down for another ${Math.ceil((prev.cooldownUntil-ctx.now)/1000)}s`);
 if(quote.ask-quote.bid>ctx.maxSpread)no('spread',`Spread ${(quote.ask-quote.bid).toFixed(2)} is above the ${ctx.maxSpread.toFixed(2)} cap`);
 return keys.length?{...base,kind:'rejected',keys,reasons}:null;
}
