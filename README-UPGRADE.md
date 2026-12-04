# MarketPulse — live release intelligence

Patch base: `eabd23f9dc54d6ef8bc59a2df4d7fe38df5acf3f` (gold-marketpulse/main).

## Setup

1. From a clean checkout, create a feature branch and apply `marketpulse-live-release.patch` using `git apply --check` then `git apply`.
2. Run `npm ci`, `npm test`, `npm run build` and `npm run dev`.
3. Optionally set `TRADING_ECONOMICS_API_KEY` in `.env.local` or the deployment's server-only environment. Use an API subscription that permits the requested US calendar endpoint and display rights. The original official/manual calendar remains the fallback. No values are synthesized. See https://docs.tradingeconomics.com/economic_calendar/country/ and https://docs.tradingeconomics.com/economic_calendar/schema/.
4. Open the Overview or Calendar tab. The new panel polls every 15 seconds while visible; the structured upstream feed is cached for at least 60 seconds per server process. The current provider timestamp, not receipt time, defines a spot sample. `LOCAL_JSON_WRITE=true` enables local single-process persistence; memory storage is volatile on serverless deployments. Keep runtime samples out of Git.

## Behavior and limits

- Separate provider IDs prevent same-day release variants being collapsed. Actual, consensus forecast, previous and original prior value are preserved. No forecast before a release is used to predict direction. A scheduled time passing does not prove publication. Unknown, estimated, stale and conflicting releases are explicitly marked. The rules are heuristic macro tendencies, not validated trade signals.
- The 1/5/15/30/60-minute reaction uses the last XAU/USD spot quote within 90 seconds before the scheduled release and the first same-source quote within 90 seconds after the target. No backfill or PAXG substitution. This is association, not causal attribution. The current gold spot provider updates roughly once per minute; exact tick reactions cannot be inferred. Missing data remains unavailable.
- Technical context uses the existing gold-token proxy candle engine; it is not a direct XAU/USD candle feed.
- No background worker, persistence across serverless instances, new index/DXY/yield feed, streaming feed, or automatic trade execution added. Those require separate provider/infrastructure configuration and testing. Existing order flow, strategies, calendar, admin and alert behavior are retained except that reminder alerts now require fresh precisely timed upcoming events and include a 60-minute option.
- Before production release, test with a licensed provider key, confirm the provider timestamp semantics and quota, review API security and redistribution rights, and configure durable storage and independent monitoring if desired.
