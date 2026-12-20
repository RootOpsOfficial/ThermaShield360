# ThermaShield 360 — Technical Audit & Change Log

Scope: branch `fix/real-data-integrity`. Items marked (unverified-live) were typechecked and unit-tested against fixtures only.

## Fabricated / misleading data found and handled
| Area | Problem | Fix |
|------|---------|-----|
| `weatherService.ts` | `getFallbackModelledWeather` fixed arrays, RH 42, solar 850, UV 7, pressure 1013 | Removed; real-or-unavailable (503), STALE with original timestamp (unverified-live) |
| `intelligenceEngine.ts` | Fake "IMD SEVERE HEATWAVE" alerts, "updated N mins ago", seasonal normal 34.0, fake confidence, hardcoded history | Alerts built only from real numbers; history from `municipal_alerts` rows |
| `municipalData.ts` | Seeded fake alerts | Empty store |
| `spatialHeatmapService.ts` | `?? 32/45/8/650/1013` defaults, synthetic offsets | Points without complete data omitted; 503 if none |
| `server.ts` | Pune default coords, hour-of-day in UTC, fixed peak fallbacks, fake disaster summary constants | Strict coords, location-local hour, removed constants |
| Disaster module (`disasterData.ts`, `allIndiaDisasterService.ts`) | Entire scenario: temps, WBGT, surges, shortfalls, teams, alerts, "IMD MesoNet" | `disasterSanitizer.ts` keeps names/coordinates only; live Open-Meteo values hydrated via `/api/disaster/area-weather`; other metrics shown as "Not available — no validated source" |
| Disaster settings | Manual data-status switch could label data LIVE | Read-only |
| `imdClient.ts` | Guessed URL, observedAt=now, hardcoded ENSO/IOD | Disabled; no network call; always NOT_AVAILABLE |
| Heatmap click profile | `|| 650`, `temp+3`, `'Moderate'`, "IMD Synoptic Feed" | Removed; no profile when inputs missing |
| Heatwave page | 91% confidence, ORANGE, "IMD Pune", +4.6, Day 2, fixed window | Real fields or "Not available" |
| Healthcare alert history | Hardcoded incidents | Removed |
| Healthcare demo toggle | Synthetic capacity | Blocked unless `ALLOW_DEMO_DATA=true` |
| Pages/labels | IMD attribution for Open-Meteo data (Settings, Health, Municipal) | Relabelled |
| `.env.example` | `ENABLE_DEMO_FALLBACK` (unused, misleading) | Removed |

## Heat-wave algorithm
`heatwaveClassifier.ts` applies IMD numeric criteria (plains ≥40 °C & departure ≥4.5 °C; severe ≥6.5 °C; ≥45/47 °C absolute; coastal ≥37 °C; hilly ≥30 °C; 2-day condition) to Open-Meteo model Tmax with NASA POWER monthly climatology normals (2001–2020, coarse grid). Without a normal, departure criteria are INDETERMINATE (never assumed). Output is model-derived and labelled as not an IMD declaration. Daily WBGT/UTCI use the worst real hour instead of fixed wind/RH/solar. Solar input remains DNI (documented limitation). WBGT, UTCI, heat-index formulas untouched.

## Reliability
Async route rejections are routed to a central error handler (Express 4 would otherwise hang/crash). DataUnavailableError → 503 + Retry-After; bad coordinates → 400.

## Known remaining issues (not fixed)
- Custom-location pseudo-ward in `CitizenContext.setCustomLocation` uses placeholder population/vulnerability/UHI values (client display).
- `EarlyWarningHeatwavePage` still uses its own flat 38.5/40 °C thresholds + UHI offset (labelled model-derived, not the classifier).
- `longRangeEarlyWarning`, human-impact/mortality/hospitalization engines, healthcare/municipal demographics: not audited in depth.
- `googleWeatherService.ts` is dead code with fabricated defaults (no importers).
- NASA POWER normals are coarse; no station-based normals.
- Security (documented, not changed): CORS wildcard `*.pages.dev`/`*.workers.dev`, public `/api/data/*` diagnostics, Supabase public-read RLS (`USING (true)`) on weather tables, no auth on most API routes.
- No live verification of any provider (sandbox blocks them). No browser/responsive testing.
- IMD: official API key is IP-bound; register ONE static IPv4 (dedicated Render outbound IP needs a paid Pro workspace; free-plan shared ranges are not suitable). Render region discrepancy (render.yaml oregon vs reported Singapore) unresolved.
