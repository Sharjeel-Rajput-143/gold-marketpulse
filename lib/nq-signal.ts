export type NqBar={t:number;o:number;h:number;l:number;c:number};
export function nqSignal(bars:NqBar[],gap:number|null,now=Date.now()){
 const wait=(reason:string)=>({direction:'WAIT',reason,at:bars.at(-1)?.t??null,ema9:null,ema20:null});
 if(gap===null||!Number.isFinite(gap)||gap<=0)return wait('Minimum EMA gap must be configured');
 if(bars.length<60)return wait('Insufficient history');
 const last=bars[bars.length-1];if(now-last.t<300000||now-last.t>600000)return wait('Stale or forming candle');
 if(!bars.slice(-60).every((b,i,a)=>[b.o,b.h,b.l,b.c,b.t].every(Number.isFinite)&&(i===0||b.t-a[i-1].t===300000)))return wait('Invalid or missing candles');
 const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(last.t+300000);
 const get=(k:string)=>p.find(x=>x.type===k)?.value??'';
 const minute=Number(get('hour'))*60+Number(get('minute'));
 if(['Sat','Sun'].includes(get('weekday'))||minute<575||minute>=955)return wait('Outside regular strategy window');
 let f=0,s=0,prior=0;for(let i=0;i<bars.length;i++){const b=bars[i],c=(b.o+b.h+b.l+b.c)/4;prior=f-s;f=i?f+(c-f)*2/10:c;s=i?s+(c-s)*2/21:c;}
 const d=f-s;const direction=d>=gap&&prior>=gap?'BUY':d<=-gap&&prior<=-gap?'SELL':'WAIT';
 return {direction,reason:'Two closed HA-close EMA bars; opening bias parity not yet validated',at:last.t,ema9:f,ema20:s};
}