import type {SourceStatus} from '../lib/types';
import {feedHealth} from '../lib/feed-health';
export default function FeedHealth({sources,available}:{sources:SourceStatus[];available:boolean}){
 const {percent,healthy,active}=feedHealth(sources,available);
 const state=percent===null?'wait':percent===100?'good':percent>=80?'warn':'bad';
 const label=percent===null?'Current source health unavailable':`Feed health: ${percent}% (${healthy} of ${active.length} active sources healthy)`;
 return <span className={'feed-state '+state} aria-label={label} title={label}><span className="feed-dot" aria-hidden="true"/><span className="feed-percent">{percent===null?'—':percent+'%'}</span><span className="feed-label">Feed health</span></span>;
}
