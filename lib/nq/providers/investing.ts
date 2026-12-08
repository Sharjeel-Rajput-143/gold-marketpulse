import {unavailableResult,type Provider,type ProviderAccess} from './types';

/**
 * Investing.com (https://www.investing.com/indices/nq-100-futures-technical) - NOT INTEGRATED, deliberately.
 * Verified 2026-12-08: the site answers every automated request, including /robots.txt, with HTTP 403, and its terms restrict automated
 * collection. No authorised public API exists for these technical summaries, and the spec forbids bypassing access restrictions. This provider
 * therefore reports UNAVAILABLE and never contacts the site. If a licensed Investing.com data feed is obtained, implement fetch() against it.
 */
export const INVESTING_REASON='Not authorised: investing.com blocks automated access (HTTP 403) and offers no public API for technical summaries';
export const investingAccess:ProviderAccess={provider:'investing',url:'https://www.investing.com/indices/nq-100-futures-technical',status:'not-authorized',summary:INVESTING_REASON};
const META={id:'investing' as const,label:'Investing.com (NQ 100 futures)',external:true,market:'NQ futures / Nasdaq-100 (external)' as const};
export const investingProvider:Provider={...META,async fetch(now=Date.now()){return unavailableResult(META,INVESTING_REASON,'NQ 100 futures',now);}};
