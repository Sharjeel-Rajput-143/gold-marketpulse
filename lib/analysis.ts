import type {Asset,Category,Direction,Impact,News,Sentiment,Signal} from './types';

export type RuleConfig={id:string;label:string;pattern:string;requires?:string;category:Category;effects:Record<Asset,number>;weight:number;note?:string};
export type Rule={id:string;label:string;re:RegExp;requires?:RegExp;category:Category;effects:Record<Asset,number>;weight:number};
export type Classification={asset:Asset|'BOTH';category:Category;impact:Impact;sentiment:Record<Asset,Sentiment>;matched:string[];explanation:string};
export type ClassifyInput={title:string;summary?:string;sourceAsset:Asset|'BOTH';official?:boolean;sourceCategory?:Category};

/** Admin-editable patterns are user input: cap length and reject the classic catastrophic-backtracking shapes. */
export function compileRules(configs:RuleConfig[]):Rule[]{
 const out:Rule[]=[];
 for(const c of configs){
  try{
   if(c.pattern.length>400||/\([^)]*[+*][^)]*\)[+*{]/.test(c.pattern))throw Error('unsafe pattern');
   if(!Number.isFinite(c.weight)||c.weight<0||c.weight>5)throw Error('weight out of range');
   const eff={BTC:Number(c.effects?.BTC)||0,GOLD:Number(c.effects?.GOLD)||0};
   if(Math.abs(eff.BTC)>3||Math.abs(eff.GOLD)>3)throw Error('effect out of range');
   out.push({id:c.id,label:c.label,re:new RegExp(c.pattern,'i'),requires:c.requires?new RegExp(c.requires,'i'):undefined,category:c.category,effects:eff,weight:c.weight});
  }catch{/* invalid rules are skipped, never thrown into the pipeline */}
 }
 return out;
}

const ASSET_TERMS:Record<Asset,RegExp>={
 BTC:/\b(bitcoin|btc|crypto(currency|currencies)?|ethereum|stablecoins?|digital assets?|spot etfs?)\b/i,
 GOLD:/\b(gold|bullion|xau(usd)?|precious metals?|safe.haven)\b/i,
};
const NEGATION=/\b(no|not|never|denies|denied|rules? out|ruled out|without|fails? to|unlikely)\b/i;
const HEDGE=/\b(could|may|might|expected to|plans? to|considers?|weighs?|eyes?|poised|set to)\b|\?\s*$/i;
const clamp=(n:number)=>Math.max(-3,Math.min(3,n));
const direction=(s:number):Direction=>s>=1?'BULLISH':s<=-1?'BEARISH':'NEUTRAL';

/**
 * Scores one headline separately for BTC and GOLD. The same phrase can push the assets in different directions
 * (for example "war" supports gold but is left neutral for BTC). Negated headlines are ignored; hedged
 * headlines (could / may / ?) count at half weight.
 */
export function classify(input:ClassifyInput,rules:Rule[]):Classification{
 const title=input.title,context=`${title} ${input.summary??''}`.slice(0,600);
 const raw:Record<Asset,number>={BTC:0,GOLD:0};
 const matched:string[]=[],parts:string[]=[];
 let cat:Category|undefined,best=0;
 for(const r of rules){
  const m=title.match(r.re);
  if(!m||(r.requires&&!r.requires.test(context)))continue;
  const before=title.slice(Math.max(0,(m.index??0)-28),m.index??0);
  if(NEGATION.test(before)||NEGATION.test(m[0]))continue;
  const factor=HEDGE.test(title)?0.5:1;
  matched.push(r.label);
  for(const a of ['BTC','GOLD'] as const)raw[a]+=r.effects[a]*r.weight*factor;
  const mag=Math.max(Math.abs(r.effects.BTC),Math.abs(r.effects.GOLD))*r.weight;
  if(mag>=best){best=mag;cat=r.category;}
  const fx=(['BTC','GOLD'] as const).filter(a=>r.effects[a]!==0).map(a=>`${a} ${r.effects[a]>0?'+':''}${+(r.effects[a]*r.weight*factor).toFixed(2)}`).join(', ');
  parts.push(`“${m[0]}” → ${r.label}${fx?` (${fx})`:' (no directional effect)'}${factor<1?' [hedged, half weight]':''}`);
 }
 const sentiment={BTC:{score:+clamp(raw.BTC).toFixed(2),direction:direction(raw.BTC)},GOLD:{score:+clamp(raw.GOLD).toFixed(2),direction:direction(raw.GOLD)}};
 const btc=ASSET_TERMS.BTC.test(context)||raw.BTC!==0,gold=ASSET_TERMS.GOLD.test(context)||raw.GOLD!==0;
 const asset:Asset|'BOTH'=btc&&gold?'BOTH':btc?'BTC':gold?'GOLD':input.sourceAsset;
 const mag=Math.max(Math.abs(sentiment.BTC.score),Math.abs(sentiment.GOLD.score));
 const category=cat??input.sourceCategory??'Other';
 const macro=category==='Monetary policy'||category==='Inflation'||category==='Jobs';
 const impact:Impact=mag>=3||(macro&&mag>=2&&!!input.official)?'HIGH':mag>=1||(matched.length>0&&!!input.official)?'MEDIUM':'LOW';
 const explanation=parts.length?`${parts.join('; ')}. Result: BTC ${sentiment.BTC.direction.toLowerCase()}, Gold ${sentiment.GOLD.direction.toLowerCase()}.`:'No market-moving phrase matched; treated as background news.';
 return {asset,category,impact,sentiment,matched,explanation};
}

const IMPACT_WEIGHT:Record<Impact,number>={HIGH:1.5,MEDIUM:1,LOW:0.5};
/**
 * Aggregates headline sentiment over the last 24h. Only the primary item of each duplicate cluster counts, so ten
 * outlets repeating one story do not look like ten confirmations. Recent, high-impact items weigh more.
 * Returns NEUTRAL (itemsUsed < 2) when there is too little evidence. Strength is a smooth 0–100 evidence score, not a probability.
 */
export function analyze(asset:Asset,news:News[],now=Date.now()):Signal{
 const seen=new Set<string>();let score=0,used=0;const contrib:{c:number;text:string}[]=[];
 for(const n of news){
  const age=now-Date.parse(n.publishedAt);
  if(!(age>=0&&age<86400000)||seen.has(n.clusterId))continue;
  const s=n.sentiment?.[asset]?.score??0;
  if(!s)continue;
  seen.add(n.clusterId);
  const c=s*(1-0.5*age/86400000)*IMPACT_WEIGHT[n.impact];
  score+=c;used++;contrib.push({c,text:`${c>0?'+':'−'} ${n.title}${n.alsoReportedBy.length?` (+${n.alsoReportedBy.length} other source${n.alsoReportedBy.length>1?'s':''})`:''}`});
 }
 contrib.sort((a,b)=>Math.abs(b.c)-Math.abs(a.c));
 const enough=used>=2;
 return {asset,direction:enough?(score>=2?'BULLISH':score<=-2?'BEARISH':'NEUTRAL'):'NEUTRAL',strength:enough?Math.round(100*(1-Math.exp(-Math.abs(score)/8))):0,reasons:contrib.slice(0,8).map(x=>x.text),at:new Date(now).toISOString(),itemsUsed:used};
}

// --- "Top news" ranking -----------------------------------------------------------------------------------------
const IMPACT_POINTS:Record<Impact,number>={HIGH:3,MEDIUM:1.5,LOW:0};
/** Recency (24h linear decay) + classified impact + official-source bonus + number of independent outlets covering it. */
export function topScore(n:News,now=Date.now()):number{
 const hours=(now-Date.parse(n.publishedAt))/3600000;
 if(!Number.isFinite(hours)||hours<0||hours>=24)return 0;
 return (1-hours/24)*3+IMPACT_POINTS[n.impact]+Math.min(2,n.alsoReportedBy.length*0.5)+(n.sourceId.startsWith('fed')||n.sourceId.startsWith('sec')?0.5:0);
}
export function topNews(news:News[],count=5,now=Date.now()):News[]{
 return news.map(n=>({n,s:topScore(n,now)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s||b.n.publishedAt.localeCompare(a.n.publishedAt)).slice(0,count).map(x=>x.n);
}
