export type Range={from:number;to:number};
type Timed={t:number};
export function viewportAfterRefresh(before:Timed[],after:Timed[],range:Range|null):Range|null{
 if(!range||!before.length||!after.length||!Number.isFinite(range.from)||!Number.isFinite(range.to)||range.to<=range.from)return null;
 // Keep the right edge attached to newest data if the user was already following live.
 if(range.to>=before.length-2){const delta=after.length-before.length;return {from:range.from+delta,to:range.to+delta};}
 // Preserve the timestamp at the center of a panned view when old history is trimmed or prepended.
 const i=Math.max(0,Math.min(before.length-1,Math.round((range.from+range.to)/2))),t=before[i].t;
 let j=after.findIndex(x=>x.t===t);
 if(j<0){j=after.findIndex(x=>x.t>=t);if(j<0)j=after.length-1;}
 return {from:range.from+j-i,to:range.to+j-i};
}
export function zoomRange(range:Range,factor:number,max=1000):Range{
 const width=range.to-range.from,newWidth=Math.max(8,Math.min(max,width*factor));
 return {from:range.to-newWidth,to:range.to};
}
