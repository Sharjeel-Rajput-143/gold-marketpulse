export type AlertDir='UP'|'DOWN'|'MIXED'|null;
export type AlertKind='outlook'|'news'|'event'|'strategy'|'trade'|'other';
export type AlertInfo={kind:AlertKind;kindLabel:string;asset:string;direction:AlertDir;window:string;text:string};
export const KIND_OPTIONS:[AlertKind,string][]=[['outlook','Market outlook'],['news','News'],['event','Events'],['strategy','Strategies'],['trade','My trades']];

/** Typical look-ahead for a signal on each chart timeframe: about 2–4 candles of that timeframe. A rule of thumb, not a forecast horizon that has been tested. */
export const HORIZON:Record<string,string>={
 '1m':'next 3–10 min',M1:'next 3–10 min','2m':'next 4–12 min',M2:'next 4–12 min',M3:'next 6–15 min','5m':'next 10–20 min',M5:'next 10–20 min','15m':'next 30–60 min',M15:'next 30–60 min','30m':'next 1–2 hours',M30:'next 1–2 hours',
 '1h':'next 2–4 hours',H1:'next 2–4 hours','4h':'next 8–16 hours',H4:'next 8–16 hours','1d':'next 1–3 days',D1:'next 1–3 days',W1:'next 1–3 weeks',
};
export const DIR_LABEL:Record<'UP'|'DOWN'|'MIXED',string>={UP:'▲ Up',DOWN:'▼ Down',MIXED:'↕ Volatile'};
const TF_NAME:Record<string,string>={'1m':'1-minute','2m':'2-minute',M2:'2-minute','5m':'5-minute','15m':'15-minute','30m':'30-minute','1h':'1-hour','4h':'4-hour','1d':'daily',M1:'1-minute',M3:'3-minute',M5:'5-minute',M15:'15-minute',M30:'30-minute',H1:'1-hour',H4:'4-hour',D1:'daily',W1:'weekly'};
const toDir=(d:string):AlertDir=>/^(BULL|UP)/i.test(d)?'UP':/^(BEAR|DOWN)/i.test(d)?'DOWN':null;
const word=(d:AlertDir)=>d==='UP'?'up':d==='DOWN'?'down':'sideways';
const asset=(a:string)=>a==='BTC'?'Bitcoin':a==='GOLD'?'Gold':a;

/**
 * Turns a stored alert into forward-looking, plain-English fields: which asset, which way it leans, and over what window.
 * Works from the alert id (and optional saved extras), so alerts saved before this change are described too. These are rule-based
 * leans from indicators and headlines, not guarantees.
 */
export function describeAlert(a:{id:string;title:string;dir?:AlertDir;asset?:string}):AlertInfo{
 const p=a.id.split(':');
 if(p[0]==='tech'&&p[2]){const d=toDir(p[3]??'');return {kind:'outlook',kindLabel:'Outlook',asset:p[1],direction:d,window:HORIZON[p[2]]??'next few hours',text:`${asset(p[1])} now leans ${word(d)} on the ${TF_NAME[p[2]]??p[2]} chart.`};}
 if(p[0]==='signal'&&p[1]){const d=toDir(p[2]??'');return {kind:'outlook',kindLabel:'Outlook',asset:p[1],direction:d,window:'next few hours',text:`${asset(p[1])} leans ${word(d)} based on the latest news.`};}
 if(p[0]==='news')return {kind:'news',kindLabel:'News',asset:a.asset??'',direction:a.dir??null,window:'next minutes to hours',text:a.title};
 if(p[0]==='event'){const n=p[p.length-1];return {kind:'event',kindLabel:'Event',asset:'BTC · Gold',direction:'MIXED',window:/^\d+$/.test(n)?`in about ${n} min`:'soon',text:a.title.replace(/ in approximately \d+ minutes?$/,'')+': expect sharp, unpredictable moves.'};}
 if(p[0]==='strat'){
  const d=a.dir??(/bullish/i.test(a.title)?'UP':/bearish/i.test(a.title)?'DOWN':null),outcome=p[p.length-1]==='tp'||p[p.length-1]==='sl';
  return {kind:'strategy',kindLabel:'Strategy',asset:p[2]??'',direction:outcome?null:d,window:HORIZON[p[3]??'']??'',text:a.title};
 }
 if(p[0]==='trade')return {kind:'trade',kindLabel:'My trade',asset:p[1]==='XAUUSD'?'GOLD':p[1]==='BTCUSD'?'BTC':(p[1]??''),direction:null,window:'now',text:a.title};
 return {kind:'other',kindLabel:'Other',asset:a.asset??'',direction:a.dir??null,window:'',text:a.title};
}
/** Wording for NEW alerts, so what is shown on the desktop notification matches the table. */
export const outlookTitle=(assetName:string,dir:'UP'|'DOWN',tf:string)=>`${asset(assetName)} leans ${word(dir)} on the ${TF_NAME[tf]??tf} chart (${HORIZON[tf]??'next few hours'})`;
export const newsOutlookTitle=(assetName:string,dir:'UP'|'DOWN')=>`${asset(assetName)} leans ${word(dir)} based on the latest news (next few hours)`;
export const eventTitle=(title:string,min:number)=>`${title} is due in about ${min} min: expect sharp, unpredictable moves`;
