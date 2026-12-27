# RNN programming and office development — 2026-12-27
## Verified boundaries
- Legacy source: redplanetsystem/redplanet.com app/tv/page.tsx used sample videos and canned headlines; LiveTV.tsx used Finnhub headlines. The news-fetcher.py script read NASA APOD but did not persist or publish it. No evidence of direct satellite broadcasting.
- Production TV tables were empty at review. Development channel drafts only: rnn-news, rnn-space, win-syndicate, rnn-live. Do not promote drafts without rights-cleared media and review.
- redplanet.tv is linked as a separate site, not reconfigured. Confirm ownership, publishing source, hosting and domain verification before moving DNS or embedding. Existing primary route is /tv; /news shows attributed science sources. Optional tv.xxxredplanet.com requires separate Vercel domain verification and DNS.
- NOAA SWPC bulletins and NASA EONET public observations are read-only curated science sources. NASA DSN is a public monitoring reference, not a private spacecraft uplink. No verified alien communication or connection.
## Proposed repeatable daily programming pattern (EAT, not published)
| Time | Desk | Format |
| --- | --- | --- |
| 00:00–06:00 | RNN News | Approved archive, overnight repeat |
| 06:00–09:00 | RNN News | Morning bulletin |
| 09:00–12:00 | Space & Science | Observation and science desk |
| 12:00–14:00 | RNN News | Midday bulletin |
| 14:00–17:00 | WIN Music & Culture | Rights-cleared interviews and releases |
| 17:00–20:00 | RNN Live Studio | Confirmed live events or approved recording |
| 20:00–24:00 | RNN News | Evening review and archive |
These are proposed time slots, not evidence of confirmed broadcasts. Add approved assets and exact start times in /admin/tv, choose publication status, verify playback and enable the appropriate stream. Continuous linear playout needs duration-aware encoder/playlist provisioning and monitored health; this phase selects the latest due scheduled recording and refreshes open clients, not a 24h encoder. Mux live playback only when verified provider status and compatible public playback ID exist.
## Acceptance
- Test the wire endpoint in preview, verify real source timestamps, failures and mobile layout; never publish generated headlines as official sources.
- Prepare rights-cleared programmes and schedule in development; verify start boundaries; check real live ingest, signed callbacks, failover and stream authorization.
- Test WIN and Zadok/Deblaq offices with real authorized roles; only save a mission task when the user explicitly creates it. The nine-hour flow is a template, not automatic time tracking.
- Validate studio uploads, recording browser permissions, and private storage with authorized test media. No external catalog imports, paid activation, production migration or DNS changes in this phase.
