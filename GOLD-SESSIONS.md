# Gold session intelligence

Routes: /sessions/asian and /sessions/new-york. Analytical windows: Tokyo 09:00–18:00 JST, London 08:00–17:00 local, New York 08:00–17:00 local. IANA zones handle DST; weekends excluded. These are not official broker hours or a verified holiday calendar. Pakistan time is displayed in the UI.

The first two completed M15 candles form the 30-minute opening range. Current and historical ranges require continuous candles. Asian page references the previous New York session; New York references the completed Asian session and London up to the New York opening. Observations classify closed candles outside the opening range or wicks that close inside. M15/H1 technical agreement, timestamped spot freshness and news coverage gate the status; they are descriptive heuristics. PAXG proxy candles can differ from XAU/USD, even when adjusted. Historical range medians require at least three complete sessions, not a validated trading edge.

Set TRADING_ECONOMICS_API_KEY server-side for Japan, China, Australia, New Zealand, US, UK and Euro Area calendars. Without it, the existing calendar is used with incomplete coverage explicitly indicated. Calendar results are polled/cached, not streamed. Estimated dates never get an exact countdown. No live broker data, independent background worker or holiday detection is included. Verify license before displaying provider data publicly.

Research sources:
- https://www.rieti.go.jp/en/publications/summary/17110007.html
- https://doi.org/10.1002/fut.21775
- https://www.cmegroup.com/markets/metals/precious/gold/specs
- https://www.cmegroup.com/trading-hours
- https://www.bls.gov/about-bls/dissemination.htm
- https://www.federalreserve.gov/newsevents/pressreleases/monetary20130313a.htm
- https://www.boj.or.jp/en/about/calendar/
- https://www.stats.gov.cn/english/PressRelease/ReleaseCalendar/
- https://www.lbma.org.uk/prices-and-data/about-lbma-dauly-auction-prices
- https://docs.tradingeconomics.com/economic_calendar/country/
- https://docs.tradingeconomics.com/economic_calendar/schema/

Run npm ci, npm test, npm run build and verify both routes, DST, data coverage, provider licensing and responsive design before deployment. For integration with routing PR #2, transfer the homepage navigation links to app/dashboard.tsx; reconcile PR #1/#3 navigation changes.
