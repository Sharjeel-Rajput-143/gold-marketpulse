/**
 * Public, code-free description of each chart script. The page imports ONLY this file, so the script source never ships to the browser:
 * it lives in catalog.ts and is served by /api/scripts/code after an admin-approved order.
 */
export type ScriptMeta={id:string;name:string;chart:string;summary:string};
export const SCRIPT_META:ScriptMeta[]=[
 {id:'mp-m1-01',name:'EMA 8/13/21 Pullback Scalper',chart:'1-minute',summary:'Trend continuation: EMAs stacked, 5-minute EMA 50 filter, pullback to EMA 13, completed candle closes back above EMA 8.'},
 {id:'mp-m1-03',name:'RSI & Stochastic Range Reversal',chart:'1-minute',summary:'Mean reversion at the Bollinger bands, only while the 5-minute ADX says the market is ranging.'},
 {id:'mp-m3-01',name:'EMA 9/20/50 Momentum',chart:'3-minute',summary:'Momentum trend continuation with RSI, MACD histogram, M15 confirmation and an H1 contradiction filter.'},
 {id:'mp-m3-03',name:'Supertrend & ADX Momentum',chart:'3-minute',summary:'Supertrend flip with ADX, DI and EMA 50 confirmation; the confirmed Supertrend band is the stop.'},
 {id:'mp-m3-04',name:'Bollinger & Keltner Volatility Squeeze',chart:'3-minute',summary:'Squeeze of 3+ candles, then a confirmed close beyond the consolidation; flags false breakouts.'},
 {id:'mp-w1-02',name:'Weekly EMA 10/20/40 Trend Alignment',chart:'weekly',summary:'Major-trend regime plus pullback setups confirmed by the completed daily candle.'},
 {id:'mp-w1-03',name:'Weekly Donchian Channel Breakout',chart:'weekly',summary:'Close beyond the previous 20 completed weeks, EMA 40 filter, 2 weekly ATR stop, 10-week exit channel.'},
 {id:'mp-w1-04',name:'Weekly Time-Series Momentum',chart:'weekly',summary:'13/26/52-week return score (25/25/50%). Directional context only: never produces entry, stop or target.'},
];
export const SCRIPT_IDS=SCRIPT_META.map(s=>s.id);
