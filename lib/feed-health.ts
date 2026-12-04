import type {SourceStatus} from './types';
/** Disabled and unconfigured optional providers do not reduce operational health. */
export function feedHealth(sources:SourceStatus[],available:boolean){
 const active=sources.filter(s=>s.status!=='disabled'&&s.status!=='needs-key');
 const healthy=active.filter(s=>s.ok&&!s.stale).length;
 const issues=active.filter(s=>!s.ok||s.stale);
 const percent=available&&active.length?Math.round(1000*healthy/active.length)/10:null;
 return {active,healthy,issues,percent};
}
