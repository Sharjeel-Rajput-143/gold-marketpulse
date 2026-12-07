/** TradingView Pine Script v6 sources for the Blue Shark Market Pulse strategies (part 1: M1 / M3). Plain text: shown and copied as-is. */
const DRAW=`// ---- shared helper: draws entry / stop / take-profit areas for a hypothetical setup (analysis only, never an order)
drawSetup(bool isLong, float entry, float stop, float tp1, float tp2, float tp3) =>
    int x2 = bar_index + zoneBars
    if showZones
        box.new(bar_index, math.max(entry, tp3), x2, math.min(entry, tp3), border_color=na, bgcolor=color.new(color.green, 85))
        box.new(bar_index, math.max(entry, stop), x2, math.min(entry, stop), border_color=na, bgcolor=color.new(color.red, 85))
    line.new(bar_index, entry, x2, entry, color=color.blue, width=2)
    line.new(bar_index, stop, x2, stop, color=color.red, style=line.style_dashed)
    line.new(bar_index, tp1, x2, tp1, color=color.green, style=line.style_dashed)
    line.new(bar_index, tp2, x2, tp2, color=color.green, style=line.style_dotted)
    line.new(bar_index, tp3, x2, tp3, color=color.green, style=line.style_dotted)
    true
`;
const HEAD=(id:string,name:string,extra:string)=>`//@version=6
// Blue Shark Market Pulse ${id}: ${name}
// Generated from the Blue Shark Market Pulse Strategies module. EXPERIMENTAL and UNTESTED: parameters are proposals, not proven settings.
// Analysis only: it draws hypothetical entry / stop / take-profit areas and never places orders.
// Signals are evaluated only on COMPLETED candles (barstate.isconfirmed) and higher-timeframe values use the previous completed bar (no repainting).
// The simulated cost below is a research assumption, NOT the live Exness spread. Chart data on TradingView differs from your Exness feed.
indicator("Blue Shark Market Pulse ${id} ${name}", shorttitle="${id}", overlay=true, max_boxes_count=300, max_lines_count=300)
${extra}`;

export const PINE_M101=HEAD('MP-M1-01','EMA 8/13/21 Pullback Scalper','// Use on a 1-minute chart.')+`
fastLen   = input.int(8,  "Fast EMA",   minval=2, group="Rules")
midLen    = input.int(13, "Medium EMA", minval=2, group="Rules")
slowLen   = input.int(21, "Slow EMA",   minval=2, group="Rules")
htfTf     = input.timeframe("5", "Confirmation timeframe", group="Rules")
htfEmaLen = input.int(50, "Confirmation EMA length", group="Rules")
rsiMin    = input.int(50, "RSI minimum (long); short uses 100 - maximum", group="Rules")
rsiMax    = input.int(75, "RSI maximum (long); short uses 100 - minimum", group="Rules")
look      = input.int(5,  "Pullback look-back (candles)", minval=2, group="Rules")
atrBuf    = input.float(0.2, "Stop buffer (ATR)", group="Risk")
minSpread = input.float(0.15, "Reject when EMA fast and slow are closer than (ATR)", group="Risk")
minRoomR  = input.float(1.0, "Minimum room to the last opposing swing (R)", group="Risk")
cooldown  = input.int(5, "Cooldown (candles)", group="Risk")
costAtr   = input.float(0.1, "Simulated cost (ATR): assumption, not the real spread", group="Costs")
maxCostR  = input.float(0.25, "Maximum cost as a share of risk", group="Costs")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(30, "Zone length (candles)", group="Display")

${DRAW}
f   = ta.ema(close, fastLen)
m   = ta.ema(close, midLen)
s   = ta.ema(close, slowLen)
rsi = ta.rsi(close, 14)
atr = ta.atr(14)

// previous COMPLETED higher-timeframe candle (close and EMA)
[htfC, htfE] = request.security(syminfo.tickerid, htfTf, [close[1], ta.ema(close, htfEmaLen)[1]], lookahead=barmerge.lookahead_on)

ph = ta.pivothigh(high, 3, 3)
pl = ta.pivotlow(low, 3, 3)
var float lastPH = na
var float lastPL = na
if not na(ph)
    lastPH := ph
if not na(pl)
    lastPL := pl

bool touchedL = false
bool dippedL  = false
bool touchedS = false
bool dippedS  = false
for k = 1 to look
    touchedL := touchedL or low[k]  <= m[k] + 0.1 * atr[k]
    dippedL  := dippedL  or close[k] <= f[k]
    touchedS := touchedS or high[k] >= m[k] - 0.1 * atr[k]
    dippedS  := dippedS  or close[k] >= f[k]

lowL  = ta.lowest(low,  look + 1)
highS = ta.highest(high, look + 1)
stopL = lowL  - atrBuf * atr
stopS = highS + atrBuf * atr
riskL = close - stopL
riskS = stopS - close
roomL = na(lastPH) or lastPH <= close or (lastPH - close) >= minRoomR * riskL
roomS = na(lastPL) or lastPL >= close or (close - lastPL) >= minRoomR * riskS
costL = riskL > 0 and costAtr * atr <= maxCostR * riskL
costS = riskS > 0 and costAtr * atr <= maxCostR * riskS

coreL = f > m and m > s and htfC > htfE and touchedL and rsi >= rsiMin and rsi <= rsiMax and (f - s) >= minSpread * atr and roomL and costL and close > open and close > f and dippedL
coreS = f < m and m < s and htfC < htfE and touchedS and rsi <= 100 - rsiMin and rsi >= 100 - rsiMax and (s - f) >= minSpread * atr and roomS and costS and close < open and close < f and dippedS

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and not coreL[1] and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and not coreS[1] and not sigL and bar_index - lastSig > cooldown
if sigL
    lastSig := bar_index
    drawSetup(true, close, stopL, close + riskL, close + 1.5 * riskL, close + 2 * riskL)
if sigS
    lastSig := bar_index
    drawSetup(false, close, stopS, close - riskS, close - 1.5 * riskS, close - 2 * riskS)

plot(f, "EMA fast", color.orange)
plot(m, "EMA medium", color.aqua)
plot(s, "EMA slow", color.purple)
plotshape(sigL, "Buy setup",  shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Sell setup", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
alertcondition(sigL, "MP-M1-01 Buy setup",  "Blue Shark Market Pulse MP-M1-01: confirmed bullish setup (hypothetical, not an order)")
alertcondition(sigS, "MP-M1-01 Sell setup", "Blue Shark Market Pulse MP-M1-01: confirmed bearish setup (hypothetical, not an order)")
`;

export const PINE_M103=HEAD('MP-M1-03','RSI & Stochastic Range Reversal','// Use on a 1-minute chart. Only active while the 5-minute market is ranging.')+`
rsiLow    = input.int(30, "RSI oversold", group="Rules")
rsiHigh   = input.int(70, "RSI overbought", group="Rules")
stochOs   = input.int(20, "Stochastic oversold (overbought = 100 - this)", group="Rules")
adxMax    = input.float(20, "Maximum 5-minute ADX (ranging market)", group="Rules")
htfTf     = input.timeframe("5", "Regime timeframe", group="Rules")
look      = input.int(4, "Setup look-back (candles)", minval=2, group="Rules")
atrBuf    = input.float(0.2, "Stop buffer (ATR)", group="Risk")
minRR     = input.float(1.0, "Minimum reward to the middle band (R)", group="Risk")
cooldown  = input.int(5, "Cooldown (candles)", group="Risk")
costAtr   = input.float(0.1, "Simulated cost (ATR): assumption, not the real spread", group="Costs")
maxCostR  = input.float(0.25, "Maximum cost as a share of risk", group="Costs")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(30, "Zone length (candles)", group="Display")

${DRAW}
adxOf() =>
    [pdi, mdi, a] = ta.dmi(14, 14)
    a

[bbMid, bbUp, bbLow] = ta.bb(close, 20, 2)
rsi = ta.rsi(close, 14)
atr = ta.atr(14)
k = ta.sma(ta.stoch(close, high, low, 5), 3)
d = ta.sma(k, 3)
kLow4  = ta.lowest(k, 4)
kHigh4 = ta.highest(k, 4)
htfAdx = request.security(syminfo.tickerid, htfTf, adxOf()[1], lookahead=barmerge.lookahead_on)
ranging = not na(htfAdx) and htfAdx < adxMax

bool testL = false
bool testS = false
bool crossL = false
bool crossS = false
for j = 0 to look
    testL  := testL or low[j]  <= bbLow[j]
    testS  := testS or high[j] >= bbUp[j]
    crossL := crossL or (k[j + 1] <= d[j + 1] and k[j] > d[j] and kLow4[j]  <= stochOs)
    crossS := crossS or (k[j + 1] >= d[j + 1] and k[j] < d[j] and kHigh4[j] >= 100 - stochOs)

rsiLowest  = ta.lowest(rsi, look + 1)
rsiHighest = ta.highest(rsi, look + 1)
stopL = ta.lowest(low, look + 1)   - atrBuf * atr
stopS = ta.highest(high, look + 1) + atrBuf * atr
riskL = close - stopL
riskS = stopS - close
tp1L = bbMid
tp1S = bbMid
okL = riskL > 0 and (tp1L - close) >= minRR * riskL and costAtr * atr <= maxCostR * riskL
okS = riskS > 0 and (close - tp1S) >= minRR * riskS and costAtr * atr <= maxCostR * riskS

coreL = ranging and testL and rsiLowest  < rsiLow  and crossL and okL and close > bbLow and close > open and close > close[1]
coreS = ranging and testS and rsiHighest > rsiHigh and crossS and okS and close < bbUp  and close < open and close < close[1]

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and not coreL[1] and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and not coreS[1] and not sigL and bar_index - lastSig > cooldown
// TP1 = middle band, TP2 = opposite band when the range supports it. Targets are fixed at signal time.
if sigL
    lastSig := bar_index
    drawSetup(true, close, stopL, tp1L, bbUp > tp1L + 0.25 * (tp1L - close) ? bbUp : tp1L, bbUp > tp1L + 0.25 * (tp1L - close) ? bbUp : tp1L)
if sigS
    lastSig := bar_index
    drawSetup(false, close, stopS, tp1S, bbLow < tp1S - 0.25 * (close - tp1S) ? bbLow : tp1S, bbLow < tp1S - 0.25 * (close - tp1S) ? bbLow : tp1S)

plot(bbUp,  "BB upper",  color.new(color.blue, 30))
plot(bbMid, "BB middle", color.new(color.gray, 30))
plot(bbLow, "BB lower",  color.new(color.blue, 30))
bgcolor(ranging ? color.new(color.gray, 94) : na, title="Ranging market (5-minute ADX below the limit)")
plotshape(sigL, "Buy setup",  shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Sell setup", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
alertcondition(sigL, "MP-M1-03 Buy setup",  "Blue Shark Market Pulse MP-M1-03: confirmed bullish range reversal (hypothetical, not an order)")
alertcondition(sigS, "MP-M1-03 Sell setup", "Blue Shark Market Pulse MP-M1-03: confirmed bearish range reversal (hypothetical, not an order)")
`;

export const PINE_M301=HEAD('MP-M3-01','EMA 9/20/50 Momentum','// Use on a 3-minute chart.')+`
fastLen   = input.int(9,  "Fast EMA", minval=2, group="Rules")
midLen    = input.int(20, "Medium EMA", minval=2, group="Rules")
slowLen   = input.int(50, "Slow EMA", minval=2, group="Rules")
slopeLook = input.int(5,  "Slow EMA slope look-back (candles)", group="Rules")
rsiBull   = input.int(52, "RSI above (long); short uses 100 - this", group="Rules")
look      = input.int(5,  "Pullback look-back (candles)", group="Rules")
h1AdxStrong = input.float(25, "H1 ADX that counts as a strong contradicting trend", group="Rules")
stopAtr   = input.float(1.2, "Stop distance (ATR)", group="Risk")
useStruct = input.bool(false, "Use the pullback extreme as the stop instead of ATR", group="Risk")
cooldown  = input.int(3, "Cooldown (candles)", group="Risk")
costAtr   = input.float(0.1, "Simulated cost (ATR): assumption, not the real spread", group="Costs")
maxCostR  = input.float(0.25, "Maximum cost as a share of risk", group="Costs")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(30, "Zone length (candles)", group="Display")

${DRAW}
adxOf() =>
    [pdi, mdi, a] = ta.dmi(14, 14)
    a

f = ta.ema(close, fastLen)
m = ta.ema(close, midLen)
s = ta.ema(close, slowLen)
rsi = ta.rsi(close, 14)
[macdLine, macdSig, macdHist] = ta.macd(close, 12, 26, 9)
atr = ta.atr(14)

[m15c, m15e] = request.security(syminfo.tickerid, "15", [close[1], ta.ema(close, 50)[1]], lookahead=barmerge.lookahead_on)
[h1c, h1e20, h1e50, h1adx] = request.security(syminfo.tickerid, "60", [close[1], ta.ema(close, 20)[1], ta.ema(close, 50)[1], adxOf()[1]], lookahead=barmerge.lookahead_on)
h1Up   = h1e20 > h1e50 and h1c > h1e50
h1Down = h1e20 < h1e50 and h1c < h1e50
h1BadL = h1Down and h1adx >= h1AdxStrong
h1BadS = h1Up   and h1adx >= h1AdxStrong

bool pullL = false
bool dipL  = false
bool pullS = false
bool dipS  = false
for k = 1 to look
    pullL := pullL or low[k]  <= f[k]
    dipL  := dipL  or close[k] <= f[k]
    pullS := pullS or high[k] >= f[k]
    dipS  := dipS  or close[k] >= f[k]

riskL = useStruct ? close - (ta.lowest(low, look + 1) - 0.2 * atr) : stopAtr * atr
riskS = useStruct ? (ta.highest(high, look + 1) + 0.2 * atr) - close : stopAtr * atr
costL = riskL > 0 and costAtr * atr <= maxCostR * riskL
costS = riskS > 0 and costAtr * atr <= maxCostR * riskS

coreL = f > m and m > s and s > s[slopeLook] and pullL and rsi > rsiBull and macdHist > 0 and m15c > m15e and not h1BadL and costL and close > open and close > f and dipL
coreS = f < m and m < s and s < s[slopeLook] and pullS and rsi < 100 - rsiBull and macdHist < 0 and m15c < m15e and not h1BadS and costS and close < open and close < f and dipS

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and not coreL[1] and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and not coreS[1] and not sigL and bar_index - lastSig > cooldown
if sigL
    lastSig := bar_index
    drawSetup(true, close, close - riskL, close + riskL, close + 2 * riskL, close + 3 * riskL)
if sigS
    lastSig := bar_index
    drawSetup(false, close, close + riskS, close - riskS, close - 2 * riskS, close - 3 * riskS)

plot(f, "EMA fast", color.orange)
plot(m, "EMA medium", color.aqua)
plot(s, "EMA slow", color.purple)
plotshape(sigL, "Buy setup",  shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Sell setup", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
alertcondition(sigL, "MP-M3-01 Buy setup",  "Blue Shark Market Pulse MP-M3-01: confirmed bullish momentum setup (hypothetical, not an order)")
alertcondition(sigS, "MP-M3-01 Sell setup", "Blue Shark Market Pulse MP-M3-01: confirmed bearish momentum setup (hypothetical, not an order)")
`;

export const PINE_M303=HEAD('MP-M3-03','Supertrend & ADX Momentum','// Use on a 3-minute chart.')+`
atrLen    = input.int(10, "Supertrend ATR length", group="Rules")
factor    = input.float(3.0, "Supertrend multiplier", group="Rules")
adxLen    = input.int(14, "ADX / DI length", group="Rules")
adxMin    = input.float(25, "Minimum ADX", group="Rules")
emaLen    = input.int(50, "EMA length", group="Rules")
maxRiskAtr = input.float(4.0, "Reject when the Supertrend stop is farther than (ATR)", group="Risk")
cooldown  = input.int(3, "Cooldown (candles)", group="Risk")
costAtr   = input.float(0.1, "Simulated cost (ATR): assumption, not the real spread", group="Costs")
maxCostR  = input.float(0.25, "Maximum cost as a share of risk", group="Costs")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(30, "Zone length (candles)", group="Display")

${DRAW}
[st, dir] = ta.supertrend(factor, atrLen)      // dir < 0 = uptrend, dir > 0 = downtrend (Pine convention)
[pdi, mdi, adx] = ta.dmi(adxLen, adxLen)
e = ta.ema(close, emaLen)
atr = ta.atr(14)
[m15c, m15e20, m15e50] = request.security(syminfo.tickerid, "15", [close[1], ta.ema(close, 20)[1], ta.ema(close, 50)[1]], lookahead=barmerge.lookahead_on)
m15Up   = m15e20 > m15e50 and m15c > m15e50
m15Down = m15e20 < m15e50 and m15c < m15e50

flipUp   = dir < 0 and dir[1] > 0
flipDown = dir > 0 and dir[1] < 0
riskL = close - st
riskS = st - close
okL = riskL > 0 and riskL <= maxRiskAtr * atr and costAtr * atr <= maxCostR * riskL
okS = riskS > 0 and riskS <= maxRiskAtr * atr and costAtr * atr <= maxCostR * riskS

coreL = flipUp   and close > e and adx >= adxMin and pdi > mdi and not m15Down and okL
coreS = flipDown and close < e and adx >= adxMin and mdi > pdi and not m15Up   and okS

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and bar_index - lastSig > cooldown
// the initial stop is the confirmed Supertrend band and is never widened. Optional exit: Supertrend flips back.
if sigL
    lastSig := bar_index
    drawSetup(true, close, st, close + 1.5 * riskL, close + 2 * riskL, close + 2 * riskL)
if sigS
    lastSig := bar_index
    drawSetup(false, close, st, close - 1.5 * riskS, close - 2 * riskS, close - 2 * riskS)

plot(st, "Supertrend", dir < 0 ? color.green : color.red, 2)
plot(e, "EMA", color.aqua)
plotshape(sigL, "Buy setup",  shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Sell setup", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
plotshape(barstate.isconfirmed and flipDown and not sigS, "Supertrend flipped down (exit idea for longs)", shape.xcross, location.abovebar, color.new(color.gray, 20), size=size.tiny)
plotshape(barstate.isconfirmed and flipUp and not sigL,   "Supertrend flipped up (exit idea for shorts)",  shape.xcross, location.belowbar, color.new(color.gray, 20), size=size.tiny)
alertcondition(sigL, "MP-M3-03 Buy setup",  "Blue Shark Market Pulse MP-M3-03: confirmed bullish Supertrend setup (hypothetical, not an order)")
alertcondition(sigS, "MP-M3-03 Sell setup", "Blue Shark Market Pulse MP-M3-03: confirmed bearish Supertrend setup (hypothetical, not an order)")
`;

export const PINE_M304=HEAD('MP-M3-04','Bollinger & Keltner Volatility Squeeze','// Use on a 3-minute chart.')+`
minSq     = input.int(3, "Minimum consecutive squeeze candles", minval=2, group="Rules")
breakWin  = input.int(3, "Breakout window after the squeeze ends (candles)", group="Rules")
rsiBull   = input.int(55, "RSI above (long); short uses 100 - this", group="Rules")
emaLen    = input.int(50, "EMA length", group="Rules")
useVol    = input.bool(true, "Require volume above its 20-candle average", group="Rules")
atrBuf    = input.float(0.25, "Stop buffer (ATR)", group="Risk")
costAtr   = input.float(0.1, "Simulated cost (ATR): assumption, not the real spread", group="Costs")
maxCostR  = input.float(0.25, "Maximum cost as a share of risk", group="Costs")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(30, "Zone length (candles)", group="Display")

${DRAW}
[bbM, bbU, bbL] = ta.bb(close, 20, 2)
kcM = ta.ema(close, 20)
kcA = ta.atr(20)
kcU = kcM + 1.5 * kcA
kcL = kcM - 1.5 * kcA
bw  = (bbU - bbL) / bbM
rsi = ta.rsi(close, 14)
e   = ta.ema(close, emaLen)
atr = ta.atr(14)
volAvgPrev = ta.sma(volume, 20)[1]

sq  = bbU < kcU and bbL > kcL
run = sq ? nz(run[1]) + 1 : 0

var float cHi = na
var float cLo = na
if sq
    cHi := run == 1 ? high : math.max(cHi, high)
    cLo := run == 1 ? low  : math.min(cLo, low)

var int   relBar = -1000
var float hiR = na
var float loR = na
var bool  used = true
if sq[1] and not sq and nz(run[1]) >= minSq
    relBar := bar_index
    hiR := cHi
    loR := cLo
    used := false

inWin = not sq and not used and bar_index - relBar <= breakWin
upBreak = inWin and close > hiR
dnBreak = inWin and close < loR
volOk = not useVol or volume > volAvgPrev
goodL = upBreak and bw > bw[1] and rsi > rsiBull and close > e and volOk
goodS = dnBreak and bw > bw[1] and rsi < 100 - rsiBull and close < e and volOk
riskL = close - (loR - atrBuf * atr)
riskS = (hiR + atrBuf * atr) - close
costL = riskL > 0 and costAtr * atr <= maxCostR * riskL
costS = riskS > 0 and costAtr * atr <= maxCostR * riskS
sigL = barstate.isconfirmed and goodL and costL
sigS = barstate.isconfirmed and goodS and costS
falseBreak = barstate.isconfirmed and inWin and (upBreak or dnBreak) and not (sigL or sigS)   // closed beyond the range but the conditions failed
if barstate.isconfirmed and (upBreak or dnBreak)
    used := true    // only the first close beyond the consolidation counts
if sigL
    drawSetup(true, close, loR - atrBuf * atr, close + riskL, close + 2 * riskL, close + 3 * riskL)
if sigS
    drawSetup(false, close, hiR + atrBuf * atr, close - riskS, close - 2 * riskS, close - 3 * riskS)

plot(bbU, "BB upper", color.new(color.blue, 30))
plot(bbL, "BB lower", color.new(color.blue, 30))
plot(kcU, "Keltner upper", color.new(color.orange, 30))
plot(kcL, "Keltner lower", color.new(color.orange, 30))
bgcolor(sq and run >= minSq ? color.new(color.orange, 88) : na, title="Squeeze active")
plotshape(sigL, "Bullish breakout confirmed", shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Bearish breakout confirmed", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
plotshape(falseBreak, "False breakout", shape.xcross, location.abovebar, color.gray, size=size.tiny, text="False")
alertcondition(sq and run == minSq, "MP-M3-04 Squeeze active", "Blue Shark Market Pulse MP-M3-04: a volatility squeeze is active (direction unknown)")
alertcondition(sigL, "MP-M3-04 Bullish breakout", "Blue Shark Market Pulse MP-M3-04: confirmed bullish squeeze breakout (hypothetical, not an order)")
alertcondition(sigS, "MP-M3-04 Bearish breakout", "Blue Shark Market Pulse MP-M3-04: confirmed bearish squeeze breakout (hypothetical, not an order)")
alertcondition(falseBreak, "MP-M3-04 False breakout", "Blue Shark Market Pulse MP-M3-04: false breakout (closed beyond the range without confirmation)")
`;
