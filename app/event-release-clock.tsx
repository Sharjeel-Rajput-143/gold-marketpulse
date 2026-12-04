import {releaseClock,releaseValue,type ClockEvent} from '../lib/event-clock';
export default function EventReleaseClock({event,now,stale=false}:{event:ClockEvent;now:number;stale?:boolean}){
 const c=releaseClock(event,now,stale);
 return <div className="event-clock"><span className={'event-clock-status '+c.tone}>{c.status}</span>{c.countdown&&<strong className="event-clock-digits" aria-label={c.label+': '+c.countdown}>{c.countdown}</strong>}<small>{c.label}</small></div>;
}
export function ReleaseValues({event,now,stale=false}:{event:ClockEvent&{previous?:string|number|null;forecast?:string|number|null};now:number;stale?:boolean}){
 return <div className="event-release-values">{([['Previous',event.previous],['Forecast',event.forecast],['Actual',event.actual]] as const).map(([name,value])=><div key={name}><small>{name}</small><strong className={value===null||value===undefined?'event-value-pending':''}>{releaseValue(name,value,event,now,stale)}</strong></div>)}</div>;
}
