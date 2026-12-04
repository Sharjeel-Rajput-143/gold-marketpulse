import {CUSTOM} from './custom';
import {RESEARCH} from './research';
import {MP_SHORT} from './mp';
import {MP_WEEKLY} from './weekly';
import type {StrategyDef} from './types';

/** A strategy that is listed but cannot run yet. It is shown in the UI with the reason, never hidden or faked. */
const stub=(id:string,name:string,category:string,family:StrategyDef['family'],platform:StrategyDef['platform'],assets:StrategyDef['assets'],tf:StrategyDef['defaultTf'],verification:StrategyDef['verification'],note:string,rules:string[]=[]):StrategyDef=>
 ({id,name,category,family,platform,assets,timeframes:[tf],defaultTf:tf,htfNeeded:[],defaults:{},bounds:{},verification,sourceNote:note,enabledByDefault:false,consensus:false,rules,version:'0.0.0'});
const NEEDS='The original Indie/Pine script is required before this can be ported exactly. ';

export const STUBS:StrategyDef[]=[
 stub('ex-02-entry-tp-sl-zones','Entry / TP / SL Zones','Trade visualization utility','utility','Exness Indie',['BTC','GOLD'],'M15','proposed','Not a prediction strategy and never part of the consensus. Its behaviour (green target / red stop areas, risk-to-reward) is built into every strategy chart automatically.',['Green area entry→TP, red area entry→SL, from the strategy\'s own hypothetical levels.','Analytical overlay only: no Exness orders are placed.']),
 stub('ex-06-g20-sweep-pullback','G20 Gold M5 Pullback & Sweep Scalper','Liquidity sweep / trend continuation','liquidity','Exness Indie',['GOLD'],'M5','needs-source',NEEDS+'The spec says exact migration must not be claimed without it. Not implemented.'),
 stub('ex-07-g20v2-ema5-alert','G20 v2 Gold M1 EMA5 Alert Candle','Fast entry confirmation','momentum','Exness Indie',['GOLD'],'M1','needs-source',NEEDS+'Alert-candle geometry, confirmation threshold and stops are unknown. Not implemented.'),
 stub('ex-08-g21-range-breakout','G21 Gold M1 Range Breakout','Consolidation breakout','breakout','Exness Indie',['GOLD'],'M1','not-implemented','Proposed rules exist in the spec; not built yet.'),
 stub('ex-09-g22v3-clean-signals','G22 v3 Gold M15 Clean Signals','Filtered directional signals','trend','Exness Indie',['GOLD'],'M15','needs-source',NEEDS),
 stub('ex-10-gann-90-144','Gann 90 144 Time Reversal','Experimental time-cycle analysis','experimental','Exness Indie',['BTC','GOLD'],'H1','needs-source',NEEDS+'We do not know whether 90 and 144 are bars, time intervals or angles, and will not guess. Experimental and excluded from consensus by design.'),
 stub('ex-11-vwap-ema9','VWAP + 9 EMA','Intraday trend and momentum','momentum','Exness Indie',['BTC','GOLD'],'M5','not-implemented','A VWAP indicator exists but needs real traded volume. Strategy not built yet.'),
 stub('tv-03-gold-4h-regime','GOLD 4H Regime Flip','Market regime detection','trend','TradingView',['GOLD'],'H4','needs-source',NEEDS+'The regime calculation is unknown; a generic crossover must not be presented as the original.'),
 stub('tv-04-gold-5m','Gold 5M','Unknown','trend','TradingView',['GOLD'],'M5','needs-source','Disabled on purpose: the title does not establish any rules. Import the original Pine script first.'),
 stub('tv-05-backup','BACKUP','Archived reference','utility','TradingView',['BTC','GOLD'],'M15','archived','Archived as a reference only. It is not executed.'),
 stub('rs-05-bollinger-squeeze','Bollinger Band Squeeze Breakout','Volatility breakout','breakout','Research',['BTC','GOLD'],'M15','not-implemented','Planned (Phase 3).'),
 stub('rs-06-range-mean-reversion','Range Mean Reversion','Mean reversion','mean-reversion','Research',['BTC','GOLD'],'M15','not-implemented','Planned (Phase 3). Only valid in ranging regimes.'),
 stub('rs-07-opening-range','Opening Range Breakout (5/15/30 min, London & NY)','Session breakout','session','Research',['BTC','GOLD'],'M5','not-implemented','Planned (Phase 3).'),
 stub('rs-08-liquidity-sweep-mss','Liquidity Sweep + Market Structure Shift','Liquidity / structure','liquidity','Research',['BTC','GOLD'],'M15','not-implemented','Planned (Phase 3). Cannot claim real order-flow liquidity from candle data.'),
 stub('rs-09-mtf-pullback','Multi-Timeframe Trend Pullback','Trend pullback','trend','Research',['BTC','GOLD'],'M5','not-implemented','Planned (Phase 3).'),
 stub('rs-10-news-confirmation','News-Driven Market Confirmation','News + technical','news','Research',['BTC','GOLD'],'M15','not-implemented','Needs consensus forecasts, which free sources do not provide (see Calendar limitations). Planned.'),
];
export const MARKETPULSE:StrategyDef[]=[...MP_SHORT,...MP_WEEKLY];
export const STRATEGIES:StrategyDef[]=[...CUSTOM,...RESEARCH,...MARKETPULSE,...STUBS];
export const byId=(id:string)=>STRATEGIES.find(s=>s.id===id);
export const isRunnable=(s:StrategyDef)=>!!s.evaluate&&s.verification!=='needs-source'&&s.verification!=='archived'&&s.verification!=='not-implemented';
