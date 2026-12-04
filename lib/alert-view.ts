import {describeAlert,type AlertDir,type AlertInfo} from './alertinfo';
export type SavedAlert={id:string;title:string;at:string;dir?:AlertDir;asset?:string};
export type AlertGroup={alert:SavedAlert;info:AlertInfo;records:SavedAlert[]};
const time=(a:SavedAlert)=>Date.parse(a.at);
export function validAlert(a:unknown):a is SavedAlert{
 if(!a||typeof a!=='object')return false;
 const r=a as Partial<SavedAlert>;
 return typeof r.id==='string'&&r.id.length>0&&typeof r.title==='string'&&typeof r.at==='string'&&Number.isFinite(Date.parse(r.at))&&(r.asset===undefined||typeof r.asset==='string')&&(r.dir===undefined||r.dir===null||['UP','DOWN','MIXED'].includes(r.dir));
}
export function normalizedAlertText(text:string){return text.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').trim().toLowerCase();}
export function alertGroups(input:SavedAlert[]):AlertGroup[]{
 const rows=[...input].filter(validAlert).sort((a,b)=>time(b)-time(a));
 const groups:AlertGroup[]=[],recent=new Map<string,AlertGroup>();
 for(const a of rows){
  const info=describeAlert(a),family=info.kind==='outlook'?a.id.split(':').slice(0,a.id.startsWith('tech:')?3:2).join(':'):null;
  // Group only identical news/outlook messages. Never combine different signals, trade events or reminders.
  const key=JSON.stringify([info.kind,info.asset,info.direction,info.window,normalizedAlertText(info.text)]);
  // Opposing outlook signals interrupt a repeat group for the same asset/timeframe.
  if(family)for(const [k,g] of recent)if(g.info.kind==='outlook'&&g.alert.id.split(':').slice(0,g.alert.id.startsWith('tech:')?3:2).join(':')===family&&g.info.direction!==info.direction)recent.delete(k);
  const prev=recent.get(key);
  if((info.kind==='outlook'||info.kind==='news')&&prev&&time(prev.alert)-time(a)<=15*60000){prev.records.push(a);continue;}
  const group={alert:a,info,records:[a]};groups.push(group);
  if(info.kind==='outlook'||info.kind==='news')recent.set(key,group);
 }
 return groups;
}
export function filterGroups(groups:AlertGroup[],kind:string,asset:string,query:string){
 const q=normalizedAlertText(query);
 return groups.filter(g=>(kind==='ALL'||g.info.kind===kind)&&(asset==='ALL'||(asset==='GOLD'?/gold|xau/i: /btc|bitcoin/i).test(g.info.asset))&&(!q||normalizedAlertText([g.info.kindLabel,g.info.asset,g.info.asset==='BTC'?'Bitcoin':g.info.asset==='GOLD'?'Gold':'',g.info.text,g.info.direction??'',g.info.window].join(' ')).includes(q)));
}
