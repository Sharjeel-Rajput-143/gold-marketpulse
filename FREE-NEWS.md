# Free-first economic news

No Trading Economics subscription is necessary for the shared calendar. Built-in BLS and BOJ calendars use no API key. BLS iCalendar is preferred, with a current/next month official HTML fallback. BOJ schedule times are converted from Tokyo local time; undecided/approximate times remain date-only. Fed, BEA and the existing optional FRED feed remain enabled. The official sources do not supply consensus forecasts. Keep actual/forecast/previous null unless verified for the correct release and unit; use existing admin manual entries for verified values.

Source references:
- https://www.bls.gov/help/hlpiCAL.htm
- https://www.bls.gov/developers/
- https://www.boj.or.jp/en/about/calendar/
- https://www.stats.gov.cn/english/PressRelease/ReleaseCalendar/
- https://www.rba.gov.au/schedules-events/calendar/
- https://fred.stlouisfed.org/docs/api/fred/

Only BLS and BOJ are newly automated in this PR. China and Australia are official reference links, not automatic ingestion. The BLS basic API provides published historical observations, not consensus forecasts or guaranteed first-print latency. Do not attach a revised historical observation to an unrelated scheduled release. If local persisted sources predate this upgrade, add the new built-in entries from data/sources.json while retaining existing custom settings.

Session PR #4 automatically consumes the shared calendar when the optional paid feed is not configured; international coverage remains partial. Reconcile routing/nav conflicts with PR #2 before merging. Live feed accessibility (especially BLS HTTP 403), full build and parser tests must be verified on the deployment. No paid dependency is introduced.
