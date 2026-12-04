export type Asset='BTC'|'GOLD';
export type Impact='HIGH'|'MEDIUM'|'LOW';
export type Category='Monetary policy'|'Inflation'|'Jobs'|'Growth'|'Regulation'|'ETF flows'|'Security'|'Geopolitics'|'Dollar & yields'|'Adoption'|'Market'|'Other';
export type Direction='BULLISH'|'BEARISH'|'NEUTRAL';
export type Sentiment={score:number;direction:Direction};
export type News={
 id:string;title:string;summary:string;url:string;publishedAt:string;collectedAt:string;
 source:string;sourceId:string;asset:Asset|'BOTH';category:Category;impact:Impact;
 sentiment:Record<Asset,Sentiment>;matched:string[];explanation:string;
 /** Items describing the same story share a clusterId; the earliest report is the primary item. */
 clusterId:string;alsoReportedBy:string[];
};
export type EventStatus='upcoming'|'released'|'postponed'|'cancelled';
export type Verification='official-api'|'official-page'|'manual-verified'|'unverified';
export type Event={
 id:string;type:string;title:string;country:string;currency:string;
 /** UTC ISO timestamp. For timePrecision 'date' the clock time is NOT known and `time` is only the date at 00:00 UTC. */
 time:string;timezone:string;timePrecision:'datetime'|'date';impact:Impact;
 previous:string|number|null;forecast:string|number|null;actual:string|number|null;
 affects:Asset[];url:string;updatedAt:string;verification:Verification;status:EventStatus;
 sourceIds:string[];stale?:boolean;
};
export type Quote={asset:Asset;price:number|null;at:string;source:string;error?:string;changePct24h?:number|null};
export type Signal={asset:Asset;direction:Direction;strength:number;reasons:string[];at:string;itemsUsed:number};
export type SourceStatus={id:string;name:string;ok:boolean;status:ProviderStatus;count:number;ms:number;error?:string;stale?:boolean};
export type Snapshot={at:string;news:News[];events:Event[];quotes:Quote[];signals:Signal[];sources:SourceStatus[];storage:{mode:'local-json'|'memory'}};

export type SourceType='news-rss'|'news-gdelt'|'price'|'calendar';
export type SourceConfig={
 id:string;name:string;type:SourceType;url:string;asset:Asset|'BOTH';enabled:boolean;
 /** Minimum seconds between successful syncs. */
 intervalSec:number;
 /** 1 = highest. Used to pick the primary report in a duplicate cluster and to resolve calendar conflicts. */
 priority:number;official?:boolean;builtin?:boolean;requiresKey?:string;note?:string;docs?:string;
};
export type ProviderStatus='healthy'|'degraded'|'offline'|'blocked'|'disabled'|'needs-key'|'pending';
export type ProviderHealth={
 id:string;status:ProviderStatus;okCount:number;failCount:number;consecutiveFails:number;
 lastAttempt:string|null;lastSuccess:string|null;lastError:string|null;lastHttp:number|null;lastMs:number;lastCount:number;
 nextSync:string|null;rateLimit?:string|null;
};

export type Timeframe='1m'|'2m'|'5m'|'15m'|'30m'|'1h'|'4h'|'1d';
export type Candle={t:number;o:number;h:number;l:number;c:number};
export type TechSignal={asset:Asset;tf:Timeframe;direction:Direction;score:number;strength:number;price:number;rsi:number|null;emaFast:number;emaSlow:number;macdHist:number;closes:number[];candles?:Candle[];provider:string;at:string;notes:string[]};
export type TechError={asset:Asset;tf:Timeframe;error:string};
export type TechSnapshot={at:string;items:(TechSignal|TechError)[]};
