import {adx,atr,bollinger,donchian,ema,macd,rsi,supertrend,type Series} from './indicators';
import {TF_MS,type AlertEvent,type Bar,type Check,type Direction,type EvalCtx,type Levels,type Overlay,type StrategyResult,type TF} from './types';

/** Shared, memoized indicator bundle: each indicator is computed once per candle array, however many strategies read it. */
export class Ind{
 readonly close:number[];
 private memo=new Map<string,unknown>();
 constructor(readonly bars:Bar[]){this.close=bars.map(b=>b.close);}
 private m<T>(k:string,f:()=>T):T{if(!this.memo.has(k))this.memo.set(k,f());return this.memo.get(k) as T;}
 ema(p:number):Series{return this.m('ema'+p,()=>ema(this.close,p));}
 rsi(p=14):Series{return this.m('rsi'+p,()=>rsi(this.close,p));}
 atr(p=14):Series{return this.m('atr'+p,()=>atr(this.bars,p));}
 adx(p=14){return this.m('adx'+p,()=>adx(this.bars,p));}
 macd(f=12,s=26,g=9){return this.m(`macd${f}.${s}.${g}`,()=>macd(this.close,f,s,g));}
 bb(p=20,k=2){return this.m(`bb${p}.${k}`,()=>bollinger(this.close,p,k));}
 don(p=20){return this.m('don'+p,()=>donchian(this.bars,p));}
 st(p=10,k=3){return this.m(`st${p}.${k}`,()=>supertrend(this.bars,p,k));}
}
const inds=new WeakMap<Bar[],Ind>();
export const indFor=(bars:Bar[])=>{let i=inds.get(bars);if(!i){i=new Ind(bars);inds.set(bars,i);}return i;};

export const chk=(label:string,ok:boolean,kind:Check['kind']='context'):Check=>({label,ok,kind});
/** Human-readable price for explanation text. */
export const fmtP=(x:number)=>x.toFixed(Math.abs(x)<10?4:2);
export const num=(v:number|null|undefined):number|null=>v===null||v===undefined||!Number.isFinite(v)?null:+v.toFixed(6);

/** Index of the last completed higher-timeframe candle that had already closed when execution bar `i` closed (no look-ahead). */
export function htfIndex(exec:Bar[],i:number,execTf:TF,htf:Bar[],htfTf:TF):number{
 const t=exec[i].timestamp+TF_MS[execTf];let lo=0,hi=htf.length-1,ans=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(htf[mid].timestamp+TF_MS[htfTf]<=t){ans=mid;lo=mid+1;}else hi=mid-1;}
 return ans;
}

export type Point={dir:Direction;checks:Check[];trigger:boolean;stop?:number;tp1?:number;tp2?:number;tp3?:number;atr?:number|null};
export type Built={
 warmup:number;validBars:number;lifeBars:number;cooldown:number;
 at:(i:number)=>Point;
 indicators:(i:number)=>Record<string,number|null>;
 overlays:Overlay[];
 /** state-type strategies (trend filters) report a direction but never raise a trade signal */
 stateOnly?:boolean;
 falseBreakout?:(i:number)=>'none'|'bull-trap'|'bear-trap';
 riskModel:string;note?:string;
 /** strategy-specific dashboard values for the latest completed candle */
 details?:(i:number)=>{label:string;value:string}[];
 /** MarketPulse strategies: also report "potential setup detected" and "setup expired" transitions as alert events */
 transitions?:boolean;
 /** a strategy-specific notable event on candle `i` (liquidity sweep, squeeze, stage change…); takes priority over generic transitions */
 customEvent?:(i:number)=>Omit<AlertEvent,'time'>|null;
};

/** Generic risk model used when a strategy defines no stops of its own: stop 1.5 ATR, targets 1.5R and 3R. Proposed, not original. */
export function genericLevels(dir:'BULLISH'|'BEARISH',entry:number,a:number|null|undefined):{stop:number;tp1:number;tp2:number}|null{
 if(!a||a<=0)return null;const s=dir==='BULLISH'?1:-1,risk=1.5*a;
 return {stop:entry-s*risk,tp1:entry+s*1.5*risk,tp2:entry+s*3*risk};
}
const mkLevels=(dir:'BULLISH'|'BEARISH',entry:number,stop:number,tp1:number,tp2:number|null,tp3:number|null=null):Levels=>{
 const risk=Math.abs(entry-stop);
 return {entry:num(entry)!,stopLoss:num(stop)!,takeProfit1:num(tp1)!,takeProfit2:tp2===null?null:num(tp2),takeProfit3:tp3===null?null:num(tp3),riskReward:risk>0?+(Math.abs(tp1-entry)/risk).toFixed(2):null};
};
/** Walks forward from a signal. If TP and SL fall inside the same candle the order is unknown, so the loss is assumed (conservative). */
export function outcome(bars:Bar[],from:number,dir:'BULLISH'|'BEARISH',stop:number,tp1:number):{result:'tp'|'sl'|'open';index:number}{
 for(let j=from+1;j<bars.length;j++){
  const hitSl=dir==='BULLISH'?bars[j].low<=stop:bars[j].high>=stop,hitTp=dir==='BULLISH'?bars[j].high>=tp1:bars[j].low<=tp1;
  if(hitSl)return {result:'sl',index:j};
  if(hitTp)return {result:'tp',index:j};
 }
 return {result:'open',index:bars.length-1};
}

const base=(over:Partial<StrategyResult>):StrategyResult=>({status:'monitoring',direction:'NEUTRAL',strength:null,levels:null,checks:[],reasons:[],invalidations:[],conflicts:[],indicators:{},signalTime:null,expiresAt:null,overlays:[],history:[],...over});
export const unavailable=(status:StrategyResult['status'],note:string):StrategyResult=>base({status,note});

/** Turns a strategy's per-candle `at(i)` function into a lifecycle result. Everything derives from completed candles only. */
export function runBuilt(ctx:EvalCtx,b:Built):StrategyResult{
 const bars=ctx.bars,n=bars.length;
 if(n<b.warmup+2)return unavailable('insufficient-data',`Needs at least ${b.warmup+2} completed candles, have ${n}.`);
 type Sig={i:number;dir:'BULLISH'|'BEARISH';entry:number;stop:number;tp1:number;tp2:number|null;tp3:number|null};
 const sigs:Sig[]=[];let lastI=-1e9;
 for(let i=b.warmup;i<n;i++){
  const p=b.at(i);
  if(!p.trigger||p.dir==='NEUTRAL'||i-lastI<=b.cooldown)continue;
  const entry=bars[i].close,g=p.stop!==undefined&&p.tp1!==undefined?{stop:p.stop,tp1:p.tp1,tp2:p.tp2??null,tp3:p.tp3??null}:genericLevels(p.dir,entry,p.atr);
  if(!g)continue;
  sigs.push({i,dir:p.dir,entry,stop:g.stop,tp1:g.tp1,tp2:'tp2' in g?(g.tp2 as number|null):null,tp3:'tp3' in g?(g.tp3 as number|null):null});lastI=i;
 }
 const history=(ctx.fullHistory?sigs:sigs.slice(-40)).map(s=>({time:bars[s.i].timestamp,direction:s.dir,entry:s.entry,stopLoss:s.stop,takeProfit1:s.tp1}));
 const overlays=[...b.overlays];
 for(const s of sigs.slice(-25))overlays.push({kind:'marker',time:bars[s.i].timestamp,position:s.dir==='BULLISH'?'below':'above',text:s.dir==='BULLISH'?'Buy setup':'Sell setup',tone:s.dir==='BULLISH'?'up':'down'});
 const cur=b.at(n-1),latest=sigs[sigs.length-1];
 const stat=(p:Point):'idle'|'potential'|'awaiting'=>{if(p.dir==='NEUTRAL')return 'idle';const cx=p.checks.filter(c=>c.kind==='context'),cf=p.checks.filter(c=>c.kind==='confirm').every(c=>c.ok);return cx.every(c=>c.ok)&&!cf?'awaiting':cx.length&&cx.filter(c=>c.ok).length/cx.length>=0.6?'potential':'idle';};
 const eventFor=(i:number):AlertEvent|undefined=>{
  const t=bars[i].timestamp,c=b.customEvent?.(i);if(c)return {...c,time:t};
  if(!b.transitions||i<b.warmup+1)return undefined;
  const now=b.at(i),prev=b.at(i-1),sn=stat(now),sp=stat(prev),fresh=sigs.some(x=>x.i===i);
  if(fresh)return undefined;
  if(sn!=='idle'&&sp==='idle')return {key:`potential:${t}:${now.dir}`,title:`potential ${now.dir==='BULLISH'?'bullish':'bearish'} setup detected, waiting for confirmation`,kind:'regime',time:t};
  if(sn==='idle'&&sp!=='idle')return {key:`expired:${t}`,title:'the earlier setup expired or was invalidated',kind:'risk',time:t};
  return undefined;
 };
 const indicators=b.indicators(n-1),fb=b.falseBreakout?.(n-1);
 const details=b.details?.(n-1),event=eventFor(n-1);
 const out=(o:Partial<StrategyResult>)=>base({indicators,overlays,history,falseBreakout:fb,details,event,note:`${b.riskModel}${b.note?' '+b.note:''}`,...o});
 const ratio=(cs:Check[])=>cs.length?Math.round(100*cs.filter(c=>c.ok).length/cs.length):0;

 if(latest&&n-1-latest.i<=b.lifeBars){
  const age=n-1-latest.i,o=outcome(bars,latest.i,latest.dir,latest.stop,latest.tp1);
  const status=o.result==='tp'?'tp-reached':o.result==='sl'?'sl-reached':age<=b.validBars?'confirmed':'active-paper-signal';
  const lv=mkLevels(latest.dir,latest.entry,latest.stop,latest.tp1,latest.tp2,latest.tp3),at=b.at(latest.i);
  overlays.push({kind:'zone',label:'Take-profit zone',fromTime:bars[latest.i].timestamp,top:Math.max(latest.entry,latest.tp1),bottom:Math.min(latest.entry,latest.tp1),tone:'tp'},{kind:'zone',label:'Stop-loss zone',fromTime:bars[latest.i].timestamp,top:Math.max(latest.entry,latest.stop),bottom:Math.min(latest.entry,latest.stop),tone:'sl'});
  return out({status,direction:latest.dir,strength:ratio(at.checks),levels:lv,checks:at.checks,signalTime:bars[latest.i].timestamp,expiresAt:bars[latest.i].timestamp+TF_MS[ctx.tf]*(b.lifeBars+1),
   reasons:at.checks.filter(c=>c.ok).map(c=>c.label),invalidations:[`Price ${latest.dir==='BULLISH'?'trades at or below':'trades at or above'} the stop-loss ${fmtP(latest.stop)}`]});
 }
 const ctxChecks=cur.checks.filter(c=>c.kind==='context'),confirmOk=cur.checks.filter(c=>c.kind==='confirm').every(c=>c.ok);
 const strength=cur.dir==='NEUTRAL'?null:ratio(cur.checks);
 if(b.stateOnly)return out({status:'monitoring',direction:cur.dir,strength,checks:cur.checks,reasons:cur.checks.filter(c=>c.ok).map(c=>c.label)});
 let status:StrategyResult['status']='monitoring';
 if(cur.dir!=='NEUTRAL'){
  if(ctxChecks.every(c=>c.ok)&&!confirmOk)status='awaiting-confirmation';
  else if(ctxChecks.length&&ctxChecks.filter(c=>c.ok).length/ctxChecks.length>=0.6)status='potential-setup';
 }
 const lvPoint=cur.dir==='NEUTRAL'?null:(cur.stop!==undefined&&cur.tp1!==undefined?{stop:cur.stop,tp1:cur.tp1,tp2:cur.tp2??null}:genericLevels(cur.dir,bars[n-1].close,cur.atr));
 const lv=lvPoint&&status!=='monitoring'?mkLevels(cur.dir as 'BULLISH'|'BEARISH',bars[n-1].close,lvPoint.stop,lvPoint.tp1,lvPoint.tp2??null):null;
 // hypothetical setups get the same green/red areas as live signals, anchored at the last completed candle
 if(lv)overlays.push({kind:'zone',label:'Hypothetical take-profit zone',fromTime:bars[n-1].timestamp,top:Math.max(lv.entry,lv.takeProfit1),bottom:Math.min(lv.entry,lv.takeProfit1),tone:'tp'},{kind:'zone',label:'Hypothetical stop-loss zone',fromTime:bars[n-1].timestamp,top:Math.max(lv.entry,lv.stopLoss),bottom:Math.min(lv.entry,lv.stopLoss),tone:'sl'});
 return out({status,direction:cur.dir,strength,levels:lv,checks:cur.checks,
  reasons:cur.checks.filter(c=>c.ok).map(c=>c.label),
  conflicts:cur.dir==='NEUTRAL'?[]:cur.checks.filter(c=>!c.ok).map(c=>`Missing: ${c.label}`),
  invalidations:lv?[`Price ${cur.dir==='BULLISH'?'closes below':'closes above'} ${fmtP(lv.stopLoss)} (hypothetical stop)`]:[],
  note:`${b.riskModel}${lv?' Levels are hypothetical, shown as if the setup triggered at the last close.':''}`});
}
/** Direction label from two comparable numbers. */
export const dirOf=(a:number|null,b:number|null):Direction=>a===null||b===null?'NEUTRAL':a>b?'BULLISH':a<b?'BEARISH':'NEUTRAL';
export const lineOverlay=(bars:Bar[],s:Series,label:string,color:string,keep=200):Overlay=>({kind:'line',label,color,points:bars.map((b,i)=>({time:b.timestamp,value:s[i]})).filter((p):p is {time:number;value:number}=>p.value!==null).slice(-keep)});
