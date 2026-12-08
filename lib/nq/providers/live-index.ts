import {unavailableResult,type Provider,type ProviderAccess} from './types';

/**
 * Live Index (https://liveindex.org/nasdaq-futures/) - NOT INTEGRATED, deliberately.
 * Verified 2026-12-08: robots.txt allows normal crawling (Crawl-delay 10), but the Terms of Service (https://liveindex.org/terms-of-service/)
 * say users must not "copy, scrape, harvest or systematically download content or market data ... without our written permission" and offer
 * only a personal, non-commercial licence to view the site. There is no public API. Collecting its technical signals automatically would break
 * those terms, so this provider reports UNAVAILABLE and never contacts the site. If Live Index grants written permission or a feed, implement
 * fetch() here against that authorised source; the rest of the system (consensus, matrix, history) already handles it.
 */
export const LIVE_INDEX_REASON='Not authorised: Live Index terms forbid automated collection of its data without written permission; no API offered';
export const liveIndexAccess:ProviderAccess={provider:'live-index',url:'https://liveindex.org/nasdaq-futures/',status:'not-authorized',summary:LIVE_INDEX_REASON};
const META={id:'live-index' as const,label:'Live Index (NQ futures)',external:true,market:'NQ futures / Nasdaq-100 (external)' as const};
export const liveIndexProvider:Provider={...META,async fetch(now=Date.now()){return unavailableResult(META,LIVE_INDEX_REASON,'NQ futures',now);}};
