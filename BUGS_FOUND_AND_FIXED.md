# Bugs Found & Fixed — Ultra Validation Campaign (`d516a75` → remediation)

> All fixes verified safely on `feat/thermashield-remediation`. `main` (`0c85196`), live Render, live Cloudflare Worker, and live Supabase remain untouched.

## Fixed in This Campaign

| ID | Severity | Location | Root Cause | Minimal Fix |
|---|---|---|---|---|
| `SEC-FIRMS-1` | **P0** | `src/services/data/nasa/firms/firmsClient.ts` | Raw `NASA_FIRMS_MAP_KEY` returned in `sourceUrl` (exposed via `/api/data/health` & `/api/data/provenance`) | Redacted `publicSourceUrl` (`[REDACTED]`); unit tested (fixed in `d516a75`, re-verified clean across 199 files) |
| `SCI-01` | **P0** | `src/server/thermalEngine.ts:837-845` | `calculateCompositeRiskScore` gated on `wbgt === null \|\| utci === null`, returning `score: 0 / 'Low'` during lethal humid heat (`wvp > 5 kPa`) | Gate on `wbgt === null` only (`compositeRiskBreakdown` does not use `utci`) |
| `SCI-02` | **P0** | `src/server/municipalData.ts:71-75` | UHI offset added to `wardTemp` (into `wardWbgt`) AND passed again to `calculateCompositeRiskScore` (2× UHI!) | Pass `uhiOffset=0` when `wardWbgt` already includes UHI; gate `riskLevel` on `!composite.available` |
| `UI-HEAT-1` | **P0** | `src/components/RealtimeThermalHeatmap.tsx:308,574` | `null` UTCI/WBGT/HI coerced to `0`, painting out-of-bounds humid heat bright green (`Low Risk`) | Skip null/non-finite cells in both canvas surface and label markers |
| `IMD-DQ-1` | **P0** | `src/services/data/imd/imdApiGateway.ts` | `cityforecastloc` sends `'99.9'` sentinel (Aligarh, Jeur, TAMAKA), `175.9+ km/h` wind, `Nebulosity=9`, `25.8°C` departure; `parseImdNumeric` let them pass | Added `parseBounded()` rejecting `99.9/-99.9/999/-999/999.9` and physical out-of-range values |
| `UI-FAKE-1` | **P0** | `src/pages/municipal/MunicipalAlertsPage.tsx:94-127` | Hardcoded green `LIVE SYNC`, `CONNECTED`, `STANDBY` channel badges | Replaced with honest slate `NOT WIRED` / `MANUAL ONLY` badges |
| `UI-FAKE-2` | **P0** | `src/pages/CitizenHomePage.tsx:104-105`, `src/pages/AlertsPage.tsx:83,150` | Fabricated `currentTemp + 2.8` peak fallback and hardcoded `'12:30 PM – 04:30 PM'` window | Replaced with `NaN` / `'Unavailable'` / `'Window unavailable'` |
| `SEC-1` | **P1** | `src/server/healthcareWorkspaceService.ts:1044,1217` | Mass assignment let authenticated users pass `isDemoMode: true` via general settings/profile update | Strict field allowlist blocking `isDemoMode` and clamping numeric fields |
| `SEC-2`/`RES-3` | **P1** | `server.ts` `/api/imd/*`, `/api/alerts/official-sachet` | Returned HTTP `200` on upstream `FAILED`/`BLOCKED`/`UNAVAILABLE`/`ERROR` | Mapped `VERIFIED`/`STALE`/`NOT_MODIFIED_CACHED`→`200`, `NOT_CONFIGURED`/`MISSING_JWT`→`503`, upstream errors→`502`/`503` |
| `RES-1` | **P1** | `src/services/data/imd/imdApiGateway.ts` | HTTP `200` non-array JSON error objects cached as `VERIFIED` for up to 2 hours | Validate `Array.isArray(parsed.data)` for bulk feeds before caching |
| `RES-2` | **P1** | `src/services/data/imd/imdApiGateway.ts` | Unbounded `res.json()` response parsing (OOM risk on 512 MB Render tier) | Added `readJsonWithCap()` (`64 KB` token, `5 MB` bulk) + HTML/empty/malformed guard |
| `RES-4` | **P2** | `server.ts` `/api/weather/current`, `/api/heatwave/status` | `Promise.race` 4s `setTimeout` leaked timers | Added `withTimeout()` clearing timer in `finally` |
| `RES-5/6/7/8` | **P2** | `src/services/data/imd/imdApiGateway.ts` | 401 refresh race, 5m buffer exceeding short TTL, missing 429 Retry-After, `bypassCache` dropping stale fallback | Added `rejectedToken` check, `<=20%` TTL buffer, 429 handling, `cachedAny` stale fallback |
| `SEC-5` | **P2** | `src/services/data/imd/imdApiGateway.ts` | Weak `pathOverride.startsWith('/api/')` and silent drop of `lat xor lon` | Tightened `/^\/api\/v1\/[a-z0-9_]+$/i` + origin check; HTTP 400 on partial coords |
| `IMD-CAT-1` | **P2** | `src/services/data/imd/imdApiGateway.ts` | `activeCategories` included `cat1=1` ("No Weather") on all Green districts | Loop starts at `i=2`; added 3 Cyclone routes (`22` total) + reversed `districtwarning` color doc warning |
| `SCI-LAD-1` | **P1** | `src/services/earlyWarning/multiHorizonLadder.ts:107` | Collapsed `UNKNOWN` thermal stress into `LOW` | Mapped `UNKNOWN` → `'NOT_AVAILABLE'` |
| `GIS-02` | **P2** | `src/server/geoData.ts:1424,1512` | Leftover `'4.2°C Cooler'` & `'-3°C'` claims | Relabeled as unmeasured shading/microclimate |
| `UI-STALE-1` | **P1** | `SettingsPage.tsx`, `MunicipalSettingsPage.tsx`, `HealthAlertsPage.tsx`, `DataValidationCenter.tsx` | Stale `"IMD not connected"`, hardcoded `"1 ACTIVE ALERT"`, `DEGRADED`→`AVAILABLE`, `AUTHENTICATED`→`CONNECTED` | Updated to honest live backend gateway copy, dynamic alert count, `DEGRADED`, `AUTH OK` |

## Open / Deferred / Operational Items (Documented Honestly — Not Changed Without Approval)
- **P0 Operational (`.env` local only — user action):** Duplicate lines `15–16` in local `.env` (`IMD_API_BASE_URL` wrong `/api/v1` suffix + old `IMD_API_KEY` returning HTTP 403) shadow working lines `34` & `37` under `dotenv` first-key-wins! **Remove obsolete lines 15–16 from local `.env`.** (Check Render env too!)
- **P0 Coverage:** Pune (`43063`/`43067`/`43069`) absent from IMD `cityforecast*`; nearest city forecast is `43111` Mahabaleshwar (68.55 km hill station).
- **P1 UI Wiring:** Surface `/api/imd/*` & `/api/alerts/official-sachet` widgets across Citizen, Municipal, Healthcare, Disaster; build dedicated Outdoor Worker shift-safety view (currently routes to Citizen/Thermal).
- **P1 Remaining Frontend:** 6 Healthcare pages returning `null` on missing summary, `MunicipalCommandCenterPage.tsx:525,583` hardcoded Ward 21 card, `HeatSituationPage.tsx:120` stale IMD copy, `HealthcareContext` Nashik mount default, `DisasterContext` `'LIVE'` label + `Asia/Kolkata` TZ sweeps.
- **P1 Science:** Wire `classifyWarmNight()` + `T2M_MIN` baseline; shorten cold-start NASA POWER timeout cache (`weatherService.ts`); `estimateMeanRadiantTemperature` 2m wind height; `multiSourceFusionEngine` bias alignment (`|Δt|<=60m`, `<=25km`); `longRangeEarlyWarning` ERA5 baseline label.
- **P2 Backend/Browser:** `FE-BOOT-1` (`IntelligenceBootScreen` deep-link `/api/intelligence/readiness?lat=0&lng=0`), `FE-HASH-1` (unauth hash rewrite to `#login`), `SEC-3` Express CSP, `SEC-4` generic 500 error messages, `SEC-6` `envCheck.ts` `IMD_*` + tighter `VITE_` regex, `SEC-7` stop server fallback to `VITE_GOOGLE_MAPS_API_KEY`, `RES-10` `tsconfig.server.json` `"lib": ["ES2022"]`, OpenAQ `datetimeLast` freshness filter.
