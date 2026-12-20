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

## Batch 2 (continuation)
| Area | Problem | Fix |
|------|---------|-----|
| Early-warning page + `longRangeEarlyWarning.ts` | Own flat 38.5/40 °C thresholds (+UHI) | Day classification now comes from the shared classifier (`day.heatwaveStatus`); indeterminate days are surfaced, never counted as safe; wording says model-derived |
| `resolveLocationOrWard` | Locations outside the curated wards borrowed the nearest ward's population/vulnerability/UHI and defaulted to 145000 / 58 / 1.8 | `WardInfo` profile fields are nullable; `profileAvailable` flag; curated wards typed `CuratedWardInfo` |
| `calculateCompositeRiskScore` | Missing WBGT/UTCI returned score 10 "Low" | Returns `available:false`; missing ward vulnerability gives a documented partial score (hazard + exposure re-normalised /0.7) with `partial:true` |
| `/api/citizen/heat-risk`, `/api/citizen/my-risk` | Hourly timeline from fixed temperature offsets, fixed peak windows, fixed driver percentages, fixed 5-day trend labels, server-UTC hour, "High Confidence · Verified ground station" | Timeline from the real hourly series, periods derived from it, drivers = the real additive terms of the score, local-hour exposure, honest provenance text |
| Same routes | Invented capacities (250/500/150), heat-stroke beds (8), fallback place names, "Network Active & Monitored" | Nulls and "not verified" statuses; Google Places data only |
| `/api/citizen/local-risk-map` | Synthetic neighbouring "sectors" with invented vulnerability/UHI/canopy/pop | Curated wards within 15 km, or only the resolved location |
| `/api/location/resolve` | `elevationMeters: 560` | null |
| `MyHeatRiskPage` | Fixed hourly/driver fallbacks, default 'Moderate', "local calibrated baseline" | Unavailable state, no fabricated series |
| `InteractiveGisMap` | Heat-wave layer coloured by hard-coded ward ids | "Ward-level heat-wave data not available" |
| `CitizenContext` | Custom-location pseudo-ward (150000 / 58 / 1.8) | Nulls, `profileAvailable:false` |

| `multiHorizonLadder.ts` (Data Validation Center, `/api/data/ladder`) | Fabricated "IMD Pune Observatory" bulletin and ENSO statement; invented medium-range probability (68/28), spread (1.8), "31 of 51 ECMWF members", sub-seasonal skill 0.64, tercile probabilities, ENSO 0.35 / IOD 0.08; decaying confidence formula | IMD layer NOT_AVAILABLE; horizons B–E explicitly unavailable (`available:false`, null data/confidence); horizon A uses real fused values and shows inter-source agreement (labelled as such); category from the shared WBGT/UTCI engine. `testPipeline.ts` ladder assertions updated to the new contract (they asserted the invented decaying confidence) |

Tests: 41 offline unit tests (added: composite partial/unavailable, NWS heat-index reference value, WBGT monotonicity, disaster registry sanitizer).

## Known remaining issues (not fixed)
- `gefsClient.ts` samples the ensemble at `new Date().getHours()` index (server-local hour) — a single hour near "now", not a 6–14 day Tmax distribution; it is also used by `longRangeEarlyWarning` for ensemble confidence. Needs a proper lead-time/Tmax implementation and verification on a networked machine.
- `routingEngine.ts` route scores use fixed per-route heat/canopy assumptions (82/15, 42/48, 24/68) and fixed departure-advice strings ('12:00 PM – 04:00 PM'); route canopy is not measured. Safe-route "heat score" is therefore a heuristic, not a measurement.
- Curated ward data (`geoData.ts`, healthcare dynamic wards in `healthcareWorkspaceService.ts`) are authors' estimates, not verified against census/municipal sources. They are labelled "curated" but their provenance is undocumented. `healthcareWorkspaceService` also generates per-city "dynamic wards" that need review.
- `/api/citizen/heat-impact`, human-impact / mortality / hospitalization engines, routing engine (`bestTimeToLeave` fixed strings), `multiHorizonLadder` thresholds (38/40 °C), `CitizenHomePage` 38 °C trigger, `healthcareWorkspaceService` 38.5/40.5 °C triggers: not yet reconciled with the shared classifier.
- Long-range module: `unifiedConfidencePct ... ?? 0` still shows 0 where a confidence is unavailable (type is numeric).
- `googleWeatherService.ts` dead code with fabricated defaults (no importers).
- NASA POWER normals are coarse; no station-based normals. Solar input is DNI, not GHI (documented limitation).
- Security (documented, not changed): CORS wildcard `*.pages.dev`/`*.workers.dev`, public `/api/data/*` diagnostics, Supabase public-read RLS (`USING (true)`) on weather tables, no auth on most API routes.
- No live verification of any provider (sandbox blocks them). No browser/responsive testing.
- IMD: official API key is IP-bound; register ONE static IPv4 (dedicated Render outbound IP needs a paid Pro workspace; shared ranges unsuitable). Render region discrepancy (render.yaml oregon vs reported Singapore) unresolved.
