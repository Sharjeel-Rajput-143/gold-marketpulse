/** TradingView Pine Script v6 sources, part 2: weekly strategies. */
const DRAW=`// ---- shared helper: draws entry / stop / take-profit areas for a hypothetical setup (analysis only, never an order)
drawSetup(bool isLong, float entry, float stop, float tp1, float tp2) =>
    int x2 = bar_index + zoneBars
    if showZones
        box.new(bar_index, math.max(entry, tp2), x2, math.min(entry, tp2), border_color=na, bgcolor=color.new(color.green, 85))
        box.new(bar_index, math.max(entry, stop), x2, math.min(entry, stop), border_color=na, bgcolor=color.new(color.red, 85))
    line.new(bar_index, entry, x2, entry, color=color.blue, width=2)
    line.new(bar_index, stop, x2, stop, color=color.red, style=line.style_dashed)
    line.new(bar_index, tp1, x2, tp1, color=color.green, style=line.style_dashed)
    line.new(bar_index, tp2, x2, tp2, color=color.green, style=line.style_dotted)
    true
`;
const HEAD=(id:string,name:string,overlay:boolean)=>`//@version=6
// Blue Shark Market Pulse ${id}: ${name}
// Generated from the Blue Shark Market Pulse Strategies module. EXPERIMENTAL and UNTESTED: parameters are proposals, not proven settings.
// Apply on a WEEKLY chart. Signals are evaluated only on COMPLETED weekly candles (barstate.isconfirmed): the forming week never signals.
// Analysis only: it draws hypothetical levels and never places orders. Weekly signals are rare, so any evaluation needs many years of history.
// TradingView weekly candles follow TradingView's market-week boundaries and can differ slightly from the exchange data used on the Blue Shark Market Pulse site.
indicator("Blue Shark Market Pulse ${id} ${name}", shorttitle="${id}", overlay=${overlay}, max_boxes_count=100, max_lines_count=200)
`;

export const PINE_W102=HEAD('MP-W1-02','Weekly EMA 10/20/40 Trend Alignment',true)+`
fastLen   = input.int(10, "Fast EMA", group="Rules")
midLen    = input.int(20, "Medium EMA", group="Rules")
slowLen   = input.int(40, "Slow EMA", group="Rules")
slopeLook = input.int(4,  "Slow EMA slope look-back (weeks)", group="Rules")
pullLook  = input.int(3,  "Pullback look-back (weeks)", group="Rules")
structLook = input.int(6, "Structure look-back for the stop (weeks)", group="Risk")
atrBuf    = input.float(0.5, "Stop buffer (weekly ATR)", group="Risk")
cooldown  = input.int(4, "Cooldown (weeks)", group="Risk")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(8, "Zone length (weeks)", group="Display")

${DRAW}
e1 = ta.ema(close, fastLen)
e2 = ta.ema(close, midLen)
e3 = ta.ema(close, slowLen)
rsi = ta.rsi(close, 14)
atr = ta.atr(14)
// completed daily candle at the weekly close (entry refinement): D1 close versus its EMA 20
[dC, dE] = request.security(syminfo.tickerid, "D", [close, ta.ema(close, 20)], lookahead=barmerge.lookahead_off)

bull = close > e1 and e1 > e2 and e2 > e3 and e3 > e3[slopeLook] and rsi > 50
bear = close < e1 and e1 < e2 and e2 < e3 and e3 < e3[slopeLook] and rsi < 50
regime = bull ? 1 : bear ? -1 : 0

bool touchedL = false
bool touchedS = false
for k = 0 to pullLook
    touchedL := touchedL or low[k]  <= e1[k]
    touchedS := touchedS or high[k] >= e1[k]

stopL = ta.lowest(low, structLook + 1)   - atrBuf * atr
stopS = ta.highest(high, structLook + 1) + atrBuf * atr
riskL = close - stopL
riskS = stopS - close
coreL = bull and touchedL and dC > dE and close > e1 and riskL > 0
coreS = bear and touchedS and dC < dE and close < e1 and riskS > 0

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and not coreL[1] and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and not coreS[1] and bar_index - lastSig > cooldown
if sigL
    lastSig := bar_index
    drawSetup(true, close, stopL, close + 2 * riskL, close + 3 * riskL)
if sigS
    lastSig := bar_index
    drawSetup(false, close, stopS, close - 2 * riskS, close - 3 * riskS)

plot(e1, "EMA fast", color.orange)
plot(e2, "EMA medium", color.aqua)
plot(e3, "EMA slow", color.purple, 2)
bgcolor(regime == 1 ? color.new(color.green, 93) : regime == -1 ? color.new(color.red, 93) : na, title="Weekly regime")
plotshape(sigL, "Pullback setup (long)",  shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Pullback setup (short)", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
// notifications fire only on a NEW regime, a lost regime, or a new pullback setup: never every week
regimeNewBull = barstate.isconfirmed and regime == 1  and regime[1] != 1
regimeNewBear = barstate.isconfirmed and regime == -1 and regime[1] != -1
regimeLost    = barstate.isconfirmed and regime == 0  and regime[1] != 0
alertcondition(regimeNewBull, "MP-W1-02 Major bullish regime confirmed", "Blue Shark Market Pulse MP-W1-02: weekly EMA alignment is now bullish")
alertcondition(regimeNewBear, "MP-W1-02 Major bearish regime confirmed", "Blue Shark Market Pulse MP-W1-02: weekly EMA alignment is now bearish")
alertcondition(regimeLost,    "MP-W1-02 Major weekly trend invalidated", "Blue Shark Market Pulse MP-W1-02: weekly EMA alignment was lost")
alertcondition(sigL, "MP-W1-02 Pullback setup (long)",  "Blue Shark Market Pulse MP-W1-02: weekly pullback setup in a bullish regime (hypothetical, not an order)")
alertcondition(sigS, "MP-W1-02 Pullback setup (short)", "Blue Shark Market Pulse MP-W1-02: weekly pullback setup in a bearish regime (hypothetical, not an order)")
`;

export const PINE_W103=HEAD('MP-W1-03','Weekly Donchian Channel Breakout',true)+`
entryLen  = input.int(20, "Entry channel (completed weeks)", group="Rules")
exitLen   = input.int(10, "Exit channel (completed weeks)", group="Rules")
emaLen    = input.int(40, "EMA length", group="Rules")
stopAtr   = input.float(2.0, "Initial stop (weekly ATR)", group="Risk")
cooldown  = input.int(4, "Cooldown (weeks)", group="Risk")
showZones = input.bool(true, "Draw TP / SL areas", group="Display")
zoneBars  = input.int(8, "Zone length (weeks)", group="Display")

${DRAW}
// [1] excludes the signal candle from its own channel
upper = ta.highest(high, entryLen)[1]
lower = ta.lowest(low, entryLen)[1]
exitLow  = ta.lowest(low, exitLen)[1]
exitHigh = ta.highest(high, exitLen)[1]
e = ta.ema(close, emaLen)
atr = ta.atr(14)
// data-quality check: no missing weeks in the last 60 candles
gapOk = ta.highest(ta.change(time), 60) <= 8 * 24 * 60 * 60 * 1000

coreL = close > upper and close > e and gapOk
coreS = close < lower and close < e and gapOk
risk = stopAtr * atr

var int lastSig = -1000
sigL = barstate.isconfirmed and coreL and bar_index - lastSig > cooldown
sigS = barstate.isconfirmed and coreS and bar_index - lastSig > cooldown
if sigL
    lastSig := bar_index
    drawSetup(true, close, close - risk, close + 2 * risk, close + 3 * risk)
if sigS
    lastSig := bar_index
    drawSetup(false, close, close + risk, close - 2 * risk, close - 3 * risk)

plot(upper, "20-week high", color.green)
plot(lower, "20-week low", color.red)
plot(exitLow,  "Exit channel low (longs)",  color.new(color.gray, 40), style=plot.style_stepline)
plot(exitHigh, "Exit channel high (shorts)", color.new(color.gray, 40), style=plot.style_stepline)
plot(e, "EMA", color.aqua)
plotshape(sigL, "Bullish breakout", shape.triangleup,   location.belowbar, color.green, size=size.small, text="Buy")
plotshape(sigS, "Bearish breakout", shape.triangledown, location.abovebar, color.red,   size=size.small, text="Sell")
// optional trailing-exit idea: a weekly close back through the exit channel (test this separately from the fixed targets)
plotshape(barstate.isconfirmed and close < exitLow,  "Exit idea for longs",  shape.xcross, location.abovebar, color.gray, size=size.tiny)
plotshape(barstate.isconfirmed and close > exitHigh, "Exit idea for shorts", shape.xcross, location.belowbar, color.gray, size=size.tiny)
alertcondition(sigL, "MP-W1-03 20-week breakout (up)",   "Blue Shark Market Pulse MP-W1-03: weekly close above the previous 20-week high (hypothetical, not an order)")
alertcondition(sigS, "MP-W1-03 20-week breakout (down)", "Blue Shark Market Pulse MP-W1-03: weekly close below the previous 20-week low (hypothetical, not an order)")
`;

export const PINE_W104=HEAD('MP-W1-04','Weekly Time-Series Momentum',false)+`
w13 = input.float(0.25, "Weight: 13 weeks", group="Scoring")
w26 = input.float(0.25, "Weight: 26 weeks", group="Scoring")
w52 = input.float(0.50, "Weight: 52 weeks", group="Scoring")
neutralBand = input.float(0.0, "Neutral band (returns inside it score 0, in %)", group="Scoring")

// Directional context ONLY: no entry, stop or target levels are produced from this score.
r13 = close / close[13] - 1
r26 = close / close[26] - 1
r52 = close / close[52] - 1
dirOf(float r) => math.abs(r) <= neutralBand / 100 ? 0 : r > 0 ? 1 : -1
total = w13 + w26 + w52
score = total > 0 ? (w13 * dirOf(r13) + w26 * dirOf(r26) + w52 * dirOf(r52)) / total : 0.0
// +1 strong bullish, +0.5 to <+1 bullish, between -0.5 and +0.5 neutral/mixed, <=-0.5 to >-1 bearish, -1 strong bearish
label_ = score >= 0.999 ? "Strong bullish" : score >= 0.5 ? "Bullish" : score <= -0.999 ? "Strong bearish" : score <= -0.5 ? "Bearish" : "Neutral or mixed"
classOf(float sc) => sc >= 0.5 ? 1 : sc <= -0.5 ? -1 : 0
changed = barstate.isconfirmed and not na(close[52]) and classOf(score) != classOf(score[1])

plot(score, "Weighted momentum score", score >= 0.5 ? color.green : score <= -0.5 ? color.red : color.gray, style=plot.style_columns)
hline(0.5, "Bullish threshold", color.new(color.green, 50))
hline(-0.5, "Bearish threshold", color.new(color.red, 50))
if barstate.islast
    var table t = table.new(position.top_right, 2, 5, border_width=1)
    table.cell(t, 0, 0, "13 weeks", text_color=color.gray)
    table.cell(t, 1, 0, str.tostring(r13 * 100, "#.0") + "%")
    table.cell(t, 0, 1, "26 weeks", text_color=color.gray)
    table.cell(t, 1, 1, str.tostring(r26 * 100, "#.0") + "%")
    table.cell(t, 0, 2, "52 weeks", text_color=color.gray)
    table.cell(t, 1, 2, str.tostring(r52 * 100, "#.0") + "%")
    table.cell(t, 0, 3, "Score", text_color=color.gray)
    table.cell(t, 1, 3, str.tostring(score, "#.00"))
    table.cell(t, 0, 4, "Regime", text_color=color.gray)
    table.cell(t, 1, 4, label_)
alertcondition(changed, "MP-W1-04 Weekly momentum direction changed", "Blue Shark Market Pulse MP-W1-04: weekly momentum direction changed")
`;
