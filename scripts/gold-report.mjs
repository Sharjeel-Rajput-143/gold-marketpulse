// Read-only performance report for the Gold PAPER scalper, built from the saved records and logs. Usage: node scripts/gold-report.mjs [recordsFile]
import {existsSync,readFileSync} from 'node:fs';
const file=process.argv[2]??'data/gold-scalper.json';
const lines=f=>existsSync(f)?readFileSync(f,'utf8').split('\n').flatMap(l=>{try{return l?[JSON.parse(l)]:[];}catch{return [];}}):[];
const data=JSON.parse(readFileSync(file,'utf8'));
const D=lines(file+'.decisions.jsonl'),M=lines(file+'.monitor.jsonl'),P=lines(file+'.probe.jsonl');
const pct=(a,b)=>b?(a/b*100).toFixed(1)+'%':'—';
const q=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(p*a.length))]:null;
const s=v=>v===null?'—':(v/1000).toFixed(1)+' s';
const dist=a=>a.length?`median ${s(q(a,0.5))}, 95th ${s(q(a,0.95))}, max ${s(Math.max(...a))} (n=${a.length})`:'no samples';
const when=t=>new Date(t).toLocaleString('en-PK',{timeZone:'Asia/Karachi',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const mins=ms=>ms<90000?Math.round(ms/1000)+' s':(ms/60000).toFixed(1)+' min';

const rejected=D.filter(d=>d.kind==='rejected'),entries=D.filter(d=>d.kind==='entry');
const flat=new Set([...rejected,...entries].map(d=>d.sessionId+':'+d.candle));
const closed=data.baskets.filter(b=>b.status==='closed'),open=data.baskets.filter(b=>b.status==='open'),discarded=data.baskets.filter(b=>b.status==='discarded');
const start=D.length?D[0].at:null,now=Date.now();
const heldMs=data.baskets.reduce((a,b)=>a+((b.exitAt??now)-b.entryAt),0);
const out=[];const h=t=>out.push('\n## '+t),p=t=>out.push(t);

p(`# Gold Adaptive Scalper — paper report, ${when(now)} PKT`);
p(`Records from ${start?when(start):'—'} (${start?mins(now-start):'—'}). Paper only; no real orders.`);

h('Candles and signals');
const possible=start?Math.floor(now/60000)-Math.floor(start/60000)+1:0;
p(`- Candles evaluated while flat: ${flat.size}`);
p(`- Minutes spent holding a basket (not looking for entries): ${Math.round(heldMs/60000)}`);
p(`- Coverage: ${pct(flat.size+Math.round(heldMs/60000),possible)} of ${possible} one-minute candles in the window (the rest: gold market closed, server or computer off, or no data)`);
p(`- Accepted (entries): ${entries.length} · Rejected: ${rejected.length} · Acceptance rate: ${pct(entries.length,entries.length+rejected.length)}`);
p(`- Opposite signals while holding that were too weak to flip: ${D.filter(d=>d.kind==='flip-rejected').length}`);
// Candle availability, kept apart from strategy rejections.
const waited=D.map(d=>d.waitedMs).filter(x=>x!==undefined);
p(`- DATA_PENDING (candle still missing 10 s after its close): ${D.filter(d=>d.kind==='data-pending').length} · never judged (data missed): ${D.filter(d=>d.kind==='data-missed').length}`);
p(`- Judged after waiting for data: ${dist(waited)}`);

h('Rejection reasons (share of rejected candles; one candle can have several)');
const name={'not-aligned':'M1/M5/M15 not aligned',pressure:'Candle pressure too weak',news:'News protection',paused:'Paused',cooldown:'Cooldown after an exit',spread:'Spread above cap'};
const keys={};for(const r of rejected)for(const k of r.keys)keys[k]=(keys[k]??0)+1;
for(const [k,n] of Object.entries(keys).sort((a,b)=>b[1]-a[1]))p(`- ${name[k]??k}: ${n} (${pct(n,rejected.length)})`);
const blockers={};
for(const r of rejected)for(const f of r.frames)if(f.bias==='WAIT')for(const why of f.reason.split('; ')){const k=f.tf+' · '+why;blockers[k]=(blockers[k]??0)+1;}
p('\nFilters behind the non-alignment:');
for(const [k,n] of Object.entries(blockers).sort((a,b)=>b[1]-a[1]).slice(0,12))p(`- ${k}: ${n} (${pct(n,rejected.length)})`);
const isStale=f=>/Stale candles/.test(f.reason);
const withStale=rejected.filter(r=>r.frames.some(isStale));
const onlyStale=withStale.filter(r=>{const rest=r.frames.filter(f=>!isStale(f));return rest.length>0&&rest.every(f=>f.bias!=='WAIT'&&f.bias===rest[0].bias);});
p(`\nStale-candle rejections: ${withStale.length} (${pct(withStale.length,rejected.length)}), by timeframe ${['M1','M5','M15'].map(tf=>tf+' '+withStale.filter(r=>r.frames.some(f=>f.tf===tf&&isStale(f))).length).join(', ')}. Where stale data was the ONLY obstacle to alignment: ${onlyStale.length}.`);

h('Completed baskets');
const net=closed.reduce((a,b)=>a+b.pnl,0);
p(`- Completed: ${closed.length} · won ${closed.filter(b=>b.pnl>0).length} · lost ${closed.filter(b=>b.pnl<0).length} · open ${open.length} · discarded ${discarded.length}`);
p(`- Net P/L: ${net.toFixed(2)} USC (gross: no commission or slippage) · max drawdown ${data.performance.maxDrawdown} USC`);
p(`- Average holding duration: ${closed.length?mins(closed.reduce((a,b)=>a+b.exitAt-b.entryAt,0)/closed.length):'no completed baskets'}`);

h('Maximum favourable / adverse price movement (USD per ounce, from sampled live quotes)');
const moves=[];
for(const b of [...closed,...open]){
 const px=M.filter(m=>m.quote&&m.run>=b.entryAt&&m.run<=(b.exitAt??now)).map(m=>b.direction==='BUY'?m.quote[0]:m.quote[1]);
 if(b.exitPrice!==null)px.push(b.exitPrice);
 if(!px.length){p(`- #${b.id} ${b.direction}: no samples`);continue;}
 const up=Math.max(0,Math.max(...px)-b.entryPrice),down=Math.max(0,b.entryPrice-Math.min(...px));
 const mfe=b.direction==='BUY'?up:down,mae=b.direction==='BUY'?down:up;moves.push({mfe,mae});
 p(`- #${b.id} ${b.direction} ${when(b.entryAt)}: favourable ${mfe.toFixed(2)}, adverse ${mae.toFixed(2)}, held ${mins((b.exitAt??now)-b.entryAt)}, ${b.status==='open'?'still open':b.pnl+' USC ('+b.exitReason+')'} · ${px.length} samples`);
}
p(moves.length?`- Largest favourable ${Math.max(...moves.map(m=>m.mfe)).toFixed(2)} · largest adverse ${Math.max(...moves.map(m=>m.mae)).toFixed(2)}`:'- No baskets yet.');

h('Confirmed reversals');
const flips=D.filter(d=>d.kind==='exit-flip');
p(`- Reversal exits: ${flips.length} · opposite entries taken afterwards: ${entries.filter(d=>d.afterFlip).length}`);
for(const f of flips)p(`  - ${when(f.at)}: closed ${f.holding} on confirmed ${f.signal} (buyers ${f.buyer?.toFixed(0)}%), ${f.pnl} USC`);

h('Market data latency and interruptions');
p(`- Candle close → engine evaluation: ${dist(D.filter(d=>d.candle&&d.kind!=='no-data').map(d=>d.at-d.candle).filter(x=>x>=0&&x<120000))}`);
const samples=M.filter(m=>!m.serverUnreachable);
p(`- Monitor window: ${samples.length?when(samples[0].run)+' → '+when(samples.at(-1).run):'not running'}`);
p(`- Quote age when evaluated (includes any clock difference with Exness): ${dist(samples.filter(m=>m.quote).map(m=>Math.max(0,m.run-m.quote[2])))}`);
const spans=bad=>{const r=[];let from=null,last=null;for(const m of samples){if(bad(m)){from??=m.run;last=m.run;}else if(from!==null){r.push(m.run-from);from=null;}}if(from!==null)r.push(last-from);return r;};
const noQuote=spans(m=>!m.quote),noSignal=spans(m=>!m.hasSignal);
p(`- Periods without a usable live quote: ${noQuote.length}${noQuote.length?`, longest ${mins(Math.max(...noQuote))}, total ${mins(noQuote.reduce((a,b)=>a+b,0))}`:''}`);
p(`- Periods without candle data: ${noSignal.length}${noSignal.length?`, longest ${mins(Math.max(...noSignal))}`:''}`);
const gaps=samples.slice(1).map((m,i)=>m.run-samples[i].run).filter(g=>g>15000);
p(`- Engine cycles more than 15 s apart: ${gaps.length}${gaps.length?`, longest ${mins(Math.max(...gaps))}`:''} · server unreachable: ${M.filter(m=>m.serverUnreachable).length} · outages logged by the engine: ${D.filter(d=>d.kind==='no-data').length}`);
const staleSeen={};for(const m of samples)for(const x of m.stale){const tf=x.split(':')[0];(staleSeen[tf]??=new Map()).set(Math.floor(m.run/60000),Math.max(staleSeen[tf]?.get(Math.floor(m.run/60000))??0,m.run%60000));}
p(`- Stale candles seen by the engine, latest point in the minute: ${Object.entries(staleSeen).map(([tf,v])=>`${tf} in ${v.size} minute(s), up to ${s(Math.max(...v.values()))} after the boundary`).join(' · ')||'none'}`);

h('Provider candle availability (direct measurement)');
for(const tf of ['M1','M5','M15']){
 const b=P.filter(x=>x.kind==='boundary'&&x.tf===tf),ok=b.filter(x=>x.availableAfterMs!==null);
 p(`- ${tf}: ${b.length} boundaries; closed candle served after ${dist(ok.map(x=>x.availableAfterMs))}; never within 45 s: ${b.length-ok.length}; revised after first seen: ${b.filter(x=>x.revisedLater).length}`);
}
p(`- Request latency: ${dist(P.filter(x=>x.kind==='request').map(x=>x.latencyMs))} · request errors: ${P.filter(x=>x.kind==='error').length}`);
console.log(out.join('\n'));
