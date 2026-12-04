import {TF_MS,type Bar,type TF} from './types';

/**
 * Builds completed higher-timeframe candles from lower-timeframe ones. Buckets are aligned to the epoch (or to `anchor` for weeks),
 * never rolling, and a bucket is emitted ONLY when every component candle exists and is closed, so a gap makes the candle
 * incomplete (and therefore absent) rather than silently shortened.
 * open = first open, high = max high, low = min low, close = last close, volume = sum (null if any component has none).
 */
export function aggregate(src:Bar[],from:TF,to:TF,anchorMs=0):Bar[]{
 const step=TF_MS[to],unit=TF_MS[from],need=step/unit;
 if(!Number.isInteger(need)||need<1)throw Error(`Cannot aggregate ${from} into ${to}`);
 const groups=new Map<number,Bar[]>();
 for(const b of src){
  const k=Math.floor((b.timestamp-anchorMs)/step)*step+anchorMs;
  const g=groups.get(k);g?g.push(b):groups.set(k,[b]);
 }
 const out:Bar[]=[];
 for(const [k,g] of [...groups].sort((a,b)=>a[0]-b[0])){
  g.sort((a,b)=>a.timestamp-b.timestamp);
  const complete=g.length===need&&g.every((b,j)=>b.closed&&b.timestamp===k+j*unit);
  if(!complete)continue;
  const vol=g.every(b=>b.volume!==null)?g.reduce((a,b)=>a+b.volume!,0):null;
  out.push({timestamp:k,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g[g.length-1].close,volume:vol,closed:true});
 }
 return out;
}
/** Binance/ISO weeks start Monday 00:00 UTC. 1970-01-05 was a Monday, so it anchors Monday-start weeks. */
export const MONDAY_ANCHOR=Date.UTC(1970,0,5);
