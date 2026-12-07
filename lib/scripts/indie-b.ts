/** Exness Terminal Indie (language v5) sources, part 2: weekly strategies. */
const HEAD=(id:string,name:string)=>`# indie:lang_version = 5
# Blue Shark Market Pulse ${id}: ${name}
# Generated from the Blue Shark Market Pulse Strategies module. EXPERIMENTAL: parameters are proposals, not proven settings.
# Apply on a WEEKLY chart. Weekly signals are rare: judging them needs many years of history.
# Analysis only: it plots hypothetical signals and levels and never places orders.
# NOTE: written from the public Indie v5 documentation. If the Terminal reports a compile error, see the notes under the script.
`;
const MARK=`@plot.marker(title='Buy setup', style=plot.marker_style.LABEL, position=plot.marker_position.BELOW, color=color.GREEN)
@plot.marker(title='Sell setup', style=plot.marker_style.LABEL, position=plot.marker_position.ABOVE, color=color.RED)
@plot.line(id='stop', title='Stop (signal candle only)', color=color.RED)
@plot.line(id='tp1', title='TP1 (signal candle only)', color=color.GREEN)
@plot.line(id='tp2', title='TP2 (signal candle only)', color=color.GREEN)`;

export const INDIE_W102=HEAD('MP-W1-02','Weekly EMA 10/20/40 Trend Alignment')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, sec_context, TimeFrame, Var
from indie.algorithms import Ema, Rsi, Atr, Lowest, Highest


@sec_context
def Daily(self):
    # daily close and EMA 20, read at the weekly close (entry refinement)
    return self.close[0], Ema.new(self.close, 20)[0]


@indicator('Blue Shark Market Pulse MP-W1-02 Weekly EMA 10/20/40 Trend Alignment', overlay_main_pane=True)
@param.int('fast_len', default=10, min=2, title='Fast EMA')
@param.int('mid_len', default=20, min=2, title='Medium EMA')
@param.int('slow_len', default=40, min=2, title='Slow EMA')
@param.int('slope_look', default=4, title='Slow EMA slope look-back (weeks)')
@param.int('pull_look', default=3, title='Pullback look-back (weeks)')
@param.int('struct_look', default=6, title='Structure look-back for the stop (weeks)')
@param.float('atr_buf', default=0.5, title='Stop buffer (weekly ATR)')
@param.int('cooldown', default=4, title='Cooldown (weeks)')
@plot.line(id='ema_fast', title='EMA fast', color=color.ORANGE)
@plot.line(id='ema_mid', title='EMA medium', color=color.AQUA)
@plot.line(id='ema_slow', title='EMA slow', color=color.hex('#b58cff'), line_width=2)
${MARK}
class Main(MainContext):
    def __init__(self, fast_len, mid_len, slow_len, slope_look, pull_look, struct_look, atr_buf, cooldown):
        self._d_close, self._d_ema = self.calc_on(Daily, time_frame=TimeFrame.from_str('1D'))

    def calc(self, fast_len, mid_len, slow_len, slope_look, pull_look, struct_look, atr_buf, cooldown):
        e1 = Ema.new(self.close, fast_len)
        e2 = Ema.new(self.close, mid_len)
        e3 = Ema.new(self.close, slow_len)
        rsi = Rsi.new(self.close, 14)
        atr = Atr.new(14)
        low_n = Lowest.new(self.low, struct_look + 1)
        high_n = Highest.new(self.high, struct_look + 1)
        prev_l = Var[float].new(0.0)
        prev_s = Var[float].new(0.0)
        last_sig = Var[float].new(-1000.0)

        c = self.close[0]
        bull = c > e1[0] and e1[0] > e2[0] and e2[0] > e3[0] and e3[0] > e3[slope_look] and rsi[0] > 50.0
        bear = c < e1[0] and e1[0] < e2[0] and e2[0] < e3[0] and e3[0] < e3[slope_look] and rsi[0] < 50.0

        touched_l = False
        touched_s = False
        for k in range(0, pull_look + 1):
            if self.low[k] <= e1[k]:
                touched_l = True
            if self.high[k] >= e1[k]:
                touched_s = True

        stop_l = low_n[0] - atr_buf * atr[0]
        stop_s = high_n[0] + atr_buf * atr[0]
        risk_l = c - stop_l
        risk_s = stop_s - c
        core_l = bull and touched_l and self._d_close[0] > self._d_ema[0] and c > e1[0] and risk_l > 0.0
        core_s = bear and touched_s and self._d_close[0] < self._d_ema[0] and c < e1[0] and risk_s > 0.0

        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and prev_l.get() == 0.0 and ok_gap
        sig_s = core_s and prev_s.get() == 0.0 and ok_gap
        prev_l.set(1.0 if core_l else 0.0)
        prev_s.set(1.0 if core_s else 0.0)
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        risk = risk_l if sig_l else risk_s
        sgn = 1.0 if sig_l else -1.0
        stop_out = (stop_l if sig_l else stop_s) if has else nan
        tp1 = c + sgn * 2.0 * risk if has else nan
        tp2 = c + sgn * 3.0 * risk if has else nan
        return e1[0], e2[0], e3[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2
`;

export const INDIE_W103=HEAD('MP-W1-03','Weekly Donchian Channel Breakout')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, Var
from indie.algorithms import Ema, Atr, Lowest, Highest


@indicator('Blue Shark Market Pulse MP-W1-03 Weekly Donchian Channel Breakout', overlay_main_pane=True)
@param.int('entry_len', default=20, min=2, title='Entry channel (completed weeks)')
@param.int('exit_len', default=10, min=2, title='Exit channel (completed weeks)')
@param.int('ema_len', default=40, min=2, title='EMA length')
@param.float('stop_atr', default=2.0, title='Initial stop (weekly ATR)')
@param.int('cooldown', default=4, title='Cooldown (weeks)')
@plot.line(id='upper', title='20-week high', color=color.GREEN)
@plot.line(id='lower', title='20-week low', color=color.RED)
@plot.line(id='exit_low', title='Exit channel low (longs)', color=color.GRAY)
@plot.line(id='exit_high', title='Exit channel high (shorts)', color=color.GRAY)
@plot.line(id='ema', title='EMA', color=color.AQUA)
${MARK}
class Main(MainContext):
    def calc(self, entry_len, exit_len, ema_len, stop_atr, cooldown):
        hh = Highest.new(self.high, entry_len)
        ll = Lowest.new(self.low, entry_len)
        xh = Highest.new(self.high, exit_len)
        xl = Lowest.new(self.low, exit_len)
        e = Ema.new(self.close, ema_len)
        atr = Atr.new(14)
        last_sig = Var[float].new(-1000.0)

        # [1] excludes the signal candle from its own channel
        upper = hh[1]
        lower = ll[1]
        c = self.close[0]
        # data-quality check: no missing weeks in the last 60 candles (time is in seconds)
        gap_ok = True
        for k in range(0, 60):
            if self.time[k] - self.time[k + 1] > 8.0 * 86400.0:
                gap_ok = False

        core_l = c > upper and c > e[0] and gap_ok
        core_s = c < lower and c < e[0] and gap_ok
        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and ok_gap
        sig_s = core_s and ok_gap
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        risk = stop_atr * atr[0]
        sgn = 1.0 if sig_l else -1.0
        stop_out = c - sgn * risk if has else nan
        tp1 = c + sgn * 2.0 * risk if has else nan
        tp2 = c + sgn * 3.0 * risk if has else nan
        # optional trailing-exit idea: a weekly close back through the exit channel (test it separately from fixed targets)
        return upper, lower, xl[1], xh[1], e[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2
`;

export const INDIE_W104=HEAD('MP-W1-04','Weekly Time-Series Momentum')+`
from math import nan
from indie import indicator, param, plot, color, level


@indicator('Blue Shark Market Pulse MP-W1-04 Weekly Time-Series Momentum')
@param.float('w13', default=0.25, title='Weight: 13 weeks')
@param.float('w26', default=0.25, title='Weight: 26 weeks')
@param.float('w52', default=0.5, title='Weight: 52 weeks')
@param.float('neutral_band', default=0.0, title='Neutral band (returns inside it score 0, in %)')
@level(0.5, title='Bullish threshold')
@level(-0.5, title='Bearish threshold')
@plot.columns(id='score', title='Weighted momentum score', color=color.GRAY)
def Main(self, w13, w26, w52, neutral_band):
    # Directional context ONLY: no entry, stop or target levels come from this score.
    # +1 strong bullish | +0.5 to <+1 bullish | between -0.5 and +0.5 neutral or mixed | <=-0.5 to >-1 bearish | -1 strong bearish
    r13 = self.close[0] / self.close[13] - 1.0
    r26 = self.close[0] / self.close[26] - 1.0
    r52 = self.close[0] / self.close[52] - 1.0
    band = neutral_band / 100.0
    d13 = 0.0 if (r13 <= band and r13 >= -band) else (1.0 if r13 > 0.0 else -1.0)
    d26 = 0.0 if (r26 <= band and r26 >= -band) else (1.0 if r26 > 0.0 else -1.0)
    d52 = 0.0 if (r52 <= band and r52 >= -band) else (1.0 if r52 > 0.0 else -1.0)
    total = w13 + w26 + w52
    score = (w13 * d13 + w26 * d26 + w52 * d52) / total if total > 0.0 else 0.0
    col = color.GREEN if score >= 0.5 else (color.RED if score <= -0.5 else color.GRAY)
    return plot.Columns(score, color=col)
`;
