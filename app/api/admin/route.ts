import {readHealth,readLogs,loadSources,readManualEvents,syncDue,getSnapshot,statusOf} from '../../../lib/sync';
import {isStale} from '../../../lib/health';
import {requireAdmin,noStore} from '../../../lib/security/guard';
import {store} from '../../../lib/storage';
import type {News} from '../../../lib/types';
export const runtime='nodejs';
export async function GET(req:Request){
 const denied=requireAdmin(req);if(denied)return denied;
 await syncDue();
 const [sources,health,logs,manual,snap,news]=await Promise.all([loadSources(),readHealth(),readLogs(),readManualEvents(),getSnapshot(),store().read<News[]>('news',[])]);
 const now=Date.now();
 const providers=sources.map(s=>{const h=health[s.id];return {...s,status:statusOf(s,h,now),stale:s.enabled?isStale(h,s.intervalSec,now):false,health:h??null};});
 return Response.json({
  at:new Date(now).toISOString(),
  storage:{mode:store().mode,note:store().mode==='local-json'?'Local JSON files in /data (single process, persistent).':'In-memory only (e.g. Vercel). Admin edits are lost on cold start and are not shared between instances.'},
  totals:{news:news.length,upcomingEvents:snap.events.filter(e=>e.status==='upcoming').length,manualEvents:manual.length,activeSources:providers.filter(p=>p.status==='healthy').length,failedSources:providers.filter(p=>['offline','blocked','degraded'].includes(p.status)).length,disabledSources:providers.filter(p=>!p.enabled).length,
   predictions:null,notifications:null,note:'Predictions and notifications are not implemented yet; they are shown as null rather than 0.'},
  providers,logs:logs.slice(0,100),
 },{headers:noStore});
}
