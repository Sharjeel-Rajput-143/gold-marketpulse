import type {Asset,Direction,Event,News,TechSignal} from './types';

/**
 * Short analysis brief for a news / event card. The direction is NOT taken from the headline text: it comes from where the
 * current running price sits inside the recent high–low range (about 24 hours of 1h candles). Near or above the high is
 * BULLISH, near or below the low is BEARISH, the middle is NEUTRAL. Descriptive and rule-based, never advice.
 */
export type BriefRow={label:string;text:string};
export type Brief={bias:Direction;title:string;rows:BriefRow[]};
export type RangeSignal={asset:Asset;direction:Direction;price:number;high:number;low:number;pos:number;note:string};
/** Latest price per asset (live feed). Used only when it agrees with the chart price, see `pick`. */
export type LiveMap=Partial<Record<Asset,number>>;

const NAME:Record<Asset,string>={BTC:'Bitcoin',GOLD:'Gold'};
const BARS=24;
const num=(v:number)=>v>=1000?v.toLocaleString('en-US',{maximumFractionDigits:0}):v.toFixed(2);

/** Live price when it is within 2% of the chart price (same market); otherwise the chart's own latest price, so a proxy feed never fakes a breakout. */
function pick(chart:number,live?:number){return live!==undefined&&Number.isFinite(live)&&live>0&&Math.abs(live/chart-1)<0.02?live:chart;}

export function rangeSignal(asset:Asset,techs:TechSignal[],live:LiveMap={}):RangeSignal|null{
 const mine=techs.filter(t=>t.asset===asset);
 const t=mine.find(x=>x.tf==='1h')??mine.find(x=>x.tf==='4h');
 if(!t)return null;
 const bars=(t.candles??[]).slice(-BARS);
 const highs=bars.length>=8?bars.map(c=>c.h):t.closes.slice(-BARS),lows=bars.length>=8?bars.map(c=>c.l):t.closes.slice(-BARS);
 if(highs.length<8)return null;
 const high=Math.max(...highs),low=Math.min(...lows);
 if(!(high>low))return null;
 const price=pick(t.price,live[asset]);
 const pos=(price-low)/(high-low);
 const pct=Math.round(Math.min(1,Math.max(0,pos))*100);
 const [direction,note]:[Direction,string]=price>high?['BULLISH','price is above the 24h high (breakout)']:price<low?['BEARISH','price is below the 24h low (breakdown)']:pos>=0.6?['BULLISH',`price is in the upper part of the 24h range (${pct}%)`]:pos<=0.4?['BEARISH',`price is in the lower part of the 24h range (${pct}%)`]:['NEUTRAL',`price is mid-range (${pct}%)`];
 return {asset,direction,price,high,low,pos,note};
}

const rowsFor=(s:RangeSignal):BriefRow[]=>[
 {label:`${NAME[s.asset]} signal`,text:`${s.direction} · ${num(s.price)} now, ${s.note}.`},
 {label:`${NAME[s.asset]} high / low`,text:`High ${num(s.high)} · Low ${num(s.low)} (24h).`},
 {label:'Flips if',text:s.direction==='BULLISH'?`price falls back below ${num(s.low+(s.high-s.low)*0.4)} (lower part of range) or under ${num(s.low)}.`:s.direction==='BEARISH'?`price climbs back above ${num(s.low+(s.high-s.low)*0.6)} (upper part of range) or over ${num(s.high)}.`:`price breaks above ${num(s.high)} (bullish) or below ${num(s.low)} (bearish).`},
];

function build(assets:Asset[],techs:TechSignal[],live:LiveMap,extra:BriefRow[]=[]):Brief{
 const sigs=assets.map(a=>rangeSignal(a,techs,live)).filter((x):x is RangeSignal=>!!x);
 if(!sigs.length)return {bias:'NEUTRAL',title:'Analysis · waiting for price data',rows:[{label:'Signal',text:'No recent price range available yet, so no bullish/bearish signal.'},...extra]};
 const lead=sigs[0];
 const rows:BriefRow[]=[];
 for(const s of sigs){const r=rowsFor(s);rows.push(r[0],r[1]);}
 rows.push(rowsFor(lead)[2],...extra);
 rows.push({label:'Read',text:sigs.map(s=>`${NAME[s.asset]} ${s.direction}`).join(' · ')+'. Based on price vs 24h high/low, not on the headline. Not advice.'});
 return {bias:lead.direction,title:`Analysis · ${sigs.map(s=>`${NAME[s.asset]} ${s.direction}`).join(' · ')}`,rows};
}

export function newsBrief(n:News,techs:TechSignal[],live:LiveMap={}):Brief{
 const focus:Asset[]=n.asset==='BOTH'?['GOLD','BTC']:[n.asset];
 return build(focus,techs,live,n.impact==='HIGH'?[{label:'Caution',text:'High-impact story: spreads can widen, keep size small.'}]:[]);
}

/** Upcoming release: same range signal for gold and Bitcoin, plus the forecast when the calendar has one. */
export function eventBrief(e:Event,techs:TechSignal[],live:LiveMap={},now=Date.now()):Brief{
 const mins=Math.round((Date.parse(e.time)-now)/60000);
 const when=mins<=0?'released':mins<60?`in ${mins} min`:mins<2880?`in ~${Math.round(mins/60)} h`:`in ~${Math.round(mins/1440)} days`;
 const extra:BriefRow[]=[{label:'Event',text:`${when}, ${e.impact} impact.${e.previous!=null&&e.forecast!=null?` Previous ${e.previous}, forecast ${e.forecast}.`:''}${e.impact==='HIGH'&&mins>0?' Keep scalpers off or small around the release.':''}`}];
 return build(['GOLD','BTC'],techs,live,extra);
}
