// Read-only: samples what the running paper engine sees (it makes no market requests of its own). Usage: node scripts/gold-monitor.mjs [port]
import {appendFileSync,readFileSync} from 'node:fs';
const token=readFileSync('.env.local','utf8').match(/^ADMIN_TOKEN=(.*)$/m)[1].trim().replace(/^["']|["']$/g,'');
const url=`http://127.0.0.1:${process.argv[2]??3000}/api/gold/scalper/session`,out='data/gold-scalper.json.monitor.jsonl';
let lastRun=null,down=false;
setInterval(async()=>{
 try{
  const d=await (await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)})).json();
  down=false;
  const run=d.worker?.lastRunAt;if(!run||run===lastRun)return;lastRun=run;
  const q=d.feed?.quote,s=d.feed?.signal;
  appendFileSync(out,JSON.stringify({run,quote:q?[q.bid,q.ask,q.at]:null,candle:s?.closedAt??null,side:d.session.state.side,
   stale:(s?.frames??[]).filter(f=>/Stale|Missing|Insufficient closed|Invalid/.test(f.reason)).map(f=>f.tf+':'+f.reason),hasSignal:!!s,error:d.worker.error??undefined})+'\n');
 }catch{if(!down){down=true;appendFileSync(out,JSON.stringify({run:Date.now(),serverUnreachable:true})+'\n');}}
},2000);
