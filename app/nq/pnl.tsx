import {fmtPnl,pnlTone} from '../../lib/nq-pnl';
export const toneColor=(v:number|null)=>{const t=pnlTone(v);return t==='profit'?'var(--green)':t==='loss'?'var(--red)':'var(--muted)';};
/** Row background tint: green for profit, red for loss. The sign and arrow also carry the meaning, so colour is never the only cue. */
export const rowTint=(v:number|null):React.CSSProperties=>{const t=pnlTone(v);return t==='profit'?{background:'color-mix(in srgb, var(--green) 12%, transparent)'}:t==='loss'?{background:'color-mix(in srgb, var(--red) 12%, transparent)'}:{};};
export function PnlCell({v}:{v:number|null}){return <td style={{color:toneColor(v),fontWeight:700,fontVariantNumeric:'tabular-nums',whiteSpace:'nowrap'}}>{fmtPnl(v)}</td>;}
export function PnlTotal({total,unit,live}:{total:{value:number;basis:'account'|'estimate'}|null;unit?:string;live:boolean}){
 if(!total)return <p style={{margin:'8px 0'}}><strong>Total open P/L:</strong> <span style={{color:'var(--muted)'}}>{live?'—':'waiting for a live quote'}</span></p>;
 const t=pnlTone(total.value);
 return <p style={{margin:'8px 0',fontSize:18}}><strong>Total open P/L:</strong> <strong style={{color:toneColor(total.value),fontVariantNumeric:'tabular-nums'}}>{fmtPnl(total.value)} {unit??''}</strong> <small style={{color:'var(--muted)'}}>{t==='profit'?'in profit':t==='loss'?'in loss':'break-even'} · {total.basis==='account'?'equity − balance':'estimated from live quote'}</small></p>;
}
