# ThermaShield 360 — Final Master Report & Release Runbook

> **Branch:** `feat/thermashield-remediation` (base `0c85196` on `main`, untouched)  
> **Updated:** 2026-12-31  
> **Status:** Code, types, builds, offline unit tests, and production smoke tests verified on Node `v22.24.0` (`sin1` Vercel Hobby sandbox, stopped). **Pending user inputs/approvals:** official IMD API credentials & egress IP, key rotation, Supabase additive migration approval, and merge/deploy approval.

---

## 1. Architecture Documentation
- **Frontend:** React 19 + TypeScript + Vite 8 (`dist/`), deployed live as Cloudflare **Worker** `thermashield360` (`https://thermashield360.rootopsofficial.workers.dev`, **0** Cloudflare Pages projects). Lazy-loaded workspace routes across 5 roles (Citizen, Outdoor Worker, Healthcare, Municipal Corporation, Disaster Management Authority).
- **Backend:** Node `22.x` + Express 4 (`server.ts` bundled to `server.js` via `esbuild`), deployed live on Render (`https://thermashield360.onrender.com`). Security headers, fail-closed prod CORS, bounded LRU/TTL rate limiting, JSON `/api/*` 404, role-gated `POST` mutations (`requireAuth` + `requireApprovedRole`).
- **Database & Auth:** Supabase PostgreSQL `17.6.1.166` + PostGIS (`ThermaShield360-Studio`, `pdrcrtlihvscwzzmrbqn`, `ap-southeast-1`, canonical schema `thermashield_360_final.sql` + `supabase-profiles-migration.sql`).
- **Shared Intelligence Pipeline:** Ingestion (`openMeteo`, `ecmwf`, `noaaGfs`, `noaaGefs`, `era5`, `nasaPower`, `openaq`, `sachetCapClient`, `imdApiGateway`) → Normalization & Validation (`unitConverter`, `normalizerService`, `validationEngine`, `provenanceLedger`) → Fusion (`multiSourceFusionEngine`) → Thermal Engine (`thermalEngine`, `heatwaveClassifier`, `longRangeEarlyWarning`) → Human Impact & Domain Endpoints (`humanImpactEngine`, `spatialHeatmapService`, `municipalData`, `healthcareWorkspaceService`, `placesService`, `googleRoutesService`).

## 2. Frontend & Backend Repair Report
See [PHASE_1_IMPLEMENTATION_REPORT.md](../PHASE_1_IMPLEMENTATION_REPORT.md) and [PHASE_2_REAL_DATA_INTEGRITY_REPORT.md](../PHASE_2_REAL_DATA_INTEGRITY_REPORT.md).
- Eliminated live **9-request pre-login storm** (gated context fetches on `isAuthenticated && workspace === role`).
- Fixed `src/lib/supabase.ts` import-time crash, `src/lib/api.ts` `URL`/`Request` + HTML-on-`/api/*` detection, `vite.config.ts` self-proxy loop, `GoogleThermalGisMap.tsx` Rules of Hooks crash, CSP/HSTS/`Permissions-Policy`, and bundled Leaflet CSS.
- Removed all fabricated hospitals/beds/capacities/polygons/UI defaults/BKC coordinate typo (`18.0664` → `19.0664`).
- Fixed all 43 Node 22 `tsc` strict-null errors across `tsconfig.json` and `tsconfig.server.json`.

## 3. Live Supabase Audit Report
See [PHASE_4_DATABASE_AND_SACHET_REPORT.md](../PHASE_4_DATABASE_AND_SACHET_REPORT.md).
- Live row counts (`pdrcrtlihvscwzzmrbqn`): `wards` 7/7 demo, `ward_demographics` 7/7 demo, `civic_protection_assets` 8/8 demo, `municipal_action_queue` 4/4 legacy demo, `municipal_alerts` 3/3 legacy demo, `healthcare_facilities` 0, `ward_risk_snapshots` 0, `weather_observations` 223 (**94 days stale**, `2026-09-27`), `weather_forecasts` 1,957 (**expired**, max `2026-10-12`), `profiles` 5, `user_onboarding` 3, `institutional_access_requests` 1 pending, `institutional_approval_configs` 3 roles.
- Additive migration ready (**not yet applied**): [20261230000001_phase4_additive_hardening.sql](../supabase/migrations/20261230000001_phase4_additive_hardening.sql) (fixes `DB-5`, `DB-8`, `SECURITY DEFINER` RPC execute revoke lint `0028`/`0029`, and 6 `auth_rls_initplan` policies lint `0003`).
- Manual Dashboard action required: enable **Leaked Password Protection** in Supabase Auth.

## 4. Official IMD API Capability Matrix & Integration Architecture
See [PHASE_6_IMD_INTEGRATION_REPORT.md](../PHASE_6_IMD_INTEGRATION_REPORT.md) and [imdApiGateway.ts](../src/services/data/imd/imdApiGateway.ts).
| Category | Endpoints in `imdApiGateway.ts` | Data Type | Status |
|---|---|---|---|
| **A. AWS / Station** | `aws_data`, `aws_data_mapping` | `OBSERVED` / `METADATA` | Adapter ready; **`NOT_CONFIGURED`** (no `IMD_API_KEY` in env) |
| **B. City Forecasts** | `cityforecast`, `cityforecastloc`, `cityforecastwarning`, `cityforecast_mapping` | `FORECAST` / `OFFICIAL_BULLETIN` / `METADATA` | Adapter ready; **`NOT_CONFIGURED`** |
| **C. District** | `district_nowcast`, `district_rainfall`, `district_warning` | `OFFICIAL_BULLETIN` / `OBSERVED` | Adapter ready; **`NOT_CONFIGURED`** |
| **D. State / Station** | `state_rainfall`, `station_rainfall`, `station_nowcast` | `OBSERVED` / `OFFICIAL_BULLETIN` | Adapter ready; **`NOT_CONFIGURED`** |
| **E. National Bulletins** | `coastal_bulletin`, `port_bulletin`, `river_bulletin`, `sea_bulletin` | `OFFICIAL_BULLETIN` | Adapter ready; **`NOT_CONFIGURED`** |
| **NDMA SACHET CAP v1.2** | `GET /api/alerts/official-sachet` (`sachetCapClient.ts`) | `OFFICIAL_BULLETIN` | **LIVE HTTP 200 verified** from `sin1` |

*Static IPv4 note:* Render Free has no static outbound IPv4; verify hosting egress before allowlisting `api.imd.gov.in`.

## 5. Public Data Source Comparison Matrix
| Source | Transport / Access | Spatial / Temporal | Delay / Update | License / Limit Notes | Best For |
|---|---|---|---|---|---|
| **IMD API v1** | `api.imd.gov.in` (key + JWT + IP whitelist) | Station/District; synoptic/daily | Real-time–3h | Official GoI attribution | Ground-truth India obs, city Tmax/Tmin, official warnings |
| **NDMA SACHET CAP** | Public RSS/HTML + XML (`sachetCapClient.ts`) | District polygons | Event-driven | Public (verified HTTP 200) | Official IMD/SDMA heatwave alerts |
| **Open-Meteo** | `api.open-meteo.com/v1/forecast` | ~1–11 km grid; hourly | Hourly | Free = **non-commercial CC-BY 4.0** (IP rate-limited) | Hourly air T, RH, 10m wind, GHI |
| **ECMWF IFS (via Open-Meteo)** | `api.open-meteo.com/v1/ecmwf` | ~25 km; 3h–hourly | 6–12h cycle | Shares Open-Meteo IP limit | Operational model comparison |
| **NOAA GFS / GEFS (via Open-Meteo)** | `api.open-meteo.com/v1/*` | ~25–50 km; 14d ensemble | 6h cycle | Shares Open-Meteo IP limit | Extended 6–14 day ensemble spread |
| **NASA POWER** | Public REST (`climatologyBaseline.ts`) | `0.5°×0.625°`; monthly 2001–2020 | Static climatology | Public domain | Honest coarse baseline normal |
| **Copernicus ERA5 (via Open-Meteo Archive)** | `archive-api.open-meteo.com` | ~25 km; daily T-7d lag | ~5–7d delay | Reanalysis (NOT 30-year normal) | Recent historical context only |
| **OpenAQ v3** | `api.openaq.org/v3` (`X-API-Key`) | Station; hourly | Variable | Key required; v2 retired | Ground PM2.5 / CPCB-derived AQI |

## 6. Thermal Calculation Methodology
See [PHASE_3_SCIENTIFIC_VALIDATION_REPORT.md](../PHASE_3_SCIENTIFIC_VALIDATION_REPORT.md).
- **Wet-Bulb (`Tw`):** Stull (2011) with domain checks `T ∈ [-20,50]`, `RH ∈ [5,99]`, physical cap `Tw ≤ Ta`, `1013.25 hPa` caveat.
- **Heat Index (`HI`):** Exact NOAA/NWS two-step Steadman-average gate + Rothfusz adjustments.
- **WBGT (outdoor):** ISO 7243 `0.7·Tw + 0.2·Tg + 0.1·Ta` using GHI (`shortwave_radiation`) + `wind10mTo2m(u10, z0)`; empirical `Tg` honestly labeled **NOT Liljegren (2008)**.
- **UTCI:** Bröde et al. (2012) / COST 730 210-term polynomial with strict bounds (`t2m ∈ [-50,50]`, `ΔMRT ∈ [-30,70]`, `va ∈ [0.5,17]` m/s, `wvp ≤ 5.0 kPa`); emits `OUT_OF_BOUNDS` / `null` instead of diverging; Extreme `> 46°C`.
- **IMD Heatwave Classifier:** `PLAINS` 40°C / `COASTAL` 37°C / `HILLY` 30°C, unrounded departure (`4.5`/`6.5`), 2-consecutive-day rule vs 1-day `WATCH`, plus `classifyWarmNight()`.

## 7. Mock-Data Removal Report
All fabricated hospitals/beds (`healthcareService.ts`, `placesService.ts`, `InteractiveGisMap.tsx`, `ProtectionPage.tsx`), synthetic offsets (`googlePlacesService.ts`), hardcoded capacities (`/api/protection/nearby`), static demand ratios (`/api/protection/summary`), fake readiness `VERIFIED` tags, fake 4-box heat polygons, UI sidebar/card defaults, `"HEATWAVE IS COMING"` climatology verdict, `"null%"`, `'12:04 IST'`, and `"Live Google Weather"` `'32°C'` fallbacks are removed.

## 8. Security Audit Report
- **Fixed on branch:** CARTO key stripped from `HEAD`, fail-closed CORS, `/api` JSON 404, zero-dep security headers (no `X-Powered-By`), bounded LRU rate limiting, `requireApprovedRole` on municipal/healthcare `POST` writes, `email_confirmed_at` guard in `upsertProfile`, `saveOnboarding` allowlist, `crypto.randomUUID()`, optimistic review guard, `demoLogin` dev-gated, `completeOnboarding` fail-closed, CSP/HSTS/`Permissions-Policy`, URL scheme check on external links.
- **Pending user action:** Rotate exposed CARTO key & Google `AIza*` key (history `f00d264`), apply live Supabase additive SQL (`DB-5`, `DB-8`, `SECURITY DEFINER` RPC revokes), enable Leaked Password Protection.

## 9. Testing Report (Executed on Real Node `v22.24.0`, `sin1`)
- `npm run lint` (`tsc --noEmit`): **PASS (`EXIT=0`)**
- `npx tsc -p tsconfig.server.json --noEmit`: **PASS (`EXIT=0`)**
- `npm run build` (`vite` 1,795 modules + `esbuild server.ts`): **PASS (`EXIT=0`)**
- `npm run test:unit`: **PASS (`EXIT=0`, `64/64`: `45 + 4 + 15`)**
- Live `NODE_ENV=production node server.js` smoke test: **PASS** (`/health`, `/api/nonexistent` 404 JSON, 4× unauth POST → 401, CORS fail-closed, `/api/db/status`, invalid `/api/routes` 400, `/api/protection/summary` honest `UNAVAILABLE`, live `/api/alerts/official-sachet` HTTP 200, live `/api/weather/current` `22.9°C`, live-probed `/api/intelligence/readiness`).
- **Not executed:** `docker build`, authenticated E2E role flows (needs live Supabase JWT), live `api.imd.gov.in` requests (needs `IMD_API_KEY` + static IP).

## 10. Deployment & Rollback Runbook
1. Set `ALLOWED_ORIGINS=https://thermashield360.rootopsofficial.workers.dev` on Render (and `IMD_API_KEY` / `IMD_JWT_TOKEN` once ready).
2. Confirm Cloudflare Worker (`thermashield360`) build config uses `npm ci --include=dev && npm run build:client` (output `dist/`) with `VITE_API_BASE_URL=https://thermashield360.onrender.com`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_CARTO_API_KEY`.
3. Review & approve Draft PR `feat/thermashield-remediation` → `main`.
4. **Rollback:** Revert `main` to `0c85196` (prior Render/Worker commit) via Render deployment rollback / Cloudflare Worker version rollback (`5904785a-3f09-467a-80d7-a6b4fa9a2bf1`). DB migration is strictly additive (no destructive rollback needed).

## 11. Feature Triage Summary
- **KEEP:** Core weather/thermal/classifier/SACHET/IMD-gateway pipeline, `RealtimeThermalHeatmap`, `MunicipalWardRealMap`, `RealGoogleRegionalMap`, `allLocations`, auth/onboarding/approvals.
- **IMPROVE:** `server.ts` modular Router split, unified ward catalog in DB, persisted healthcare/municipal workspace settings, `package-lock.json` dep cleanup (`VER-W-4`).
- **MERGE:** `PuneWardMap.tsx` → `MunicipalWardRealMap.tsx`, `LocationHeatRiskMap.tsx` + `LocalHeatRiskMap.tsx`, `placesService.ts` + `googlePlacesService.ts`.
- **DEFER:** Validated hospitalization/mortality surge models (needs historical admissions data), street-level canopy/shade routing, automated protection-gap demand model, direct Copernicus CDS async worker.
- **REMOVED:** `RegionalHeatMap.tsx`, `FutureRiskPage.tsx` (verified 0 imports). **Proposed for future removal (approval needed):** `InteractiveGisMap.tsx`, unused `HEALTHCARE_FACILITIES` in `geoData.ts`, unused `googleAirQualityClient.ts`, `vercel.json` (if not deploying to Vercel).

## 12. Known Limitations
1. Direct `api.imd.gov.in` requires credentials + static outbound IPv4 allowlisting (Render Free lacks static IPv4).
2. Open-Meteo free tier is non-commercial CC-BY 4.0 and shared-IP rate-limited on Render Free (observed `HTTP_429`).
3. No validated historical hospital admissions or mortality dataset is connected; surge/mortality cards honestly show `UNAVAILABLE`.
4. Curated ward polygons in `geoData.ts` are 4-vertex approximate footprints (not official municipal GeoJSON).
5. `package.json` still lists unused `@google/genai` and build tools in `dependencies` pending `npm` lockfile regeneration (`VER-W-4`).
