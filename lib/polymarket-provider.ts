/** Public, read-only Polymarket Gamma API adapter. No API key or wallet required. */
const BASE = 'https://gamma-api.polymarket.com';
export type PredictionMarket = {
  id: string; question: string; slug: string;
  outcomes: Array<{name:string; probability:number|null}>;
  volume: number|null; liquidity: number|null; endDate: string|null;
  url: string;
};
function numberOrNull(value: unknown): number|null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function array(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const parsed: unknown = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
}
function record(value:unknown):Record<string,unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
export function normalizeMarket(value:unknown):PredictionMarket|null {
  const m=record(value),id=String(m.id??''),question=String(m.question??''),slug=String(m.slug??'');
  if(!id||!question||!slug) return null;
  const names=array(m.outcomes),prices=array(m.outcomePrices);
  const outcomes=names.map((name,i)=>({name:String(name),probability:(()=>{
    const p=numberOrNull(prices[i]);return p!==null&&p<=1?p:null;
  })()}));
  return {id,question,slug,outcomes,volume:numberOrNull(m.volumeNum??m.volume),
    liquidity:numberOrNull(m.liquidityNum??m.liquidity),
    endDate:typeof m.endDate==='string'?m.endDate:null,
    url:'https://polymarket.com/event/'+encodeURIComponent(slug)};
}
/** Returns public market expectations, NOT a gold buy/sell recommendation. */
export async function fetchPredictionMarkets(limit=50):Promise<PredictionMarket[]> {
  const safeLimit=Math.max(1,Math.min(100,Math.trunc(limit)||50));
  const url=new URL('/markets',BASE);
  url.searchParams.set('active','true');
  url.searchParams.set('closed','false');
  url.searchParams.set('limit',String(safeLimit));
  const response=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(8000),cache:'no-store'});
  if(!response.ok) throw new Error('Polymarket public API unavailable ('+response.status+')');
  const raw:unknown=await response.json();
  if(!Array.isArray(raw))throw new Error('Unexpected Polymarket response');
  return raw.map(normalizeMarket).filter((m):m is PredictionMarket=>m!==null);
}
