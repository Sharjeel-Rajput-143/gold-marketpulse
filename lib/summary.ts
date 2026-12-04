import type {Asset,Direction,Event,Signal,TechSignal,Timeframe} from './types';

const SHORT:Timeframe[]=['5m','15m','30m'],LONG:Timeframe[]=['1h','4h','1d'];
const word=(d:Direction)=>d.charAt(0)+d.slice(1).toLowerCase();

/** Majority direction of a group of timeframes (null when there is no data). Ties and weak majorities count as neutral. */
function lean(items:TechSignal[]):Direction|null{
 if(!items.length)return null;
 const b=items.filter(i=>i.direction==='BULLISH').length,r=items.filter(i=>i.direction==='BEARISH').length;
 return b>r&&b*2>=items.length?'BULLISH':r>b&&r*2>=items.length?'BEARISH':'NEUTRAL';
}

export type Glance={bias:Direction|null;sentence:string;news:string;counts:{bull:number;bear:number;neutral:number;total:number}};
/** Plain-English one-liner from the per-timeframe signals and the headline signal. Descriptive only, never advice. */
export function glance(asset:Asset,techs:TechSignal[],news?:Signal):Glance{
 const bull=techs.filter(t=>t.direction==='BULLISH').length,bear=techs.filter(t=>t.direction==='BEARISH').length;
 const counts={bull,bear,neutral:techs.length-bull-bear,total:techs.length};
 const newsText=!news||news.itemsUsed<2?'Headlines: not enough evidence yet.':news.direction==='NEUTRAL'?'Headlines are mixed.':`Headlines lean ${news.direction.toLowerCase()}.`;
 if(!techs.length)return {bias:null,sentence:'Waiting for chart data…',news:newsText,counts};
 const s=lean(techs.filter(t=>SHORT.includes(t.tf))),l=lean(techs.filter(t=>LONG.includes(t.tf)));
 let sentence:string,bias:Direction;
 if(s&&l&&s===l){bias=s;sentence=s==='NEUTRAL'?'No clear trend on any timeframe.':`${word(s)} on both short-term and longer-term charts.`;}
 else if(s&&l&&s!=='NEUTRAL'&&l!=='NEUTRAL'){bias='NEUTRAL';sentence=`Mixed: ${s.toLowerCase()} short-term, ${l.toLowerCase()} longer-term.`;}
 else{bias=(l&&l!=='NEUTRAL'?l:s)??'NEUTRAL';const a=s&&s!=='NEUTRAL'?`${word(s)} short-term`:'',b=l&&l!=='NEUTRAL'?`${l.toLowerCase()} longer-term`:'';sentence=a&&b?`${a}, ${b}.`:`${a||word(l!)+' longer-term'}; the other timeframes are neutral.`;}
 void asset;
 return {bias,sentence,news:newsText,counts};
}

/** Explains one timeframe's signal in everyday words, from the same numbers the rule engine used. */
export function explainTech(t:TechSignal):string{
 const trend=t.emaFast>t.emaSlow?'the short-term average is above the longer one (uptrend)':t.emaFast<t.emaSlow?'the short-term average is below the longer one (downtrend)':'the averages are flat';
 const r=t.rsi;
 const rsi=r===null?'momentum (RSI) is unavailable':r>=70?`RSI ${r.toFixed(0)}: very strong buying, so a pullback is possible`:r>55?`RSI ${r.toFixed(0)}: buyers have the upper hand`:r<=30?`RSI ${r.toFixed(0)}: very heavy selling, so a bounce is possible`:r<45?`RSI ${r.toFixed(0)}: sellers have the upper hand`:`RSI ${r.toFixed(0)}: balanced`;
 const macd=t.macdHist>0?'MACD momentum is positive':t.macdHist<0?'MACD momentum is negative':'MACD momentum is flat';
 const head=t.direction==='NEUTRAL'?'No clear signal':word(t.direction);
 return `${head}: ${trend}; ${rsi}; ${macd}.`;
}

/** First upcoming HIGH-impact event (date-only events count until their day ends). */
export function nextImportant(events:Event[],now=Date.now()):Event|undefined{
 return events.filter(e=>e.status==='upcoming'&&e.impact==='HIGH'&&(e.timePrecision==='date'?Date.parse(e.time)+86400000>now:Date.parse(e.time)>now)).sort((a,b)=>a.time.localeCompare(b.time))[0];
}

/** Generic, non-predictive descriptions of what each release is. "Tends to" wording: reactions are never guaranteed. */
export const EVENT_WHY:Record<string,string>={
 FOMC:"The Fed's interest-rate decision. Rate cuts or a softer tone tend to help gold and Bitcoin; hikes or a firmer tone tend to weigh on them.",
 FOMC_MINUTES:'Detailed notes from the last Fed meeting. They can shift expectations for future rate moves.',
 CPI:'The main US inflation gauge. Hotter than expected tends to lift the dollar and weigh on gold and Bitcoin; cooler tends to help them.',
 PPI:'Wholesale inflation, an early hint of where consumer prices may go.',
 NFP:'The US jobs report. Very strong data tends to lift the dollar and yields (often negative for gold and Bitcoin); weak data tends to do the opposite.',
 UNEMPLOYMENT:'Share of people without jobs, released with the jobs report.',
 JOBLESS_CLAIMS:'Weekly count of new unemployment claims, a quick read on the job market.',
 PCE:"The Fed's preferred inflation measure, closely watched for rate expectations.",
 GDP:'The size and growth of the US economy.',
 RETAIL_SALES:'Consumer spending, a big driver of US growth.',
 ISM:'Business surveys on manufacturing or services activity.',
 JOLTS:'Number of open jobs, a gauge of labor demand.',
 ADP:'Private-sector jobs estimate, released ahead of the official jobs report.',
 FED_SPEECH:'Remarks by Fed officials can move interest-rate expectations.',
};
