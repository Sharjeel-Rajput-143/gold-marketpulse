/** Exness Terminal Indie (language v5) sources for the Blue Shark Market Pulse strategies, part 1: M1 / M3. Plain text: shown and copied as-is. */
const HEAD=(id:string,name:string,use:string)=>`# indie:lang_version = 5
# Blue Shark Market Pulse ${id}: ${name}
# Generated from the Blue Shark Market Pulse Strategies module. EXPERIMENTAL: parameters are proposals, not proven settings.
# ${use}
# Analysis only: it plots hypothetical signals and levels and never places orders.
# Evaluated on completed candles; higher-timeframe values use the previous completed candle (no repainting).
# The simulated cost is a research assumption, NOT the live Exness spread.
# NOTE: written from the public Indie v5 documentation. If the Terminal reports a compile error, see the notes under the script.
`;
const MARK=`@plot.marker(title='Buy setup', style=plot.marker_style.LABEL, position=plot.marker_position.BELOW, color=color.GREEN)
@plot.marker(title='Sell setup', style=plot.marker_style.LABEL, position=plot.marker_position.ABOVE, color=color.RED)
@plot.line(id='stop', title='Stop (signal candle only)', color=color.RED)
@plot.line(id='tp1', title='TP1 (signal candle only)', color=color.GREEN)
@plot.line(id='tp2', title='TP2 (signal candle only)', color=color.GREEN)
@plot.line(id='tp3', title='TP3 (signal candle only)', color=color.GREEN)`;

export const INDIE_M101=HEAD('MP-M1-01','EMA 8/13/21 Pullback Scalper','Use on a 1-minute chart.')+`
from math import nan, isnan
from indie import indicator, param, plot, color, MainContext, sec_context, TimeFrame, Var
from indie.algorithms import Ema, Rsi, Atr, Lowest, Highest


@sec_context
def Htf(self):
    # previous COMPLETED 5-minute candle: close and EMA 50
    return self.close[1], Ema.new(self.close, 50)[1]


@indicator('Blue Shark Market Pulse MP-M1-01 EMA 8/13/21 Pullback Scalper', overlay_main_pane=True)
@param.int('fast_len', default=8, min=2, title='Fast EMA')
@param.int('mid_len', default=13, min=2, title='Medium EMA')
@param.int('slow_len', default=21, min=2, title='Slow EMA')
@param.int('rsi_min', default=50, title='RSI minimum (long); short uses 100 - maximum')
@param.int('rsi_max', default=75, title='RSI maximum (long); short uses 100 - minimum')
@param.int('look', default=5, min=2, title='Pullback look-back (candles)')
@param.float('atr_buf', default=0.2, title='Stop buffer (ATR)')
@param.float('min_spread', default=0.15, title='Reject when fast and slow EMA are closer than (ATR)')
@param.float('min_room_r', default=1.0, title='Minimum room to the last opposing swing (R)')
@param.int('cooldown', default=5, title='Cooldown (candles)')
@param.float('cost_atr', default=0.1, title='Simulated cost (ATR): assumption, not the real spread')
@param.float('max_cost_r', default=0.25, title='Maximum cost as a share of risk')
@plot.line(id='ema_fast', title='EMA fast', color=color.ORANGE)
@plot.line(id='ema_mid', title='EMA medium', color=color.AQUA)
@plot.line(id='ema_slow', title='EMA slow', color=color.hex('#b58cff'))
${MARK}
class Main(MainContext):
    def __init__(self, fast_len, mid_len, slow_len, rsi_min, rsi_max, look, atr_buf, min_spread, min_room_r, cooldown, cost_atr, max_cost_r):
        self._htf_close, self._htf_ema = self.calc_on(Htf, time_frame=TimeFrame.from_str('5m'))

    def calc(self, fast_len, mid_len, slow_len, rsi_min, rsi_max, look, atr_buf, min_spread, min_room_r, cooldown, cost_atr, max_cost_r):
        f = Ema.new(self.close, fast_len)
        m = Ema.new(self.close, mid_len)
        s = Ema.new(self.close, slow_len)
        rsi = Rsi.new(self.close, 14)
        atr = Atr.new(14)
        low_n = Lowest.new(self.low, look + 1)
        high_n = Highest.new(self.high, look + 1)
        last_ph = Var[float].new(nan)
        last_pl = Var[float].new(nan)
        prev_l = Var[float].new(0.0)
        prev_s = Var[float].new(0.0)
        last_sig = Var[float].new(-1000.0)

        # confirmed swing high / low (3 candles each side; known 3 candles late)
        if self.high[3] > self.high[0] and self.high[3] > self.high[1] and self.high[3] > self.high[2] and self.high[3] > self.high[4] and self.high[3] > self.high[5] and self.high[3] > self.high[6]:
            last_ph.set(self.high[3])
        if self.low[3] < self.low[0] and self.low[3] < self.low[1] and self.low[3] < self.low[2] and self.low[3] < self.low[4] and self.low[3] < self.low[5] and self.low[3] < self.low[6]:
            last_pl.set(self.low[3])

        touched_l = False
        dipped_l = False
        touched_s = False
        dipped_s = False
        for k in range(1, look + 1):
            if self.low[k] <= m[k] + 0.1 * atr[k]:
                touched_l = True
            if self.close[k] <= f[k]:
                dipped_l = True
            if self.high[k] >= m[k] - 0.1 * atr[k]:
                touched_s = True
            if self.close[k] >= f[k]:
                dipped_s = True

        c = self.close[0]
        stop_l = low_n[0] - atr_buf * atr[0]
        stop_s = high_n[0] + atr_buf * atr[0]
        risk_l = c - stop_l
        risk_s = stop_s - c
        ph = last_ph.get()
        pl = last_pl.get()
        room_l = isnan(ph) or ph <= c or (ph - c) >= min_room_r * risk_l
        room_s = isnan(pl) or pl >= c or (c - pl) >= min_room_r * risk_s
        cost_l = risk_l > 0.0 and cost_atr * atr[0] <= max_cost_r * risk_l
        cost_s = risk_s > 0.0 and cost_atr * atr[0] <= max_cost_r * risk_s

        core_l = f[0] > m[0] and m[0] > s[0] and self._htf_close[0] > self._htf_ema[0] and touched_l and rsi[0] >= float(rsi_min) and rsi[0] <= float(rsi_max) and (f[0] - s[0]) >= min_spread * atr[0] and room_l and cost_l and c > self.open[0] and c > f[0] and dipped_l
        core_s = f[0] < m[0] and m[0] < s[0] and self._htf_close[0] < self._htf_ema[0] and touched_s and rsi[0] <= 100.0 - float(rsi_min) and rsi[0] >= 100.0 - float(rsi_max) and (s[0] - f[0]) >= min_spread * atr[0] and room_s and cost_s and c < self.open[0] and c < f[0] and dipped_s

        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and prev_l.get() == 0.0 and ok_gap
        sig_s = core_s and prev_s.get() == 0.0 and (not sig_l) and ok_gap
        prev_l.set(1.0 if core_l else 0.0)
        prev_s.set(1.0 if core_s else 0.0)
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        risk = risk_l if sig_l else risk_s
        sgn = 1.0 if sig_l else -1.0
        stop_out = (stop_l if sig_l else stop_s) if has else nan
        tp1 = c + sgn * risk if has else nan
        tp2 = c + sgn * 1.5 * risk if has else nan
        tp3 = c + sgn * 2.0 * risk if has else nan
        return f[0], m[0], s[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2, tp3
`;

export const INDIE_M103=HEAD('MP-M1-03','RSI & Stochastic Range Reversal','Use on a 1-minute chart. Only active while the 5-minute market is ranging.')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, sec_context, TimeFrame, Var
from indie.algorithms import Rsi, Atr, Bb, Sma, Stoch, Adx, Lowest, Highest


@sec_context
def Htf(self):
    # previous COMPLETED 5-minute candle: ADX(14)
    minus_di, adx, plus_di = Adx.new(14, 14)
    return adx[1]


@indicator('Blue Shark Market Pulse MP-M1-03 RSI & Stochastic Range Reversal', overlay_main_pane=True)
@param.int('rsi_low', default=30, title='RSI oversold')
@param.int('rsi_high', default=70, title='RSI overbought')
@param.int('stoch_os', default=20, title='Stochastic oversold (overbought = 100 - this)')
@param.float('adx_max', default=20.0, title='Maximum 5-minute ADX (ranging market)')
@param.int('look', default=4, min=2, title='Setup look-back (candles)')
@param.float('atr_buf', default=0.2, title='Stop buffer (ATR)')
@param.float('min_rr', default=1.0, title='Minimum reward to the middle band (R)')
@param.int('cooldown', default=5, title='Cooldown (candles)')
@param.float('cost_atr', default=0.1, title='Simulated cost (ATR): assumption, not the real spread')
@param.float('max_cost_r', default=0.25, title='Maximum cost as a share of risk')
@plot.line(id='bb_upper', title='BB upper', color=color.BLUE)
@plot.line(id='bb_mid', title='BB middle', color=color.GRAY)
@plot.line(id='bb_lower', title='BB lower', color=color.BLUE)
${MARK}
class Main(MainContext):
    def __init__(self, rsi_low, rsi_high, stoch_os, adx_max, look, atr_buf, min_rr, cooldown, cost_atr, max_cost_r):
        self._htf_adx = self.calc_on(Htf, time_frame=TimeFrame.from_str('5m'))

    def calc(self, rsi_low, rsi_high, stoch_os, adx_max, look, atr_buf, min_rr, cooldown, cost_atr, max_cost_r):
        lower, middle, upper = Bb.new(self.close, 20, 2.0)
        rsi = Rsi.new(self.close, 14)
        atr = Atr.new(14)
        raw = Stoch.new(self.close, self.low, self.high, 5)
        k = Sma.new(raw, 3)
        d = Sma.new(k, 3)
        k_low4 = Lowest.new(k, 4)
        k_high4 = Highest.new(k, 4)
        rsi_lo = Lowest.new(rsi, look + 1)
        rsi_hi = Highest.new(rsi, look + 1)
        low_n = Lowest.new(self.low, look + 1)
        high_n = Highest.new(self.high, look + 1)
        prev_l = Var[float].new(0.0)
        prev_s = Var[float].new(0.0)
        last_sig = Var[float].new(-1000.0)

        test_l = False
        test_s = False
        cross_l = False
        cross_s = False
        for j in range(0, look + 1):
            if self.low[j] <= lower[j]:
                test_l = True
            if self.high[j] >= upper[j]:
                test_s = True
            if k[j + 1] <= d[j + 1] and k[j] > d[j] and k_low4[j] <= float(stoch_os):
                cross_l = True
            if k[j + 1] >= d[j + 1] and k[j] < d[j] and k_high4[j] >= 100.0 - float(stoch_os):
                cross_s = True

        c = self.close[0]
        ranging = self._htf_adx[0] < adx_max
        stop_l = low_n[0] - atr_buf * atr[0]
        stop_s = high_n[0] + atr_buf * atr[0]
        risk_l = c - stop_l
        risk_s = stop_s - c
        ok_l = risk_l > 0.0 and (middle[0] - c) >= min_rr * risk_l and cost_atr * atr[0] <= max_cost_r * risk_l
        ok_s = risk_s > 0.0 and (c - middle[0]) >= min_rr * risk_s and cost_atr * atr[0] <= max_cost_r * risk_s
        core_l = ranging and test_l and rsi_lo[0] < float(rsi_low) and cross_l and ok_l and c > lower[0] and c > self.open[0] and c > self.close[1]
        core_s = ranging and test_s and rsi_hi[0] > float(rsi_high) and cross_s and ok_s and c < upper[0] and c < self.open[0] and c < self.close[1]

        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and prev_l.get() == 0.0 and ok_gap
        sig_s = core_s and prev_s.get() == 0.0 and (not sig_l) and ok_gap
        prev_l.set(1.0 if core_l else 0.0)
        prev_s.set(1.0 if core_s else 0.0)
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        # TP1 = middle band. TP2 / TP3 = opposite band when it lies beyond TP1, otherwise the middle band. Fixed at signal time.
        far_l = upper[0] > middle[0] + 0.25 * (middle[0] - c)
        far_s = lower[0] < middle[0] - 0.25 * (c - middle[0])
        tp2_l = upper[0] if far_l else middle[0]
        tp2_s = lower[0] if far_s else middle[0]
        stop_out = (stop_l if sig_l else stop_s) if has else nan
        tp1 = middle[0] if has else nan
        tp2 = (tp2_l if sig_l else tp2_s) if has else nan
        return upper[0], middle[0], lower[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2, tp2
`;

export const INDIE_M301=HEAD('MP-M3-01','EMA 9/20/50 Momentum','Use on a 3-minute chart.')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, sec_context, TimeFrame, Var
from indie.algorithms import Ema, Rsi, Atr, Macd, Adx, Lowest, Highest


@sec_context
def HtfM15(self):
    # previous COMPLETED 15-minute candle: close and EMA 50
    return self.close[1], Ema.new(self.close, 50)[1]


@sec_context
def HtfH1(self):
    # previous COMPLETED 1-hour candle: close, EMA 20, EMA 50 and ADX
    minus_di, adx, plus_di = Adx.new(14, 14)
    return self.close[1], Ema.new(self.close, 20)[1], Ema.new(self.close, 50)[1], adx[1]


@indicator('Blue Shark Market Pulse MP-M3-01 EMA 9/20/50 Momentum', overlay_main_pane=True)
@param.int('fast_len', default=9, min=2, title='Fast EMA')
@param.int('mid_len', default=20, min=2, title='Medium EMA')
@param.int('slow_len', default=50, min=2, title='Slow EMA')
@param.int('slope_look', default=5, title='Slow EMA slope look-back (candles)')
@param.int('rsi_bull', default=52, title='RSI above (long); short uses 100 - this')
@param.int('look', default=5, min=2, title='Pullback look-back (candles)')
@param.float('h1_adx_strong', default=25.0, title='H1 ADX that counts as a strong contradicting trend')
@param.float('stop_atr', default=1.2, title='Stop distance (ATR)')
@param.int('cooldown', default=3, title='Cooldown (candles)')
@param.float('cost_atr', default=0.1, title='Simulated cost (ATR): assumption, not the real spread')
@param.float('max_cost_r', default=0.25, title='Maximum cost as a share of risk')
@plot.line(id='ema_fast', title='EMA fast', color=color.ORANGE)
@plot.line(id='ema_mid', title='EMA medium', color=color.AQUA)
@plot.line(id='ema_slow', title='EMA slow', color=color.hex('#b58cff'))
${MARK}
class Main(MainContext):
    def __init__(self, fast_len, mid_len, slow_len, slope_look, rsi_bull, look, h1_adx_strong, stop_atr, cooldown, cost_atr, max_cost_r):
        self._m15_close, self._m15_ema = self.calc_on(HtfM15, time_frame=TimeFrame.from_str('15m'))
        self._h1_close, self._h1_e20, self._h1_e50, self._h1_adx = self.calc_on(HtfH1, time_frame=TimeFrame.from_str('1h'))

    def calc(self, fast_len, mid_len, slow_len, slope_look, rsi_bull, look, h1_adx_strong, stop_atr, cooldown, cost_atr, max_cost_r):
        f = Ema.new(self.close, fast_len)
        m = Ema.new(self.close, mid_len)
        s = Ema.new(self.close, slow_len)
        rsi = Rsi.new(self.close, 14)
        macd_line, macd_sig, macd_hist = Macd.new(self.close, 12, 26, 9)
        atr = Atr.new(14)
        prev_l = Var[float].new(0.0)
        prev_s = Var[float].new(0.0)
        last_sig = Var[float].new(-1000.0)

        pull_l = False
        dip_l = False
        pull_s = False
        dip_s = False
        for k in range(1, look + 1):
            if self.low[k] <= f[k]:
                pull_l = True
            if self.close[k] <= f[k]:
                dip_l = True
            if self.high[k] >= f[k]:
                pull_s = True
            if self.close[k] >= f[k]:
                dip_s = True

        c = self.close[0]
        h1_up = self._h1_e20[0] > self._h1_e50[0] and self._h1_close[0] > self._h1_e50[0]
        h1_down = self._h1_e20[0] < self._h1_e50[0] and self._h1_close[0] < self._h1_e50[0]
        h1_bad_l = h1_down and self._h1_adx[0] >= h1_adx_strong
        h1_bad_s = h1_up and self._h1_adx[0] >= h1_adx_strong
        risk = stop_atr * atr[0]
        cost_ok = risk > 0.0 and cost_atr * atr[0] <= max_cost_r * risk

        core_l = f[0] > m[0] and m[0] > s[0] and s[0] > s[slope_look] and pull_l and rsi[0] > float(rsi_bull) and macd_hist[0] > 0.0 and self._m15_close[0] > self._m15_ema[0] and (not h1_bad_l) and cost_ok and c > self.open[0] and c > f[0] and dip_l
        core_s = f[0] < m[0] and m[0] < s[0] and s[0] < s[slope_look] and pull_s and rsi[0] < 100.0 - float(rsi_bull) and macd_hist[0] < 0.0 and self._m15_close[0] < self._m15_ema[0] and (not h1_bad_s) and cost_ok and c < self.open[0] and c < f[0] and dip_s

        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and prev_l.get() == 0.0 and ok_gap
        sig_s = core_s and prev_s.get() == 0.0 and (not sig_l) and ok_gap
        prev_l.set(1.0 if core_l else 0.0)
        prev_s.set(1.0 if core_s else 0.0)
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        sgn = 1.0 if sig_l else -1.0
        stop_out = c - sgn * risk if has else nan
        tp1 = c + sgn * risk if has else nan
        tp2 = c + sgn * 2.0 * risk if has else nan
        tp3 = c + sgn * 3.0 * risk if has else nan
        return f[0], m[0], s[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2, tp3
`;

export const INDIE_M303=HEAD('MP-M3-03','Supertrend & ADX Momentum','Use on a 3-minute chart.')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, sec_context, TimeFrame, Var
from indie.algorithms import Ema, Atr, Adx, Supertrend


@sec_context
def HtfM15(self):
    # previous COMPLETED 15-minute candle: close, EMA 20 and EMA 50
    return self.close[1], Ema.new(self.close, 20)[1], Ema.new(self.close, 50)[1]


@indicator('Blue Shark Market Pulse MP-M3-03 Supertrend & ADX Momentum', overlay_main_pane=True)
@param.int('atr_len', default=10, min=2, title='Supertrend ATR length')
@param.float('factor', default=3.0, title='Supertrend multiplier')
@param.int('adx_len', default=14, min=2, title='ADX / DI length')
@param.float('adx_min', default=25.0, title='Minimum ADX')
@param.int('ema_len', default=50, min=2, title='EMA length')
@param.float('max_risk_atr', default=4.0, title='Reject when the Supertrend stop is farther than (ATR)')
@param.int('cooldown', default=3, title='Cooldown (candles)')
@param.float('cost_atr', default=0.1, title='Simulated cost (ATR): assumption, not the real spread')
@param.float('max_cost_r', default=0.25, title='Maximum cost as a share of risk')
@plot.line(id='supertrend', title='Supertrend', color=color.AQUA, line_width=2)
@plot.line(id='ema', title='EMA', color=color.ORANGE)
@plot.marker(title='Buy setup', style=plot.marker_style.LABEL, position=plot.marker_position.BELOW, color=color.GREEN)
@plot.marker(title='Sell setup', style=plot.marker_style.LABEL, position=plot.marker_position.ABOVE, color=color.RED)
@plot.line(id='stop', title='Stop = Supertrend band (signal candle only)', color=color.RED)
@plot.line(id='tp1', title='TP1 1.5R (signal candle only)', color=color.GREEN)
@plot.line(id='tp2', title='TP2 2R (signal candle only)', color=color.GREEN)
class Main(MainContext):
    def __init__(self, atr_len, factor, adx_len, adx_min, ema_len, max_risk_atr, cooldown, cost_atr, max_cost_r):
        self._m15_close, self._m15_e20, self._m15_e50 = self.calc_on(HtfM15, time_frame=TimeFrame.from_str('15m'))

    def calc(self, atr_len, factor, adx_len, adx_min, ema_len, max_risk_atr, cooldown, cost_atr, max_cost_r):
        st, st_dir = Supertrend.new(factor, atr_len, 'RMA')
        minus_di, adx, plus_di = Adx.new(adx_len, adx_len)
        e = Ema.new(self.close, ema_len)
        atr = Atr.new(14)
        last_sig = Var[float].new(-1000.0)

        c = self.close[0]
        # direction is read from price versus the band (the band is below price in an uptrend), so it does not depend on the direction sign convention
        up_now = c > st[0]
        up_prev = self.close[1] > st[1]
        flip_up = up_now and (not up_prev)
        flip_down = (not up_now) and up_prev
        m15_up = self._m15_e20[0] > self._m15_e50[0] and self._m15_close[0] > self._m15_e50[0]
        m15_down = self._m15_e20[0] < self._m15_e50[0] and self._m15_close[0] < self._m15_e50[0]
        risk_l = c - st[0]
        risk_s = st[0] - c
        ok_l = risk_l > 0.0 and risk_l <= max_risk_atr * atr[0] and cost_atr * atr[0] <= max_cost_r * risk_l
        ok_s = risk_s > 0.0 and risk_s <= max_risk_atr * atr[0] and cost_atr * atr[0] <= max_cost_r * risk_s
        core_l = flip_up and c > e[0] and adx[0] >= adx_min and plus_di[0] > minus_di[0] and (not m15_down) and ok_l
        core_s = flip_down and c < e[0] and adx[0] >= adx_min and minus_di[0] > plus_di[0] and (not m15_up) and ok_s

        ok_gap = float(self.bar_index) - last_sig.get() > float(cooldown)
        sig_l = core_l and ok_gap
        sig_s = core_s and ok_gap
        if sig_l or sig_s:
            last_sig.set(float(self.bar_index))

        has = sig_l or sig_s
        risk = risk_l if sig_l else risk_s
        sgn = 1.0 if sig_l else -1.0
        stop_out = st[0] if has else nan
        tp1 = c + sgn * 1.5 * risk if has else nan
        tp2 = c + sgn * 2.0 * risk if has else nan
        # the initial stop is the confirmed band and is never widened. Optional exit idea: the Supertrend flips back.
        return st[0], e[0], plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), stop_out, tp1, tp2
`;

export const INDIE_M304=HEAD('MP-M3-04','Bollinger & Keltner Volatility Squeeze','Use on a 3-minute chart.')+`
from math import nan
from indie import indicator, param, plot, color, MainContext, Var
from indie.algorithms import Ema, Rsi, Atr, Bb, Sma


@indicator('Blue Shark Market Pulse MP-M3-04 Bollinger & Keltner Volatility Squeeze', overlay_main_pane=True)
@param.int('min_sq', default=3, min=2, title='Minimum consecutive squeeze candles')
@param.int('break_win', default=3, min=1, title='Breakout window after the squeeze ends (candles)')
@param.int('rsi_bull', default=55, title='RSI above (long); short uses 100 - this')
@param.int('ema_len', default=50, min=2, title='EMA length')
@param.bool('use_vol', default=True, title='Require volume above its 20-candle average')
@param.float('atr_buf', default=0.25, title='Stop buffer (ATR)')
@param.float('cost_atr', default=0.1, title='Simulated cost (ATR): assumption, not the real spread')
@param.float('max_cost_r', default=0.25, title='Maximum cost as a share of risk')
@plot.line(id='bb_upper', title='BB upper', color=color.BLUE)
@plot.line(id='bb_lower', title='BB lower', color=color.BLUE)
@plot.line(id='kc_upper', title='Keltner upper', color=color.ORANGE)
@plot.line(id='kc_lower', title='Keltner lower', color=color.ORANGE)
@plot.marker(title='Bullish breakout confirmed', style=plot.marker_style.LABEL, position=plot.marker_position.BELOW, color=color.GREEN)
@plot.marker(title='Bearish breakout confirmed', style=plot.marker_style.LABEL, position=plot.marker_position.ABOVE, color=color.RED)
@plot.marker(title='False breakout', style=plot.marker_style.CROSS, position=plot.marker_position.ABOVE, color=color.GRAY)
@plot.marker(title='Squeeze became active', style=plot.marker_style.CIRCLE, position=plot.marker_position.BELOW, color=color.ORANGE)
@plot.line(id='stop', title='Stop (signal candle only)', color=color.RED)
@plot.line(id='tp1', title='TP1 1R (signal candle only)', color=color.GREEN)
@plot.line(id='tp2', title='TP2 2R (signal candle only)', color=color.GREEN)
@plot.line(id='tp3', title='TP3 3R (signal candle only)', color=color.GREEN)
def Main(self, min_sq, break_win, rsi_bull, ema_len, use_vol, atr_buf, cost_atr, max_cost_r):
    lower, middle, upper = Bb.new(self.close, 20, 2.0)
    kc_mid = Ema.new(self.close, 20)
    kc_atr = Atr.new(20)
    kc_upper = kc_mid[0] + 1.5 * kc_atr[0]
    kc_lower = kc_mid[0] - 1.5 * kc_atr[0]
    rsi = Rsi.new(self.close, 14)
    e = Ema.new(self.close, ema_len)
    atr = Atr.new(14)
    vol_avg = Sma.new(self.volume, 20)
    run = Var[float].new(0.0)
    c_hi = Var[float].new(nan)
    c_lo = Var[float].new(nan)
    rel_bar = Var[float].new(-1000.0)
    hi_r = Var[float].new(nan)
    lo_r = Var[float].new(nan)
    used = Var[float].new(1.0)
    prev_run = run.get()

    c = self.close[0]
    sq = upper[0] < kc_upper and lower[0] > kc_lower
    if sq:
        run.set(prev_run + 1.0)
        if prev_run == 0.0:
            c_hi.set(self.high[0])
            c_lo.set(self.low[0])
        else:
            c_hi.set(self.high[0] if self.high[0] > c_hi.get() else c_hi.get())
            c_lo.set(self.low[0] if self.low[0] < c_lo.get() else c_lo.get())
    else:
        run.set(0.0)
        # the squeeze just ended after at least min_sq candles: remember the consolidation range
        if prev_run >= float(min_sq):
            rel_bar.set(float(self.bar_index))
            hi_r.set(c_hi.get())
            lo_r.set(c_lo.get())
            used.set(0.0)

    in_win = (not sq) and used.get() == 0.0 and float(self.bar_index) - rel_bar.get() <= float(break_win)
    up_break = in_win and c > hi_r.get()
    dn_break = in_win and c < lo_r.get()
    bw_now = (upper[0] - lower[0]) / middle[0]
    bw_prev = (upper[1] - lower[1]) / middle[1]
    vol_ok = (not use_vol) or self.volume[0] > vol_avg[1]
    good_l = up_break and bw_now > bw_prev and rsi[0] > float(rsi_bull) and c > e[0] and vol_ok
    good_s = dn_break and bw_now > bw_prev and rsi[0] < 100.0 - float(rsi_bull) and c < e[0] and vol_ok
    stop_l = lo_r.get() - atr_buf * atr[0]
    stop_s = hi_r.get() + atr_buf * atr[0]
    risk_l = c - stop_l
    risk_s = stop_s - c
    sig_l = good_l and risk_l > 0.0 and cost_atr * atr[0] <= max_cost_r * risk_l
    sig_s = good_s and risk_s > 0.0 and cost_atr * atr[0] <= max_cost_r * risk_s
    false_break = (up_break or dn_break) and (not (sig_l or sig_s))
    if up_break or dn_break:
        used.set(1.0)   # only the first close beyond the consolidation counts

    has = sig_l or sig_s
    risk = risk_l if sig_l else risk_s
    sgn = 1.0 if sig_l else -1.0
    stop_out = (stop_l if sig_l else stop_s) if has else nan
    tp1 = c + sgn * risk if has else nan
    tp2 = c + sgn * 2.0 * risk if has else nan
    tp3 = c + sgn * 3.0 * risk if has else nan
    active_now = sq and run.get() == float(min_sq)
    return upper[0], lower[0], kc_upper, kc_lower, plot.Marker(self.low[0] if sig_l else nan, text='Buy'), plot.Marker(self.high[0] if sig_s else nan, text='Sell'), plot.Marker(self.high[0] if false_break else nan, text='False'), plot.Marker(self.low[0] if active_now else nan, text='Squeeze'), stop_out, tp1, tp2, tp3
`;
