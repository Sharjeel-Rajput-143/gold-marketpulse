# MarketPulse system design
Reference: Om Bharatiya, AI System Design Guide, pinned revision 10bdeb25e7e461247d25634f2cc4a0800ae368f6.
- [Reliability patterns](https://github.com/ombharatiya/ai-system-design-guide/blob/10bdeb25e7e461247d25634f2cc4a0800ae368f6/13-reliability-and-safety/03-reliability-patterns.md)
- [Guardrails](https://github.com/ombharatiya/ai-system-design-guide/blob/10bdeb25e7e461247d25634f2cc4a0800ae368f6/13-reliability-and-safety/01-guardrails.md)
- [Observability](https://github.com/ombharatiya/ai-system-design-guide/blob/10bdeb25e7e461247d25634f2cc4a0800ae368f6/14-evaluation-and-observability/02-observability.md)
- [Eval-gated CI/CD](https://github.com/ombharatiya/ai-system-design-guide/blob/10bdeb25e7e461247d25634f2cc4a0800ae368f6/16-case-studies/18-eval-gated-cicd.md)

## Architecture
Official calendars, public reference prices and RSS -> existing ingestion/cache -> validated closed candles, fresh timestamped spot and verified calendar context -> versioned deterministic direction engine -> prospective outcome tracking -> compact UI and structured diagnostic event. The current engine is not an LLM or a trained forecasting model. The guide's production patterns are adapted to this deterministic system rather than importing unnecessary AI infrastructure.

## Implemented in this change
- Input guardrails: reject invalid/future/old spot, missing/invalid completed candle times, unknown volatility, mismatched breakout source/time and invalid range values. Calendar snapshot age gates coverage. Fail closed to WAIT.
- Instance-local single-flight computation; history write failure does not destroy the outlook response. History failure is shown explicitly.
- Version v2 isolates revised rules from previous evaluation records. Prior records retained subject to bounded history.
- Structured diagnostics report engine version, elapsed time, decision reason, feed availability and storage mode. No private content or credentials.
- Fixed deterministic regression cases for invalid inputs, bullish/bearish symmetry, version isolation and same-sample naive baselines. These test correctness of rules, NOT predictive accuracy.
- Baseline metrics compare always-up/always-down on the same recorded directional calls with observed outcomes. They do not constitute an independent out-of-sample test or measure profitability.

## Production acceptance and remaining work
Run npm ci, npm test and npm run build on each PR; protect main with required passing checks. Do not deploy an engine version that regresses tested guardrails. Before making a performance claim, use durable shared storage, an independent scheduled sampler, genuine XAU/USD candles, representative time-ordered data, rolling-origin development validation and a frozen holdout. Measure accuracy, call coverage, missing outcomes, baseline comparison and uncertainty by session/regime. Define alert thresholds after collecting sufficient representative data. No 80–90% accuracy claim without evidence. No autonomous trading or paid model dependency. Current serverless history is per instance and can reset; no distributed tracing or uptime guarantee. Browser validation and full build remain necessary.
