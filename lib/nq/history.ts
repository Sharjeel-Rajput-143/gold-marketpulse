import {capped,store as defaultStore,type Store} from '../storage';
import type {ConsensusSet} from './consensus';
import type {ProviderResult} from './providers/types';

/**
 * Signal history. Persisted through the storage abstraction (data/nq-signal-history.json when LOCAL_JSON_WRITE=true; in-memory on Vercel until
 * the store is swapped for a database). Every entry keeps the provider, instrument, timeframe, signal, normalised score, indicator values,
 * provider timestamp, fetch timestamp, freshness, the consensus at the time and the Exness EMA direction. Entries are de-duplicated by
 * provider + timeframe + provider timestamp, so polling the same candle again never creates a second record.
 */
export type HistoryEntry={
 kind:'reading'|'consensus';provider:string;instrument:string|null;timeframe:string;signal:string;score:number|null;
 indicators:Record<string,number|null>|null;providerTimestamp:number|null;fetchedAt:number;status:string;
 consensus:{label:string|null;score:number|null;agreementPct:number|null;published:boolean}|null;exnessEma:string|null;
};
const NAME='nq-signal-history',MAX=3000;
export const historyKey=(e:Pick<HistoryEntry,'kind'|'provider'|'timeframe'|'providerTimestamp'|'signal'>)=>`${e.kind}|${e.provider}|${e.timeframe}|${e.providerTimestamp}|${e.kind==='consensus'?e.signal:''}`;
export function entriesFrom(results:ProviderResult[],cons:ConsensusSet,exnessEma:string|null,fetchedAt=Date.now()):HistoryEntry[]{
 const out:HistoryEntry[]=[];
 for(const r of results)for(const x of Object.values(r.readings)){
  if(x.rating==='UNAVAILABLE'||x.providerTimestamp===null)continue; // never store invented or missing readings
  const c=cons.byTimeframe[x.timeframe];
  out.push({kind:'reading',provider:x.provider,instrument:x.instrument,timeframe:x.timeframe,signal:x.rating,score:x.score,indicators:x.indicators?{...x.indicators}:null,providerTimestamp:x.providerTimestamp,fetchedAt,status:x.status,consensus:{label:c.label,score:c.score,agreementPct:c.agreementPct,published:c.published},exnessEma});
 }
 for(const c of Object.values(cons.byTimeframe)){
  if(!c.published||c.lastProviderTimestamp===null||!c.label)continue;
  out.push({kind:'consensus',provider:'consensus',instrument:null,timeframe:c.timeframe,signal:c.label,score:c.score,indicators:null,providerTimestamp:c.lastProviderTimestamp,fetchedAt,status:c.status,consensus:{label:c.label,score:c.score,agreementPct:c.agreementPct,published:true},exnessEma});
 }
 return out;
}
/** Appends only entries not already stored. Returns how many were added. */
export async function recordHistory(entries:HistoryEntry[],st:Store=defaultStore()):Promise<number>{
 if(!entries.length)return 0;let added=0;
 await st.update<HistoryEntry[]>(NAME,[],cur=>{
  const seen=new Set(cur.map(historyKey)),fresh:HistoryEntry[]=[];
  for(const e of entries){const k=historyKey(e);if(!seen.has(k)){seen.add(k);fresh.push(e);}}
  added=fresh.length;return fresh.length?capped([...fresh,...cur],MAX):cur;
 });
 return added;
}
export const readHistory=async(limit=100,st:Store=defaultStore())=>(await st.read<HistoryEntry[]>(NAME,[])).slice(0,Math.min(Math.max(limit,1),500));
