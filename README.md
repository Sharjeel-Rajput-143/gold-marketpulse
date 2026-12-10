# Blue Shark Market Pulse

Decision-support dashboard for **BTC/USD** and **XAU/USD**: collects market data, official economic calendars and financial news from approved free sources, scores headlines separately for BTC and Gold with a transparent rule engine, and shows rule-based technical signals on several timeframes. **Not financial advice, not a validated forecasting model, no trade execution.**

## Run locally

```bash
npm install
cp .env.example .env.local        # then set ADMIN_TOKEN (>= 20 chars): openssl rand -hex 32
npm run dev                       # http://localhost:3000 (Next picks another port if busy)
npm test                          # 53 unit tests
npm run build
```

`npm run dev` and `npm start` listen on this computer only (127.0.0.1). To expose the app to your network deliberately, set `BIND_HOST=0.0.0.0`. Running `next start` directly bypasses this.

- `LOCAL_JSON_WRITE=true` (local only) persists runtime data to `data/*.json` (atomic writes, single process).
- `HTTP_USER_AGENT` (optional) identifies your deployment to providers; the SEC asks for contact details. Never commit real contact info.
- `FRED_API_KEY` (optional, free) enables FRED release dates (CPI, PPI, jobs, retail, JOLTS…). Without it, FRED shows **needs-key** and is not counted as a failure.

## About Exness

The platform supports trading decisions on **Exness** (BTCUSD, XAUUSD), but Exness has no free public price or candle API (its quotes live inside MetaTrader or your account). Everything here is therefore public **reference data**: BTC from BTC/USDT, gold from Gold API spot, signal candles from BTC/USDT and PAXG (a gold token that trades about 1 % away from XAU spot). Prices and signals can differ from your Exness chart by spread and feed differences; use them for direction and context, not for entry prices. Exact Exness candles would require bridging a MetaTrader 5 terminal (not built).

## Strategies module (`/strategies`, `/admin/strategies`)

A multi-strategy scanner for BTC and Gold across M1, M3, M5, M15, M30, H1, H4, D1, W1. It evaluates **completed candles only**, never repaints (tested: later candles never change earlier signals), and produces hypothetical entry/SL/TP levels with green/red zones on a Lightweight Charts chart. Nothing here places or modifies broker orders.

**Implemented and tested:** candle data layer (Binance, Kraken fallback; forming candle excluded; staleness check), shared indicators (EMA, RSI, MACD, ATR, ADX, Bollinger, Donchian, Supertrend, VWAP, swings), strategy lifecycle, regime classifier, multi-timeframe heatmap, family-based consensus with configurable weights, news-risk and stale-data filters, forward-testing of paper signals (TP and SL in one candle counts as a loss; win rate withheld until 30 closed trades), per-category alert sounds with duplicate prevention, strategy admin (enable/disable, validated parameters, weights, version history).

**Strategies running (rules taken from the spec, not yet verified against the original scripts):** EX-01 EMA 9/21, EX-03 G15 Gold opening range (09:30 New York, DST-aware), EX-04 G16 momentum, EX-05 G19 v2 trend + false breakout, TV-01 BTC EMA 9/20 two-bar confirm, TV-02 BTC EMA 9/20 + 200 + ATR, RS-01 EMA 20/50/200 alignment, RS-02 RSI + MACD, RS-03 Supertrend + ADX, RS-04 Donchian breakout.

**Important caveats**
- **No original Indie/Pine source exists in this project**, so no strategy can claim parity with your Exness/TradingView scripts. Each is a proposed implementation of the rules in the specification, labelled as such. Parameters the spec does not state (RSI/ATR periods, stop multiples, "strong candle" and "false breakout" definitions) are assumptions, listed in each strategy's source note.
- **Listed but not runnable:** EX-06, EX-07, EX-09, EX-10 (Gann), TV-03, TV-04 need the original script (the app refuses to enable them); TV-05 is archive-only; EX-08, EX-11, RS-05 … RS-10 are not built yet. EX-02 (TP/SL zones) is built into every chart.
- **Instruments are not Exness symbols.** BTC uses BTC/USDT spot; Gold uses **PAXG, a gold token, not XAU/USD spot** (about 1 % away, trades 24/7). Session-based Gold strategies are approximations. The interface says so.
- **USD price basis.** Candles come from Binance (BTC/USDT, PAXG/USDT), which sit slightly away from USD prices (measured on 2026-12-01: BTC/USDT about +0.1% above Kraken BTC/USD, PAXG about -0.15% below XAU/USD spot). The site measures that ratio from two live tickers fetched together (Kraken BTC/USD, or the gold spot feed) and multiplies the candles by it, so entry, stop and target levels line up with the price card. A constant ratio does not change any signal, percentage or R multiple. It is skipped when the ratio is implausible (beyond ±1.5%) or when the gold spot feed is stale (spot is frozen at the weekend while PAXG keeps trading), and the card's data source then says "not adjusted". It is an approximation: older candles use today's ratio, and it is still not the Exness quote or spread. Live BTC price now comes from the USD market (Kraken), with the 24h % from Binance.
- **Nothing is backtested or shown to be profitable.** Backtesting is not built; forward-testing only records signals when someone loads the page (late discoveries are flagged "recorded late"). Signal strength is the share of a strategy's own conditions met, and the consensus score is an unvalidated evidence score, not a probability.
- Paper history lives in `data/strategies-signals.json` locally and in server memory on Vercel (lost on restart, not shared).

## M1, M3 and weekly strategies (Blue Shark Market Pulse)

Twelve additional strategies sit beside the Exness / TradingView / research ones (none was removed): `MP-M1-01…04` (EMA pullback, VWAP reclaim, RSI+Stochastic range reversal, micro liquidity sweep), `MP-M3-01…04` (EMA momentum, 3-minute opening-range breakout, Supertrend+ADX, Bollinger/Keltner squeeze) and `MP-W1-01…04` (30-week stage analysis, weekly EMA 10/20/40, weekly Donchian breakout, weekly time-series momentum). Code: `lib/strategies/mp.ts`, `lib/strategies/weekly.ts`.

- **Not validated.** Every rule and threshold is an experimental, configurable proposal from the specification. Nothing is backtested into a conclusion and none is presented as profitable.
- **Data.** Binance public candles (native 1m, 3m, 1w) with a Kraken fallback. If native M3 or W1 candles are missing they are *built* from completed M1 / D1 candles (`lib/strategies/aggregate.ts`): aligned buckets only, never rolling, and an incomplete bucket is dropped. BTC is **BTC/USDT**, not Exness BTC/USD. Gold is **PAXG/USDT**, a gold-backed token, **not XAU/USD spot or an Exness CFD**; this is shown on every Gold M1/M3 card. No bid/ask feed exists, so the spread is unknown: a simulated cost (fraction of ATR) is a labelled research assumption.
- **VWAP** needs real traded volume and switches itself off without it. For Gold the volume is PAXG exchange volume, not XAU/USD volume.
- **Time zones.** The opening range uses IANA zones (Europe/London 08:00, America/New_York 09:30), handles daylight saving, skips weekends, and shows all times in Pakistan time.
- **News windows** (experimental): M1 15 min before / 10 after a high-impact release, M3 15/15, M5 15/15, M15 30/15, weekly informational only. Inside a window the strategy keeps monitoring but its setups are marked "Blocked by risk filter".
- **Layers.** Separate bias for Scalping (M1/M3/M5), Intraday (M15/M30/H1), Swing (H4/D1) and Strategic (W1), never averaged. These strategies are not part of the single H4/D1-based consensus. A weekly outlook for both assets appears on the W1 tab.
- **Alerts** include potential setup, sweep, squeeze, opening-range breakout / false breakout, TP/SL, news-risk blocks and weekly stage / regime / breakout / momentum changes, de-duplicated per candle, per-strategy mute, quiet hours (Pakistan time; alerts are listed but silent). Alerts watch every timeframe of the open asset (and the other asset every minute) while a page is open.
- **Backtests** (`/api/strategies/backtest`, "Run backtest" on each card) replay the loaded candles (≈1000 M1, ≈500 other) with the same non-repainting engine, a simulated cost, in-sample / out-of-sample split and splits by direction, session and regime. Win rates stay hidden below 30 closed trades. Fixed-target and trailing-exit variants (Supertrend flip, Donchian exit channel) are separate. `/admin/strategies` adds a data-availability check, an M1-vs-M3 comparison for the one methodologically similar pair, and a signal export.
- **Not built:** long-history archives for deep backtests (Binance data dumps), a separate `/strategies/[id]` page (details are inline on each card), per-file configuration under `data/strategies/*`, the optional volume confirmation for Stage Analysis, news-condition and false-breakout-rate splits in backtests, and commissions / slippage modelling. Entry is the confirmation close; a real fill would be the next executable price.


## Chart scripts: locked, paid access (`/scripts`, admin: `/admin/scripts`)

The TradingView (Pine v6) and Exness (Indie) scripts are locked. A visitor sends a request (name, a contact the admin can reach, the scripts wanted) and gets an **order ID and a private access code, shown once**. They pay the admin **$10 per script** by the method the admin writes in the payment instructions. The admin confirms the payment **by hand**, then approves, and only then do the two separate copy buttons appear for the released scripts.

- **No payment processor.** Nothing here takes or verifies money. The server refuses to approve an order unless the admin explicitly confirms "payment received".
- **The code is protected on the server.** The page only knows script names and summaries. The source is returned by `POST /api/scripts/code` for an order that is approved, paid and granted that script, and by nothing else (checked: the production client bundles contain none of it). Only a hash of the access code is stored; failed attempts are rate-limited.
- **Admin** (`/admin/scripts`, admin token): edit payment instructions, see every request with its contact, approve (all or some of the requested scripts), decline, withdraw access, or issue a new access code if a customer loses theirs.
- **Storage.** Orders (which include contact details) live in `data/script-orders.json`, git-ignored, and persist only with `LOCAL_JSON_WRITE=true` on a machine with a disk. On Vercel-style in-memory storage a restart erases them; the admin page warns about this. Move storage to a database before relying on it. Price override: `SCRIPT_PRICE_USD` (default 10).
- **Not built:** emailing the customer, online payment, refunds, invoices, customer accounts. Customers keep their access through the order ID and code (saved in their browser).

## Order flow (`/orderflow`)

A page for **where resting orders sit and who has been hitting the market**, built from public Binance spot data (one order-book snapshot of up to 5,000 levels per side, the last hour of 1-minute candles with taker-side volume, and the latest 1,000 trades), cached 5 seconds. It shows a resting-order ladder, depth imbalance at ±0.1% to ±2%, the largest walls (price bands holding at least 3× the typical size), buy-minus-sell volume per minute with a cumulative total, the largest recent prints, and an absorption flag.

- **Original implementation.** The idea of order-flow analysis is common; the code, wording and layout are this project's own. No content, data or assets were copied from any other site.
- **Limits, stated on the page:** it is the Binance book, not the Exness book. It is a snapshot, not recorded, so there is **no history heatmap, no pulled-wall/spoofing detection and no iceberg detection** (those need the book recorded continuously). Gold is the PAXG token with a thin book, not XAU/USD. A wall is where size rests now, not where price will react. The absorption flag is a heuristic over the last 5 candles and can appear by chance.
- API: `GET /api/orderflow?asset=BTC|GOLD`. Logic and tests: `lib/orderflow.ts`, `tests/orderflow.test.mjs`.

## Pages

| Route | Status |
|---|---|
| `/` | Dashboard: top/latest news (30 s refresh), BTC/Gold quotes, multi-timeframe technical signals, calendar with live PKT countdowns, alerts, news table |
| `/admin` | Overview: storage mode, totals, provider health |
| `/admin/sources` | Enable/disable, interval, priority, test, manual sync, add/delete RSS or GDELT sources |
| `/admin/events` | Manual verified calendar events: add/edit/delete, JSON import/export |
| `/admin/rules` | Edit sentiment rules/weights, reprocess stored news |
| `/admin/logs` | Provider failures, recoveries, admin actions |
| `/strategies` | Strategy scanner: heatmap, consensus, strategy cards, charts, filters, alerts |
| `/admin/strategies` | Enable/disable, validated parameters, consensus weights, version history |
| `/news` `/calendar` `/markets` `/predictions` `/backtesting` `/notifications` `/settings` | **Not built yet** (see Remaining work) |

Admin access: open `/admin`, enter `ADMIN_TOKEN`. It is kept in `sessionStorage` for the tab and sent as a Bearer header to `/api/admin/*`, which are protected server-side (timing-safe compare, 120 req/min per client, lockout after 10 failed attempts per 15 min). This is a single-owner gate, **not** multi-user authentication; add real auth before a public launch.

## Data providers

**Working (verified live from this machine, 2026-12-01):**

| Provider | Used for | Notes |
|---|---|---|
| Federal Reserve RSS (press, monetary, speeches) | News | official |
| Federal Reserve FOMC calendar page | FOMC decisions + minutes dates | parsed from HTML; times are 14:00 ET converted to UTC; a Fed layout change would break parsing (fixture-tested) |
| BEA release schedule page | GDP, PCE dates and 8:30 ET times | parsed from HTML; lists upcoming releases only |
| SEC press releases RSS | Regulation / ETF news | set `HTTP_USER_AGENT` per SEC guidance |
| CoinDesk, Cointelegraph RSS | Crypto news | |
| Google News RSS (gold, bitcoin, macro) | Discovery | review Google terms before commercial use |
| CoinGecko `simple/price` | BTC price + 24 h change | free tier rate-limited |
| Gold API `price/XAU` | Gold spot price (XAU/USD) | provider refreshes about once a minute |
| Binance `ticker/24hr` (Kraken fallback) | **Live** BTC/USD price every ~5 s via `/api/prices`, 24 h change | cached 3 s server-side |
| Binance public market data (Kraken fallback) | Candles for technical signals | **Gold uses PAXG (gold-backed token) as a proxy**, not interbank XAU/USD |

**Configured but not fully working / untested:**

| Provider | State |
|---|---|
| GDELT | Reachable but slow and rate-limited (1 req/5 s); timed out once at 10 s, timeout raised to 25 s. Backoff protects it. Needs more observation. |
| FRED release dates | Implemented and parser-tested with sample JSON; **never run live** (no key available). Provides dates only, not clock times. |

**Unavailable / restricted (not used):**

| Provider | Reason |
|---|---|
| BLS website, `bls.ics`, RSS | HTTP 403 for automated clients. Not retried and no User-Agent tricks. BLS CPI/PPI/NFP dates come via FRED (needs key) or manual verified records. BLS public API (observations) is reachable but **not integrated yet**. |
| US Treasury | The RSS URLs tried returned 404; no verified feed found yet. |
| TradingView, Investing.com, Forex Factory, Reuters, Bloomberg | Not integrated (no compliant free integration). |

## Architecture

- `lib/storage` – `Store` interface (`read/write/update`) with a JSON implementation: atomic temp-file + rename, per-collection serialized updates, retention caps. On Vercel (or without `LOCAL_JSON_WRITE`) it runs in **memory mode** (seed files read-only; writes are per-instance and lost on cold start). Swap the implementation to move to Postgres/Supabase.
- `lib/security` – SSRF protection (`https` only, default port, no credentials/IP literals/internal hostnames, every resolved IP must be public, redirects re-validated, size/time caps), rate limiting, admin auth.
- `lib/sources.ts`, `data/sources.json` – source registry (enable, interval, priority). Built-ins are locked to their URL/parser; admins can add only RSS/Atom and GDELT sources.
- `lib/health.ts` – per-provider health, exponential backoff (cap 1 h), **403/401 = blocked, retried only every 6 h**, stale detection.
- `lib/sync.ts` – shared, deduplicated sync: one upstream request per source per interval regardless of visitor count; last good data is kept and flagged stale on failure.
- `lib/news.ts` – normalization (plain text only, https/http links only), duplicate detection (same URL; token-similarity clusters across outlets, best-priority source is primary).
- `lib/analysis.ts`, `data/analysis-rules.json` – rule engine: per-asset effects (e.g. war → Gold bullish, BTC neutral), negation ignored, hedges half weight, explanation string per headline. Aggregate signal counts each story cluster once and needs ≥ 2 independent items.
- `lib/calendar.ts` – event classification, Fed/BEA/FRED parsers, multi-provider merge (verification rank, datetime beats date-only, null values filled from other sources, never invented), manual events.
- `lib/indicators.ts`, `lib/market.ts` – EMA/RSI/MACD per timeframe (5m, 15m, 30m, 1h, 4h, 1d), cached per timeframe (30 s for 5m up to 10 min for 1d).

Timestamps are stored in UTC; the UI shows PKT.

## Deploy on Vercel

1. Push to your own GitHub repo, import into Vercel (Next.js).
2. Set `ADMIN_TOKEN` (server-only), `LOCAL_JSON_WRITE=false`, optionally `HTTP_USER_AGENT`, `FRED_API_KEY`.
3. Expect: no persistent runtime files (memory mode), admin edits do not survive cold starts or sync across instances, no cron/background jobs (sync runs when the site is requested), in-memory rate limits are per instance. For public use add shared storage and distributed rate limiting. Vercel Hobby is non-commercial.

The production build passes (`npm run build`); **a real Vercel deployment has not been tested.**

## Test status

`npm test` → 53 tests passing: rule engine, news normalization/dedup/clustering, calendar parsers against saved real HTML from the Fed and BEA, FRED parser (sample JSON), event merge/stale/status, manual-event validation, health/backoff, SSRF/IP checks, admin auth and rate limit, storage atomicity and concurrency, source validation, RSS/Atom/GDELT parsing, indicators.
Manually verified against the running app: all providers' sync, admin 401s, SSRF rejections via the API, source test endpoint, manual event merge and delete, all pages return 200.
**Not verified:** visual/browser rendering of the new UI, audio, desktop notifications, any real Vercel deploy, FRED live, GDELT stability, behavior over a full day of polling.

## Known limitations

- Forecast/actual/previous values are **null for all official-source events** (none of the free sources used provide consensus). They only appear if added manually. Pre-release scenarios and actual-vs-forecast analysis therefore cannot work yet.
- Sentiment is keyword/rule based; it will miss nuance and be wrong sometimes. Strength is an evidence score, **not a probability or win rate**. Nothing here is backtested.
- Many calendar types (CPI, PPI, NFP, claims, retail, JOLTS, ISM, ADP) currently depend on a FRED key or manual entry; ISM and ADP are not on FRED at all.
- Monitoring happens only while the site is requested/open; inactive tabs may be throttled and alerts stop when it closes.
- Rate limiting and caches are per server instance.

## Remaining work (not done, per the requirements)

1. Phase 2: notification center (bell, unread, history, per-category sounds, volume, reminders at 60/30/15/5/1 min, preferences), interactive charts (Lightweight Charts) with event markers, separate pages (`/news`, `/calendar`, `/markets`, `/settings`), EMA200/ATR/support-resistance/volume indicators.
2. Phase 3: prediction objects (timeframes 5m–24h, supporting/contradicting factors, confirmation/invalidation, status lifecycle, expiry, insufficient-data state), pre-release scenarios, actual-vs-forecast logic, DXY/yield inputs, BLS API integration.
3. Phase 4: persist predictions and outcomes, forward-testing, backtesting module and accuracy reports.
4. Phase 5: remaining admin items (notification thresholds, prediction review, API usage counters beyond rate-limit headers), stronger auth, shared storage, optional Ollama/FinBERT integration, Treasury source, real Vercel verification.
