# ThermaShield 360 — Implementation & Remediation Tracker

> **Branch:** `feat/thermashield-remediation` (base `0c85196` on `main`, untouched; pushed to `origin/feat/thermashield-remediation`)
> **Last Updated:** 2026-12-31 (Wave 3 verified @ **`51aa0db`**, Supabase migration `20261231013043` applied, `90/90` CI + Node `v22.24.0` smoke + `verifier` **`PASS`**!)
> **Total Tracked Audit Findings:** 77 original (`VER-1..8`, `FE-1..14`, `BE-1..9`, `DB-1..10`, `IMD-1..6`, `MET-1..9`, `SCI-1..10`, `GIS-1..11`) + 7 post-implementation verifier findings (`VER-W-1..7`) + 2 live-audit findings (`SEC-FIRMS-1`, `IMD-LIVE-1`)

### Wave 3 & Hardening Closeout (`2026-12-31`, code verified @ `51aa0db`, `verifier` **`PASS`**)
- **Deferred Features Implemented & Verified (`51aa0db`, 21 files, `+1806/-34`):**
  - **`SCI-06` closed:** `feelsLike` / `feelsLikeMax` widened to `number | null` across 8 files with zero fallback to `temp` and `'—'` / `'N/A'` UI guards.
  - **Official IMD + NDMA SACHET UI:** 5 backend-only helpers in `src/lib/api.ts` + reusable `src/components/data/OfficialImdSachetCard.tsx` (`FRESH`/`AGING`/`STALE`/`NOT_CONFIGURED`/`BLOCKED`, `Asia/Kolkata`, `AbortController`, no fake `LIVE`) mounted on **all 5 role command pages**.
  - **Dedicated Outdoor Worker workspace:** `'worker'` added to `WorkspaceType` (`#worker` / `/worker`), `WorkerSidebar.tsx`, `WorkerDashboardPage.tsx` (`23.48 kB` lazy chunk, NIOSH/ISO 7243 disclaimer gated on `wbgt !== null`, Null-Island guarded).
- **Live Non-Destructive Operations Completed:**
  - Local `.env` duplicate lines `15–16` deleted (`REMAINING_DUPLICATES=NONE`, `POST /api/oauth/token.php` HTTP `200`). Dynamic host IP noted as shifted `152.59.63.85` → `152.58.16.114`.
  - Supabase `pdrcrtlihvscwzzmrbqn` (`ThermaShield360-Studio`): applied additive migration **`20261231013043` `phase4_additive_hardening`** — all 14 table row counts 100% identical, `auth_rls_initplan` `6 → 0`, custom `SECURITY DEFINER` RPCs `4 → 0` (3 PostGIS built-ins remain).
- **Verification on Exact Code Commit `51aa0db`:**
  - Vercel Hobby CI `dpl_CGRiTGi66bHUrHUbgi9HXiR3pQWG` **`READY` in `18.8s`** (`vite build` `928ms`).
  - Isolated Node `v22.24.0` sandbox: `FE_TSC=PASS`, `BE_TSC=PASS`, `FULL_BUILD=PASS server_js=696K`, **`90/90` unit tests PASS**, `NODE_ENV=production node server.js` smoke (`SMOKE_COMPLETE=OK`).
  - Unauthenticated browser E2E (`1280x800` on `https://thermashield360-verify.vercel.app`): `/`, `/citizen`, `/worker`, `/municipal`, `/healthcare`, `/disaster` → HTTP `200`, `#login`, `0` `/api/*`, `0` console errors (low `FE-FLASH-1` 1-frame shell flash logged).
  - Independent `verifier` Red-Team Audit (`#77`): **`PASS`** (1 low defense-in-depth note: `OfficialImdSachetCard.tsx:138` `(0,0)` guard).
- **External Blockers (Why PR #1 Remains Open / Production Untouched):** No Render MCP/API access (`ALLOWED_ORIGINS` + static outbound IPv4 check), no Google Cloud / CARTO console access (historical key rotation), Supabase Auth Dashboard `auth_leaked_password_protection` toggle, Cloudflare Worker `bindings: []` (`VITE_SUPABASE_*` needed at build time), and authenticated 5-role browser E2E.

### Ultra Validation Campaign Checkpoint (`2026-12-31`, code verified @ `37c9f75`)
- **4 Specialist Swarm Audits Completed:** `imd-live` (22-endpoint live IMD matrix + `.env` duplicate trap + `99.9` sentinels), `backend-sec` (199-file secret scan PASS + `SEC-1..8`/`RES-1..14` + `imdResilience.test.ts`), `science-gis` (`SCI-01..03`, `HW-01/02`, `XP-01..03`, `TZ-03`, GIS), `frontend-roles` (5-role matrix + Healthcare/Municipal/Disaster/Citizen honesty), plus independent `verifier` Gate 9 review (`#67`, `82235df`, **0 P0 code bugs, 0 secret hits**).
- **Fixed & Verified (`37c9f75`, Vercel CI `dpl_BENf3hV8oAj117U1Q8oVtkpm2W4d` `READY` in `16.4s`):** FE `tsc`, BE `tsc`, **90/90** unit tests (`45` heatwave + `4` readiness + `15` scientific + `11` IMD integration + `15` IMD resilience), `vite build` (`1.02s`), **live browser QA** (`FE-BOOT-1` PASS `0` `/api/*`, `FE-HASH-1` PASS all 4 deep links → `#login`, `0` console errors). Prior `82235df` Node `v22.24.0` sandbox: `vite` + `esbuild server.ts` (`694.5kb` in `56ms`) + `node server.js` smoke (`exitCode: 0`).
- **Reports Index (14 reports):** See `ULTRA_TEST_FINAL_ACCEPTANCE_REPORT.md`, `BUGS_FOUND_AND_FIXED.md`, `REGRESSION_TEST_REPORT.md`, and `BROWSER_E2E_TEST_REPORT.md`.

### Latest Live-Integration Checkpoint (`2026-12-30`)
- **IMD API v1 Live Authenticated Integration (`IMD-6` → `LIVE_VERIFIED` 4/19):** `POST /api/oauth/token.php` HTTP 200 (`291ms` IPv4, `expires_in=3600`). Bulk feeds live: `current_wx` (443 stations, `901ms`), `cityforecastloc` (581 cities w/ Lat/Lng, `694ms`), `cityforecast` (585 cities), `districtnowcast` (138 districts, `320ms`). Remaining 15/19 documented paths returned Apache HTTP 404 (tracked honestly as `UNAVAILABLE_ON_GATEWAY`). Wired into `imdApiGateway.ts`, `imdClient.ts`, `providerHealthService.ts`, and `server.ts` (`/api/imd/status`, `/api/imd/current`, `/api/imd/forecast`, `/api/imd/nowcast`, plus non-blocking enrichment on `/api/weather/current`, `/api/heatwave/status`, `/api/intelligence/readiness`). Added `src/tests/imdIntegration.test.ts`.
- **Other `.env` Live Provider Verification (IPv4, 2026-12-30):** OpenAQ v3 (`HTTP 200`), NASA FIRMS (`HTTP 200`, `transaction_limit: 5000`), NOAA NCEI CDO v2 (`HTTP 200`), Google Maps Geocoding (`HTTP 200 OK`), Supabase REST (`HTTP 200`), NDMA SACHET RSS (`HTTP 200`), Open-Meteo (`HTTP 200`), NASA POWER (`HTTP 200`), CARTO anonymous tile (`HTTP 200`). `data.gov.in` returned **`HTTP 403 Key not authorised`** (not wired in code).
- **Security Fix (`SEC-FIRMS-1`):** `src/services/data/nasa/firms/firmsClient.ts` previously returned raw `NASA_FIRMS_MAP_KEY` inside `sourceUrl` / `rawData.sourceUrl` (exposed via `/api/data/health` and `/api/data/provenance`). Replaced with `publicSourceUrl` containing `[REDACTED]`. Covered by unit test.
> **Live Node 22 Verification (Vercel Sandbox `sin1`, commit `1c35e5c`):**
> - `npm run lint` (`tsc --noEmit` frontend): **PASS (`EXIT=0`, 0 errors)**
> - `npx tsc -p tsconfig.server.json --noEmit` (backend): **PASS (`EXIT=0`, 0 errors)**
> - `npm run build` (`vite build && esbuild server.ts`): **PASS (`EXIT=0`, 667 ms client + 29 ms `server.js` 636.5 KB)**
> - `npm run test:unit`: **PASS (`EXIT=0`, `64 passed, 0 failed`: `heatwaveAndWeather` 45/45, `deploymentReadiness` 4/4, `scientificVectors` 15/15)**
> - Production server smoke test (`NODE_ENV=production node server.js`): `/health` 200 + security headers (no `X-Powered-By`), `/api/nonexistent` 404 JSON, 4 unauth POST mutations → 401, CORS blocks `evil.pages.dev` & allows `thermashield360.rootopsofficial.workers.dev`, `/api/db/status` `configured:false`, invalid `/api/routes` coords → 400, `/api/protection/summary` → honest `UNAVAILABLE` nulls, `/api/alerts/official-sachet` → `LIVE` HTTP 200, `/api/weather/current` (Pune) → real `22.9°C`, `/api/intelligence/readiness` → live-probed (`Supabase PostgreSQL: FAILED` when unset).

## Status Summary (Post-Wave 3)

| Group | Implemented (Pending Node 22 / Live Verify) | Blocked (User Action / Infra / Live DB / npm) | Deferred (Post-Launch) |
|---|---|---|---|
| **Wave 1 (`34f98a6`, `52c0357`, `e2f3352`, `502a1cd`)** | `FE-1..6`, `BE-2..6`, `BE-8`, `DB-1`, `DB-3`, `DB-7..9` (app side), `IMD-1..5`, `MET-1..8`, `SCI-1..9`, `GIS-1..9`, `VER-2..4`, `VER-6` | `VER-1`/`BE-1` (key rotation + optional `git filter-repo`), `VER-8` (Node 22 CI & live state) | — |
| **Wave 2 (`a73c34a`, `bca19df`, `951d026`, `d7bcc12`)** | `FE-7..9`, `FE-11..12`, `DB-4`, `DB-6`, `SCI-10`, `BE-7` (partial: Node 22/tsconfig/env/render), `BE-9` (tests written, unexecuted), `NDMA SACHET` client + `/api/alerts/official-sachet`, `geoUtils.ts`, dead-file removal (`RegionalHeatMap.tsx`, `FutureRiskPage.tsx`), stale docs updated | `DB-2`/`DB-5`/`DB-8` SQL (`supabase/migrations/20261230000001_phase4_additive_hardening.sql` awaits live introspection + backup + approval), `IMD-6` (`api.imd.gov.in` credentials + static IPv4), `VER-5` / `VER-W-4` (`@google/genai` removal + dep relocation require `npm` to regenerate `package-lock.json`) | `FE-14`/`GIS-10` (9→2 map consolidation, `server.ts` split, ward catalog unification), `DB-10` (retention/optional cols), `MET-9` (dead `googleAirQualityClient.ts`) |
| **Wave 3 Verifier Fixes** | `VER-W-1` (`ProtectionPage.tsx` fake beds/LIVE removed), `VER-W-2` (`RiskLevel`, `MunicipalRiskLevel`, `WeatherHourly`, `WeatherDailyForecast`, `ThermalCurrent`, `HealthcareDayForecast` + `weatherService.ts` / `server.ts` / `municipalData.ts` null/`UNKNOWN` safety), `VER-W-3` (`vite.config.ts` self-proxy loop fixed), `VER-W-5` (4 IST `timeZone: 'Asia/Kolkata'` calls fixed), `VER-W-6` (`GoogleThermalGisMap.tsx` `'Active Neighborhood'` removed), `VER-W-7` (`HealthcareContext.tsx` catch surfaces `apiError`) | `VER-W-4` (`package.json` dep cleanup synced with `package-lock.json` on Node 22) | — |

## Phase Reports Index
- [PHASE_0_READINESS_REPORT.md](./PHASE_0_READINESS_REPORT.md)
- [PHASE_1_IMPLEMENTATION_REPORT.md](./PHASE_1_IMPLEMENTATION_REPORT.md)
- [PHASE_2_REAL_DATA_INTEGRITY_REPORT.md](./PHASE_2_REAL_DATA_INTEGRITY_REPORT.md)
- [PHASE_3_SCIENTIFIC_VALIDATION_REPORT.md](./PHASE_3_SCIENTIFIC_VALIDATION_REPORT.md)
- [PHASE_4_DATABASE_AND_SACHET_REPORT.md](./PHASE_4_DATABASE_AND_SACHET_REPORT.md)
- [PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md](./PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md)
- [PHASE_6_IMD_INTEGRATION_REPORT.md](./PHASE_6_IMD_INTEGRATION_REPORT.md)

## Required Next Actions Before Merging to `main`
1. **Rotate credentials** (CARTO key formerly in `HEAD`; Google `AIza*` key from history `f00d264`).
2. **Provision Node `22.x` / CI** and run:
   ```bash
   npm ci
   npm run lint
   npx tsc -p tsconfig.server.json --noEmit
   npm run build
   npm run test:unit
   docker build -t thermashield360-verify .
   ```
3. **Sync `package-lock.json` (`VER-W-4`):** remove unused `@google/genai`, move build/frontend-only packages to `devDependencies`, verify `npm ci && npm run build && docker build`.
4. **Live Supabase inspection & approval:** run read-only introspection queries from `PHASE_0_READINESS_REPORT.md`, take `pg_dump` / confirm PITR, test `supabase/migrations/20261230000001_phase4_additive_hardening.sql` on staging before prod.
5. **Production deployment settings (approval required):** confirm Render region (`oregon` vs Singapore), `plan: free` vs static outbound IPv4 for IMD v1, exact `ALLOWED_ORIGINS`, Cloudflare Pages `VITE_API_BASE_URL` / `VITE_SUPABASE_ANON_KEY`, and Open-Meteo license tier.

---

## Original Audit Baseline Table (Retained for Traceability)

Status Legend: `Pending` · `In Progress` · `Blocked` · `Implemented` · `Verified`

---

## Cross-Cutting Findings (`VER-1..8`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| VER-1 | P0 | 0 / 1 | In Progress | `src/components/LocalHeatRiskMap.tsx`, `src/components/RealtimeThermalHeatmap.tsx`, git history (`f00d264`) | Two exposed keys: CARTO literal in HEAD (Wave 1 removal by `frontend-build`); Google `AIza*` in history (removed from HEAD in `7a12864`) | Static git grep run in audit; awaiting post-edit grep | **User must rotate both keys**; decide on `git filter-repo` |
| VER-2 | P1 | 3 | Pending | `ecmwfClient.ts`, `gfsClient.ts`, `era5Client.ts`, `openMeteoLimiter.ts`, `provenanceLedger.ts`, `thermalEngine.ts` | Compounding meteorological & provenance corruption chain (UTC index + ERA5 T-7d + error caching + DNI/10m wind) | Python numerical checks verified audit claims | Scheduled for Wave 2/3 |
| VER-3 | P0 | 1 / 4 | In Progress | `src/server/authProfileService.ts`, `src/server/authMiddleware.ts`, `server.ts`, `src/context/AuthContext.tsx` | End-to-end auth & persistence gap: `authProfileService.ts` hardened in Wave 1 (`DB-3`/`BE-2`/`BE-3`/`BE-8`/`DB-8`/`DB-9`); route gating & AuthContext fail-closed assigned in Wave 1 | Not executed (Node/TS missing) | Run auth/HTTP tests on Node 22.x; verify live Supabase RLS |
| VER-4 | P1 | 2 | Pending | `googlePlacesService.ts`, `placesService.ts`, `healthcareService.ts`, `server.ts` | Silent synthetic fallbacks masking outages across FE↔BE contract | Not executed | Wave 2 real-data remediation |
| VER-5 | P3 | 5 | Pending | `package.json`, `render.yaml`, `.env.example`, `src/server/envCheck.ts`, `tsconfig.json` | Dependency placement, unused `@google/genai`, Node 22 pin, env file drift | Static inspection only | Align in Phase 5; `npm ci` check on Node 22 |
| VER-6 | P0 | 1 | In Progress | `server.ts`, `src/lib/api.ts`, `public/_redirects` | Dual HTML-200-instead-of-JSON-404 failure mode (Wave 1 `/api` 404 handler + `api.ts` `text/html` guard assigned to `backend-render`/`frontend-build`) | Not executed (Node/TS missing) | Verify on Render + CF Pages deploy |
| VER-7 | P3 | 3 / 5 | Pending | `server.ts`, `geoData.ts`, `unitConverter.ts`, `allIndiaDisasterService.ts`, `healthcareWorkspaceService.ts` | Cross-layer duplicate constants, distance helpers, ward catalogs, and risk rules (`2.5 m/s`, `tempC` gates) | Static inspection only | Wave 3/5 consolidation |
| VER-8 | P0 | 0 | Blocked | Sandbox / Supabase / Render / CF Pages | Verification environment lacks Node/TS/Docker/Supabase CLI; live DB & deploy env unverified | `PHASE_0_READINESS_REPORT.md` created with introspection SQL | User must run live introspection SQL & CI/Node 22 build |

---

## Database & Supabase Findings (`DB-1..10`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| DB-1 | P0 | 1 | In Progress | `server.ts`, `src/server/authMiddleware.ts`, `src/server/municipalData.ts` | Unauthenticated `POST /api/municipal/*` mutations using `service_role` + unauth operational `GET` routes. Wave 1 gating `POST` mutations assigned to `backend-render` | Not executed (Node/TS missing) | Review operational `GET` auth boundary; test 401/403 on Node 22 |
| DB-2 | P2 | 4 | Blocked | `supabase-schema.sql`, `thermashield_360_final.sql` | Severe schema drift between legacy SS and TF (`IF NOT EXISTS` silently skips upgrades, conflicting enums/PKs/columns) | Static SQL diff verified | **User must run Phase 0 SQL** to identify live schema; backup before additive migration |
| DB-3 | P0 | 1 | Implemented | `src/server/authProfileService.ts` | Extracted `isAuthUserEmailConfirmed()` and enforced `email_confirmed_at` check in `upsertProfile()` (plus reused in `getProfile` & `reviewInstitutionalRequest`) | Not executed (Node/TS missing) | Run TS compile + unit test with unconfirmed auth user |
| DB-4 | P2 | 4 | Pending | `src/server/databaseService.ts`, `server.ts` | `saveWeatherObservations()` checks wrong fields (`data_source_type`, `wbgt_c`, `utci_c`, `heat_index_c`), rejecting 100% of TF rows; save helpers currently unused | Static inspection verified | Fix field names in Wave 2/4 and decide whether to wire persistence |
| DB-5 | P2 | 4 | Blocked | `thermashield_360_final.sql` (L629-633), `supabase-schema.sql` | `municipal_action_queue` & `ward_risk_snapshots` RLS `TO authenticated USING (true)` allows any citizen JWT to read staff tables | Static SQL inspection verified | **User approval + live DB audit** before applying RLS migration |
| DB-6 | P2 | 4 | Pending | `src/server/municipalData.ts`, `src/server/supabase.ts` | Always-truthy `if (supabase)`, ignored DB errors, volatile in-memory fallback stores | Static inspection verified | Refactor to `databaseService.ts` + `isSupabaseConfigured` + HTTP 503 |
| DB-7 | P1 | 1 / 2 | In Progress | `src/server/demoSeed.ts`, `src/server/databaseService.ts`, `server.ts` | `demoSeed.ts` misses `provenance_type` & broader asset IDs (assigned to `backend-render` in Wave 1); `getWards()` unfiltered; `/api/wards` & `/api/protection/summary` silent fallbacks | Static inspection verified | Finish `databaseService.ts` + `server.ts` fallbacks; extend `deploymentReadiness.test.ts` |
| DB-8 | P2 | 1 / 4 | In Progress | `src/server/authProfileService.ts`, `supabase-profiles-migration.sql`, `thermashield_360_final.sql` | **App side Implemented:** `.eq('status', 'pending')` optimistic guard + early non-pending check in `reviewInstitutionalRequest()`. **SQL side Pending:** `NULLS LAST` (L306, L363), case-insensitive `idx_single_pending_request`, `DO NOTHING` config seed, `SET search_path = public` | Not executed (Node/TS missing) | **User approval + backup** before SQL migration edits |
| DB-9 | P1 | 1 | In Progress | `src/server/authProfileService.ts`, `src/lib/supabase.ts`, `src/context/AuthContext.tsx`, `server.ts`, `src/server/supabase.ts` | **`getInstitutionalRequests()` Implemented:** throws DB error instead of returning `[]`. Other files (`src/lib/supabase.ts`, `AuthContext.tsx`, `/api/db/status`, `testConnection`) assigned in Wave 1 | Not executed (Node/TS missing) | Verify all Wave 1 edits compile & pass tests on Node 22 |
| DB-10 | P3 | 4 | Pending | `thermashield_360_final.sql` | No retention/TTL for time-series tables; `observed_or_modelled_wbgt_c` conflates basis; missing `station_id`/`model_run_at`; mixed VARCHAR/UUID PKs | Static SQL inspection verified | Design additive schema + retention policy in Phase 4 |

---

## Backend, Render & API Findings (`BE-1..9`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| BE-1 | P0 | 0 | Blocked | Git history (`f00d264`, removed `7a12864`) | Google `AIza*` key exposed in history (0 matches in HEAD) | Verified via `git show` & grep | **User must rotate key**; decide on `git filter-repo` |
| BE-2 | P0 | 1 | In Progress | `src/server/authProfileService.ts`, `src/server/authMiddleware.ts`, `server.ts` | **`saveOnboarding()` whitelist Implemented** in `authProfileService.ts` (all 25 valid columns, blocks mass assignment, checks `profiles` update error). Route gating on `POST /api/municipal/*` & `POST /api/healthcare/workspace/*` assigned to `backend-render` in Wave 1 | Not executed (Node/TS missing) | Test 401/403/mass-assignment rejection on Node 22 |
| BE-3 | P0 | 1 | Implemented | `src/server/authProfileService.ts` | Same fix as `DB-3`: `upsertProfile()` enforces `email_confirmed_at` via shared `isAuthUserEmailConfirmed()` | Not executed (Node/TS missing) | Run TS compile + auth tests on Node 22 |
| BE-4 | P0 | 1 | In Progress | `server.ts` | Fail-closed CORS in production when `ALLOWED_ORIGINS`/`FRONTEND_URL` unset; remove broad `.pages.dev`/`.workers.dev` wildcards (Wave 1 `backend-render`) | Not executed (Node/TS missing) | User must configure exact `ALLOWED_ORIGINS` on Render |
| BE-5 | P0 | 1 | In Progress | `server.ts` | Bounded LRU/TTL rate limiting using `req.ip` + `trust proxy` (Wave 1 `backend-render`); unbounded service caches remain for Wave 2/3 | Not executed (Node/TS missing) | Verify 429 behavior behind proxy on Node 22 |
| BE-6 | P1 | 1 / 2 | In Progress | `server.ts`, `src/server/healthcareService.ts`, `src/server/municipalData.ts` | Remove hardcoded `VERIFIED` readiness, fake `/api/protection/nearby` capacities, `/api/protection/summary` static fallback (Wave 1 `backend-render` + Wave 2 remaining) | Not executed (Node/TS missing) | Mock outage tests on Node 22 |
| BE-7 | P3 | 1 / 5 | In Progress | `src/server/envCheck.ts`, `render.yaml`, `Dockerfile`, `package.json`, `.env.example` | `envCheck.ts` update (`GOOGLE_PLACES_API_KEY`, `PROVIDER_REQUEST_TIMEOUT_MS`) assigned to `backend-render` in Wave 1; `render.yaml`/`package.json`/`.env.example` cleanup in Phase 5 | Not executed | Run `docker build` & `npm ci` on Node 22 |
| BE-8 | P1 | 1 / 5 | In Progress | `src/server/authProfileService.ts`, `server.ts` | **`crypto.randomUUID()` request ID Implemented** in `authProfileService.ts`. Nominatim `AbortSignal.timeout(5000)`, coord validation, security headers assigned to `backend-render`. Compression & monolith split in Phase 5 | Not executed (Node/TS missing) | Verify headers, timeouts, 400 on bad coords |
| BE-9 | P3 | 5 | Pending | `package.json`, `src/tests/*` | No HTTP/auth/CORS/formula-vector offline tests; `providerAvailabilityAndRecovery.test.ts` coupled to live network | Not executed (Node/TS missing) | Add mocked unit/integration tests in Phase 5 |

---

## Frontend, Build & Cloudflare Pages Findings (`FE-1..14`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| FE-1 | P0 | 1 | In Progress | `src/lib/supabase.ts` | Remove hardcoded project ref URL fallback & guard `createClient()` against missing env (Wave 1 `frontend-build`) | Not executed (Node/TS missing) | Build & smoke test with empty `VITE_SUPABASE_ANON_KEY` |
| FE-2 | P0 | 1 | In Progress | `src/components/LocalHeatRiskMap.tsx`, `src/components/RealtimeThermalHeatmap.tsx` | Remove hardcoded CARTO key literals (Wave 1 `frontend-build`) | Awaiting post-edit grep | **User must rotate CARTO key** |
| FE-3 | P0 | 1 | In Progress | `src/lib/api.ts`, `public/_redirects`, `vite.config.ts`, `vercel.json` | Handle `string\|URL\|Request` in fetch interceptor, detect `text/html` on `/api/*`, add Vite dev proxy (Wave 1 `frontend-build`); verify CF Pages `_redirects` & remove `vercel.json` | Not executed | Test deep-link refresh & API misconfig on CF Pages |
| FE-4 | P0 | 1 | In Progress | `public/_headers`, `index.html`, `src/main.tsx` | Bundle Leaflet CSS, remove inline `window.process` script, add CSP/HSTS/`Permissions-Policy` (Wave 1 `frontend-build`) | Not executed | Check browser console for CSP violations |
| FE-5 | P0 | 1 | In Progress | `src/components/GoogleThermalGisMap.tsx` | Split `!apiKey` check out before hooks (Rules of Hooks crash), drop fake 4-box polygons & `'32°C'` fallback (Wave 1 `frontend-build`) | Not executed | Test with and without `VITE_GOOGLE_MAPS_API_KEY` |
| FE-6 | P0 | 1 | In Progress | `src/context/AuthContext.tsx`, `src/pages/LoginPage.tsx` | Remove blocked direct `profiles` update, fail closed in `completeOnboarding`, gate `demoLogin` behind `DEV && VITE_ENABLE_DEMO_LOGIN==='true'`, add `noopener,noreferrer` (Wave 1 `frontend-build`) | Not executed | Verify prod build hides demo login & fails closed on API error |
| FE-7 | P1 | 2 | Pending | `src/components/{Disaster,Municipal,Healthcare}Sidebar.tsx`, `PersonalHeatImpactCard.tsx`, `ThermalStressBlock.tsx`, `MunicipalCommandCenterPage.tsx`, `FacilityProfilePage.tsx` | Scrub remaining hardcoded/fake fallback values & misleading status labels after PR #1 | Static inspection verified | Scheduled for Wave 2 |
| FE-8 | P2 | 5 | Pending | `src/App.tsx`, `src/context/*` | All 4 workspace providers mount unconditionally before login (24-request storm); add lazy-mount + `React.lazy` + `useMemo` | Static inspection verified | Phase 5 performance pass |
| FE-9 | P1 | 2 | Pending | `src/components/data/DataValidationCenter.tsx`, `src/components/data/SourceDataTable.tsx` | Browser components import server provider ingestion modules directly | Static inspection verified | Route through backend `/api/data/*` endpoints in Wave 2 |
| FE-10 | P3 | 5 | Pending | `tsconfig.json`, `package.json` | Missing `strict: true`, unused flags, `"types": ["vite/client"]` omits node; deps hygiene | Static inspection verified | Enable incrementally once Node/TS available |
| FE-11 | P2 | 2 / 5 | Pending | `src/context/CitizenContext.tsx` (+ sibling contexts) | `activeAbortControllerRef` signal never passed to `fetch()` | Static inspection verified | Wire `signal` in Wave 2 |
| FE-12 | P3 | 5 | Pending | `src/pages/NearbyHealthcarePage.tsx` | Validate `https?://` scheme and `noopener noreferrer` on external facility website link | Static inspection verified | Add URL sanitizer + unit test |
| FE-13 | P3 | 5 | Pending | `src/pages/FutureRiskPage.tsx`, `src/components/disaster/RegionalHeatMap.tsx`, `src/App.tsx`, `ProvenanceTable.tsx`, `RealGoogleRegionalMap.tsx` | Dead files/unused imports, null-guard `(null°C)` marker title | Static inspection verified | Clean up after `tsc` available |
| FE-14 | P3 | 5 | Pending | `src/components/*Map*.tsx`, large monolithic pages | 9 overlapping map components across 3 stacks; large page monoliths | Static inspection verified | Defer post-launch consolidation |

---

## IMD Research & Official Alert Findings (`IMD-1..6`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| IMD-1 | P1 | 3 | Pending | `src/server/heatwaveClassifier.ts` | Coastal Indian cities classified as `PLAINS` (`40°C` floor instead of IMD `37°C`) | Static verification confirmed | Add coastal lookup/flag in Wave 3 |
| IMD-2 | P2 | 3 | Pending | `src/server/heatwaveClassifier.ts`, UI labels | Stale `1981–2010` reference label (update to `1991–2020`) & missing Warm Night criteria | Static verification confirmed | Wave 3 update |
| IMD-3 | P1 | 2 | Pending | UI components, context defaults | Misleading leftover "IMD" attribution labels when data is Open-Meteo / unverified | Static verification confirmed | Scrub in Wave 2 |
| IMD-4 | P2 | 4 | Pending | `src/services/data/imd/imdTypes.ts`, `src/services/normalization/normalizerService.ts` | Schema mismatches vs official `api.imd.gov.in` / SACHET CAP; fabricated `spatialDistanceKm: 0` & timestamps | Static verification confirmed | Update when wiring SACHET / IMD v1 |
| IMD-5 | P1 | 3 | Pending | `src/services/validation/provenanceLedger.ts` | Missing `timeZone: 'Asia/Kolkata'` labels UTC as `'IST'`; catch fabricates `'12:04 IST'` | Static verification confirmed | Fix in Wave 3; test with `TZ=UTC` |
| IMD-6 | P3 | 4 | Blocked | `src/services/data/providerHealthService.ts`, `render.yaml` | Health URL points to HTML page instead of `api.imd.gov.in`; Render `free` lacks static IPv4 for IMD whitelist | Static verification confirmed | Use **NDMA SACHET CAP v1.2** (P0) immediately; static IPv4 needed for `api.imd.gov.in` |

---

## Meteorological Provider Findings (`MET-1..9`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| MET-1 | P0 | 1 / 2 | In Progress | `server.ts`, `src/services/intelligenceReadinessService.ts` | Hardcoded `VERIFIED` statuses & dead `'MODELLED'` branch in `/api/intelligence/readiness` (Wave 1 `backend-render`) | Not executed | Test stale/unavailable states on Node 22 |
| MET-2 | P1 | 3 | Pending | `src/services/data/copernicus/era5Client.ts` | Single-day T-7d Open-Meteo archive proxy labeled `1991-2020 WMO Climatological Normal` | Static verification confirmed | Stop labeling as WMO normal in Wave 3 |
| MET-3 | P1 | 3 | Pending | `ecmwfClient.ts`, `gfsClient.ts`, `openMeteoClient.ts`, `normalizerService.ts` | UTC-index bug (`new Date().getHours()` into `timezone=auto` array) shifts forecast 5.5h on Render | Static verification confirmed | Fix in Wave 3; test under `TZ=UTC` |
| MET-4 | P1 | 3 | Pending | `openMeteoLimiter.ts`, `provenanceLedger.ts` | `clearOpenMeteoCooldown()` defeats shared-IP backoff; error payloads cached 2m; unbounded caches | Static verification confirmed | Fix in Wave 3 |
| MET-5 | P1 | 2 | Pending | `DataValidationCenter.tsx`, `SourceDataTable.tsx` | Browser invokes server provider probes directly | Static verification confirmed | Route through server API in Wave 2 |
| MET-6 | P1 | 3 | Pending | `multiSourceFusionEngine.ts` | Single-model fusion reports misleading confidence; `DEGRADED` equal weighting | Static verification confirmed | Report `SINGLE_SOURCE` when `<2` records |
| MET-7 | P2 | 2 | Pending | `providerHealthService.ts`, `googleMapsClient.ts` | Stale retired endpoints (OpenAQ v2, CDS v2) & dishonest Google GIS `LIVE` status without key | Static verification confirmed | Fix in Wave 2 |
| MET-8 | P2 | 3 | Pending | `openMeteoClient.ts`, `ecmwfClient.ts`, `weatherService.ts`, `openaqClient.ts`, `longRangeEarlyWarning.ts`, `provenanceLedger.ts`, `normalizerService.ts`, `validationEngine.ts` | DNI vs GHI, linear `pm25*2.1` AQI, `null%` text, `FORECAST` labeled `Observation`, pressure message mismatch | Static verification confirmed | Wave 3 scientific/label fixes |
| MET-9 | P3 | 5 | Pending | `googleAirQualityClient.ts`, `providerAvailabilityAndRecovery.test.ts` | Dead uncached AQ client & flaky live network tests | Static verification confirmed | Remove/defer client; mock tests in Phase 5 |

---

## Thermal Science & Math Findings (`SCI-1..10`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| SCI-1 | P1 | 3 | Pending | `src/services/data/copernicus/era5Client.ts`, fusion engine | ERA5 "1991–2020 anomaly" subtracts 1 day from 7 days ago | Static verification confirmed | Wave 3 fix (pair with `MET-2`) |
| SCI-2 | P1 | 3 | Pending | `ecmwfClient.ts`, `gfsClient.ts` | Server-UTC hour indexes location-local arrays (5.5h shift) | Static verification confirmed | Wave 3 fix (pair with `MET-3`) |
| SCI-3 | P1 | 3 | Pending | `src/server/thermalEngine.ts` | UTCI 6th-order polynomial lacks Bröde (2012) domain bounds (blows up OOB) | Verified via Python (`va=40 -> -1391°C`) | Add domain checks in Wave 3 |
| SCI-4 | P1 | 3 | Pending | `src/server/thermalEngine.ts`, weather fetchers | WBGT/Tg/MRT mislabeled "Liljegren", receive DNI instead of GHI, use 10m wind (need 2m for WBGT) | Verified via Python | Relabel honestly + switch to GHI + `10m->2m` adj |
| SCI-5 | P1 | 3 | Pending | `src/server/longRangeEarlyWarning.ts` | Emits `"HEATWAVE IS COMING"` from 20-year climatology (`>=38.5°C`), renders `"null%"`, arbitrary confidence | Static verification confirmed | Wave 3 fix |
| SCI-6 | P2 | 1 / 3 | In Progress | `src/server/thermalEngine.ts`, `server.ts` | Hardcoded `2.5 m/s` wind (`/api/adaptive-response`, Wave 1 `backend-render`), inconsistent `tempC` gate, `categorizeThermalStress(null,null)` returns `'Low'` | Static verification confirmed | Wave 3 return `'UNKNOWN'`/`null` from `thermalEngine.ts` |
| SCI-7 | P2 | 3 | Pending | `src/server/thermalEngine.ts` | Rothfusz HI checks `T<80` instead of NWS `0.5*(simple+T)<80` (`-1.9°C` err at `26.6°C/90%`) | Verified via Python | Fix gate + add NWS vectors in Wave 3 |
| SCI-8 | P2 | 3 | Pending | `src/server/heatwaveClassifier.ts` | Coastal stations defaulted to `PLAINS`, rounds departure before compare, 1-day `ORANGE` alert | Static verification confirmed | Fix alongside `IMD-1` in Wave 3 |
| SCI-9 | P2 | 3 | Pending | `climatologyBaseline.ts`, `unitConverter.ts`, `multiSourceFusionEngine.ts` | 12h caching of HTTP errors; silent `RH` clamp `[1,100]`; duplicated dew-point helper | Static verification confirmed | Avoid caching error responses; dedupe helper |
| SCI-10 | P3 | 5 | Pending | `report.md`, `docs/THERMASHIELD_TECHNICAL_AUDIT.md`, `ThermalStressBlock.tsx` | Docs cite deleted files; UI labels model WBGT as `"Verified Multi-Provider Observation"` | Static verification confirmed | Update docs & UI labels |

---

## Heat-Risk, Healthcare, Routing & GIS Findings (`GIS-1..11`)

| ID | Priority | Phase | Status | Affected Files | Summary / Change | Tests Executed / Result | Remaining Blocker / Approval |
|---|---|---|---|---|---|---|---|
| GIS-1 | P1 | 2 | Pending | `src/server/placesService.ts` | Hardcoded Sassoon Pune phone/address defaults & `openNow` conflated with `isOpen24x7` | Static verification confirmed | Wave 2 fix (return `null` when absent) |
| GIS-2 | P1 | 2 | Pending | `src/server/healthcareService.ts` | Pune `<=55km` bypass to 12 hardcoded hospitals + invented bed counts labeled `LIVE/EXTERNAL DATA` | Static verification confirmed | Wave 2 remove bypass & fake beds |
| GIS-3 | P1 | 2 | Pending | `src/server/googlePlacesService.ts` | 4 synthetic fallback centers on failure; misclassifies cafes/transit as water/AC cooling | Static verification confirmed | Wave 2 remove synthetic fallback |
| GIS-4 | P0 | 1 | In Progress | `src/components/GoogleThermalGisMap.tsx` | Rules of Hooks violation + fake 4-box polygons + `"Live Google Weather"` `'32°C'` (Wave 1 `frontend-build`) | Not executed | Test with/without Maps key |
| GIS-5 | P0 | 1 | In Progress | `src/components/LocalHeatRiskMap.tsx`, `src/components/RealtimeThermalHeatmap.tsx` | Hardcoded CARTO API key (Wave 1 `frontend-build`) | Awaiting post-edit grep | **User must rotate CARTO key** |
| GIS-6 | P1 | 2 | Pending | `src/components/InteractiveGisMap.tsx`, `src/pages/SafeRoutePage.tsx` | Fabricated bed counts & `LIVE` tag on click; misleading subtitle | Static verification confirmed | Deprecate/remove `InteractiveGisMap.tsx` |
| GIS-7 | P1 | 2 | Pending | `src/server/geoData.ts` (L1994) | BKC Mumbai `lat: 18.0664` (~111 km south in Arabian Sea; should be `~19.0664`) | Static verification confirmed | Wave 2 coordinate fix + bounds test |
| GIS-8 | P2 | 1 / 2 | In Progress | `src/server/humanImpactEngine.ts`, `src/server/spatialHeatmapService.ts`, `server.ts` | Hardcoded `dataStatus: 'LIVE'`, divergent scoring, `0.6 m/s` clamp (`server.ts` part in Wave 1 `backend-render`) | Static verification confirmed | Wave 2/3 unify scoring & propagate status |
| GIS-9 | P2 | 1 / 2 | In Progress | `googleRoutesService.ts`, `googleGeocodingService.ts`, `LocalHeatRiskMap.tsx`, `RealGoogleRegionalMap.tsx`, `municipalData.ts` | Null Island `(0,0)` init (Wave 1 `frontend-build`); vertex-only dist, empty geocoding call, unmatched `cityFilter`, `null°C` title | Static verification confirmed | Fix remaining items in Wave 2 |
| GIS-10 | P3 | 5 | Pending | Map components, `geoData.ts`, `healthcareWorkspaceService.ts`, `disasterData.ts`, `allIndiaDisasterService.ts` | 9 map components, duplicate ward/distance/region-tab helpers, unused `HEALTHCARE_FACILITIES`, in-memory stores | Static verification confirmed | Phase 5 dedupe & DB persistence |
| GIS-11 | P3 | 1 / 5 | In Progress | `RealtimeThermalHeatmap.tsx`, `spatialHeatmapService.ts`, `google*Service.ts`, `server.ts` | `AbortController` on pan/zoom (Wave 1 `frontend-build`); unbounded caches, Nominatim caching, duplicate weather fetch in `location-heat-check` | Static verification confirmed | Bounded LRU/TTL cache + dedupe in Wave 2/5 |
