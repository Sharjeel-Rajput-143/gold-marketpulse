import {validBar,type LiveBar,type ChartInterval} from './live-chart';
export const VERSION='candle-context-v1';
export const STEP:Record<ChartInterval,number>={'1m':60000,'2m':120000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const MIN=30,WINDOW=500,TEST=150,PRIOR=20;
type Example={keys:string[];y:0|1|null};
const sign=(b:LiveBar)=>b.c>b.o?'U':b.c<b.o?'D':'F';
function keys(b:LiveBar[],i:number,step:number):string[]|null{
 if(i<4||b.slice(i-4,i+1).some((x,k,a)=>k>0&&x.t-a[k-1].t!==step))return null;
 const last=b[i],trend=last.c>b[i-4].c?'U':last.c<b[i-4].c?'D':'F';
 const one=sign(last);
 return [one,one+'|'+trend,b.slice(i-2,i+1).map(sign).join('')+'|'+trend];
}
function estimate(ex:Example[],k:string[]){
 const pool=ex.slice(-WINDOW),all=pool.filter(x=>x.y!==null);
 if(all.length<MIN)return null;
 const base=(all.reduce((s,x)=>s+(x.y??0),0)+1)/(all.length+2);
 let p=base,n=0,flat=0,total=0,depth=0;
 for(let d=0;d<k.length;d++){
  const matches=pool.filter(x=>x.keys[d]===k[d]),resolved=matches.filter(x=>x.y!==null);
  if(resolved.length<MIN)break;
  p=(resolved.reduce((s,x)=>s+(x.y??0),0)+PRIOR*p)/(resolved.length+PRIOR);
  n=resolved.length;flat=matches.length-resolved.length;total=matches.length;depth=d+1;
 }
 return depth?{p,base,n,flat,total,depth}:null;
}
export function candleProbability(input:LiveBar[],tf:ChartInterval,now:number){
 const step=STEP[tf],bars=[...new Map(input.filter(b=>b.closed===true&&validBar(b)&&b.t+step<=now).map(b=>[b.t,b])).values()].sort((a,b)=>a.t-b.t).slice(-1000);
 const last=bars.at(-1),target=last?last.t+step:null;
 const history:Example[]=[];let count=0,brier=0,baseline=0,correct=0,ties=0;
 for(let i=4;i<bars.length-1;i++){
  const k=keys(bars,i,step),next=bars[i+1];if(!k||next.t-bars[i].t!==step)continue;
  const y=next.c===next.o?null:next.c>next.o?1:0;
  // Each historical forecast sees only outcomes that were already closed at that point.
  if(i>=bars.length-TEST-1&&y!==null){
   const p=estimate(history,k);
   if(p){count++;brier+=(p.p-y)**2;baseline+=(p.base-y)**2;if(p.p===.5)ties++;else if((p.p>.5?1:0)===y)correct++;}
  }
  history.push({keys:k,y});
 }
 const k=keys(bars,bars.length-1,step),model=k?estimate(history,k):null;
 const stale=target===null||now>=target+step||now<target;
 const up=!stale&&model?Math.round(model.p*100):null;
 return {version:VERSION,up,down:up===null?null:100-up,target,expires:target===null?null:target+step,stale,sample:model?.n??0,flat:model?.flat??0,depth:model?.depth??0,history:bars.length,validation:{count,accuracy:count>=MIN?Math.round(100*correct/count):null,ties,brier:count>=MIN?brier/count:null,baseline:count>=MIN?baseline/count:null}};
}
