import type {SourceStatus} from '../lib/types';
import {feedHealth} from '../lib/feed-health';
import {HealthRing} from './terminal-charts';
export default function FeedHealth({sources,available}:{sources:SourceStatus[];available:boolean}){
 const {percent,healthy,active}=feedHealth(sources,available);
 const state=percent===null?'wait':percent===100?'good':percent>=80?'warn':'bad';
 const label=percent===null?'Current source health unavailable':`Feed health: ${percent}% (${healthy} of ${active.length} active sources healthy)`;
 return <span className={'feed-state '+state} title={label}><span className="feed-ring-decoration" aria-hidden="true"><HealthRing value={percent} label=""/></span><span className="feed-health-copy"><span className="feed-label">Feed health</span><span className="feed-percent">{percent===null?'—':percent+'%'}</span></span></span>;
}
