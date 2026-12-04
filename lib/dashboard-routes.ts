export type Tab='overview'|'markets'|'news'|'calendar'|'alerts';

const PATHS:Record<Tab,string>={overview:'/',markets:'/markets',news:'/news',calendar:'/calendar',alerts:'/alerts'};
export function dashboardPath(tab:Tab):string{return PATHS[tab];}
export function dashboardTab(pathname:string|null):Tab{
 const normalized=(pathname??'/').replace(/\/$/,'')||'/';
 return (Object.keys(PATHS) as Tab[]).find(tab=>PATHS[tab]===normalized)??'overview';
}
/** Only migrate legacy root hash tabs, not section anchors or external input. */
export function legacyDashboardPath(pathname:string,hash:string):string|null{
 if(pathname!=='/')return null;
 const tab=(Object.keys(PATHS) as Tab[]).find(t=>hash==='#'+t);
 return tab?PATHS[tab]:null;
}
