import type {Asset} from '../types';

export type TF='M1'|'M2'|'M3'|'M5'|'M15'|'M30'|'H1'|'H4'|'D1'|'W1';
export const ALL_TF:TF[]=['M1','M2','M3','M5','M15','M30','H1','H4','D1','W1'];
export const TF_MS:Record<TF,number>={M1:60_000,M2:120_000,M3:180_000,M5:300_000,M15:900_000,M30:1_800_000,H1:3_600_000,H4:14_400_000,D1:86_400_000,W1:604_800_000};

/** OHLCV candle. timestamp = candle OPEN time (UTC ms). `closed` is false for the still-forming candle, which strategies never use. */
export type Bar={timestamp:number;open:number;high:number;low:number;close:number;volume:number|null;closed:boolean};
export type VolumeKind='actual'|'none';
export type Direction='BULLISH'|'BEARISH'|'NEUTRAL';
export type Verification='proposed'|'verified-port'|'needs-source'|'archived'|'not-implemented';
export type Family='trend'|'momentum'|'breakout'|'mean-reversion'|'liquidity'|'session'|'news'|'experimental'|'utility';
export type Platform='Exness Indie'|'TradingView'|'Research'|'MarketPulse';
export type Params=Record<string,number|boolean|string>;

export type Lifecycle='disabled'|'warming-up'|'monitoring'|'potential-setup'|'awaiting-confirmation'|'confirmed'|'active-paper-signal'|'tp-reached'|'sl-reached'|'invalidated'|'expired'|'market-closed'|'insufficient-data'|'data-stale'|'blocked-by-risk-filter';

export type Check={label:string;ok:boolean;/** 'confirm' = the final completed-candle trigger, 'context' = the conditions leading to it */kind:'context'|'confirm'};
export type Overlay=
 |{kind:'line';label:string;points:{time:number;value:number}[];color:string}
 |{kind:'level';label:string;price:number;color:string}
 |{kind:'zone';label:string;fromTime:number;top:number;bottom:number;tone:'tp'|'sl'|'range'}
 |{kind:'marker';time:number;position:'above'|'below';text:string;tone:'up'|'down'|'info'};

/** Hypothetical analytical levels only. They are never sent to a broker. */
export type Levels={entry:number;stopLoss:number;takeProfit1:number;takeProfit2:number|null;takeProfit3:number|null;riskReward:number|null};
export type StrategyResult={
 status:Lifecycle;direction:Direction;strength:number|null;regime?:string;
 levels:Levels|null;checks:Check[];reasons:string[];invalidations:string[];conflicts:string[];
 indicators:Record<string,number|null>;signalTime:number|null;expiresAt:number|null;
 overlays:Overlay[];falseBreakout?:'none'|'bull-trap'|'bear-trap';note?:string;
 /** strategy-specific dashboard values (stage, squeeze state, opening range…) shown on the card */
 details?:{label:string;value:string}[];
 /** a notable state change on the latest completed candle that deserves an alert (e.g. liquidity sweep, stage transition) */
 event?:AlertEvent;
 /** every historical trigger found on the supplied candles (non-repainting; last 40 unless `fullHistory` was requested) */
 history:{time:number;direction:'BULLISH'|'BEARISH';entry:number;stopLoss:number;takeProfit1:number}[];
};
export type AlertEvent={key:string;title:string;kind:'bull'|'bear'|'tp'|'sl'|'risk'|'regime'|'news';time:number};
export type EvalCtx={asset:Asset;tf:TF;bars:Bar[];htf:Partial<Record<TF,Bar[]>>;params:Params;now:number;/** backtests need every signal, not just the latest 40 */fullHistory?:boolean};
export type StrategyDef={
 id:string;name:string;category:string;family:Family;platform:Platform;assets:Asset[];timeframes:TF[];defaultTf:TF;htfNeeded:TF[];
 defaults:Params;bounds:Record<string,[number,number]>;verification:Verification;sourceNote:string;enabledByDefault:boolean;
 /** published methodology references (never copied source code) */sources?:{label:string;url:string}[];
 /** needs real traded volume: the strategy is unavailable (never faked) when candles carry none */needsVolume?:boolean;
 /** close-based exit rule used by the optional trailing-exit backtest variant (Supertrend flip, Donchian exit channel) */
 exit?:(ctx:EvalCtx)=>{long:(i:number)=>boolean;short:(i:number)=>boolean};
 /** contributes to the market consensus */consensus:boolean;rules:string[];version:string;
 evaluate?:(ctx:EvalCtx)=>StrategyResult;
};

/** Standard output record described in the specification. */
export type StrategySignal={
 id:string;strategyId:string;strategyName:string;strategyVersion:string;symbol:'BTCUSD'|'XAUUSD';timeframe:TF;higherTimeframes:TF[];
 direction:Direction;status:Lifecycle;marketRegime:string;signalStrength:number|null;currentPrice:number|null;
 entryPrice:number|null;stopLoss:number|null;takeProfit1:number|null;takeProfit2:number|null;takeProfit3:number|null;riskRewardRatio:number|null;
 reasons:string[];confirmationConditions:string[];invalidationConditions:string[];conflictingFactors:string[];
 indicators:Record<string,number|null>;newsRisk:'LOW'|'MEDIUM'|'HIGH'|'UNKNOWN';
 candleClosedAt:string|null;generatedAt:string;expiresAt:string|null;dataSource:string;dataFreshness:string;
 strategyParameters:Params;validationStatus:'UNTESTED'|'BACKTESTED'|'FORWARD_TESTED';
};
