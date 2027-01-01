# ThermaShield 360 — Phase 2 Real-Data Integrity & Deployment Hygiene Report

**Branch:** `feat/thermashield-remediation` (based on `main` @ `0c85196`)  
**Scope:** Wave 1 committed remediation (`34f98a6`, `52c0357`, `e2f3352`, `502a1cd`) + Wave 2 backend/deploy/config updates (`backend-render`).  
**Toolchain Note:** `node`, `npm`, `npx`, and `tsc` are **not installed** in this sandbox. All changes were verified statically (regex scans, `git diff --check`, JSON validation, delimiter balance checks, and Python 3.14 equivalence checks where applicable). Runtime/build verification commands are listed at the end and **must** be executed on Node 22 before merging to `main`.

---

## 1. Completed Real-Data Integrity & Backend Remediation

### Wave 1 (Committed)
- **`34f98a6` (`phase(0-1)`)** — Security hardening, role-based auth gates on mutating municipal/healthcare endpoints, fail-closed production CORS, bounded LRU/TTL rate limiting via `req.ip`, JSON 404 for unknown `/api/*` paths, baseline security headers, Nominatim 5s timeouts, coordinate range validation, CARTO key removal from frontend maps, CSP in `public/_headers`, honest `/api/intelligence/readiness`, `/api/db/status`, `/api/wards`, `/api/adaptive-response`, `/api/healthcare/location-heat-check`, `/api/disaster/area-weather`, broadened `demoSeed.ts` filters, and `authProfileService.ts` email-confirmation & onboarding allowlist fixes.
- **`52c0357` (`phase(2)`)** — Removed fabricated hospital bed counts, Sassoon Hospital default phone/address on unrelated Google Places results, synthetic offset protection centers, fake curved healthcare fallback routes, `UNVERIFIED_GENERAL_PLACE` misclassification (filtered out in `server.ts` `/api/citizen/my-risk` & `/api/protection/nearby`), BKC Mumbai coordinate typo (`18.0664` → `19.0664`), and hardcoded `'LIVE'` status in `humanImpactEngine.ts`.
- **`e2f3352` (`phase(3)`)** — Fixed WBGT 10m→2m wind profile & removed `"Liljegren"` claim, enforced Stull (2011) `Tw`, NWS two-step Heat Index, Bröde (2012) UTCI domain bounds (`OUT_OF_BOUNDS`), switched DNI→GHI (`shortwave_radiation`), added IMD coastal/2-consecutive-day/Warm Night logic, fixed UTC-hour indexing bug with `utc_offset_seconds`, removed T-7d ERA5 `"1991-2020"` mislabeling and fake anomaly subtraction, replaced `"HEATWAVE IS COMING"` seasonal climatology verdict, added bounded LRU caches and short negative TTLs.
- **`502a1cd` (`phase(4,6)`)** — Added zero-dependency NDMA SACHET CAP v1.2 client (`src/services/data/sachet/sachetCapClient.ts`), aligned `imdTypes.ts` with `api.imd.gov.in/api/v1/*`, kept `imdClient.ts` honestly `NOT_AVAILABLE`, and documented IMD prerequisites (`PHASE_6_IMD_INTEGRATION_REPORT.md`).

### Wave 2 (`backend-render` owned files — uncommitted pending coordinator commit)
1. **`server.ts`** — Added rate-limited `GET /api/alerts/official-sachet` (20 req/min/IP) wired to `fetchSachetAlerts` and `matchAlertsForLocation` with explicit official-warning provenance (`source: 'NDMA SACHET CAP v1.2'`, `warningType: 'OFFICIAL_BULLETIN'`, `distinctFromCalculatedRisk: true`) and honest status passthrough (`LIVE` / `NOT_MODIFIED_CACHED` / `BLOCKED` / `UNAVAILABLE` / `ERROR`). No fabricated fallback alerts. Verified `POST /api/municipal/actions/:id/status` and `POST /api/municipal/alerts` catch thrown DB errors cleanly (503 for `DataUnavailableError`, 500 otherwise).
2. **`.node-version`** [NEW] — Pinned to `22` to match `Dockerfile` (`node:22-alpine`).
3. **`package.json`** — Added `"engines": { "node": ">=22.0.0" }`, added `src/tests/scientificVectors.test.ts` to `test:unit`, and separated `test:providers` (`providerAvailabilityAndRecovery.test.ts`, which performs live network smoke checks). **Note on `dependencies`:** see Section 3 below for why `@google/genai` removal and moving frontend/build deps to `devDependencies` are deferred until `package-lock.json` can be regenerated with `npm install`.
4. **`tsconfig.json` & `tsconfig.server.json`** [NEW] — Split frontend (`src`, excluding `server.ts`, `src/server`, `src/tests`, with `"types": ["vite/client"]`) from backend/tests (`tsconfig.server.json` extending `tsconfig.json`, with `"types": ["node"]`). Kept existing strictness settings unchanged pending `tsc` execution on Node 22.
5. **`.env.example`** — Added missing documented variables (`ALLOW_DEMO_DATA`, `DISABLE_HMR`, `GOOGLE_PLACES_API_KEY`, `PROVIDER_REQUEST_TIMEOUT_MS`, `ALLOWED_ORIGIN_PATTERNS`, `VITE_ENABLE_DEMO_LOGIN`), clarified backend/frontend separation for `CARTO_API_KEY`, marked unused legacy variables explicitly as `# UNUSED (reserved / not wired in current code)`, and noted `COPERNICUS_CDS_API_KEY` is a diagnostics flag only.
6. **`render.yaml`** — Changed `buildCommand` to `npm ci --include=dev && npm run build` (ensures Vite/esbuild/TypeScript install even when `NODE_ENV=production`), removed unused backend `CARTO_API_KEY`, added `ALLOWED_ORIGIN_PATTERNS`, `GOOGLE_PLACES_API_KEY`, and `PROVIDER_REQUEST_TIMEOUT_MS`, and documented (without silently altering) the approval-gated `region: oregon` vs intended Singapore check and `plan: free` ephemeral-RAM / no-static-IPv4 constraints.

*(Wave 2 frontend UI scrub — `src/App.tsx`, contexts, sidebars, `PersonalHeatImpactCard`, `ThermalStressBlock`, `MunicipalCommandCenterPage`, `MunicipalSettingsPage`, `NearbyHealthcarePage`, `DataValidationCenter`, `SourceDataTable`, and `PHASE_1_IMPLEMENTATION_REPORT.md` — is owned separately by `@frontend-build`.)*

---

## 2. Explicit Data-Availability Boundaries (Honest `UNAVAILABLE` / `null`)

| Surface | Status Without External Feed / DB | Notes |
|---|---|---|
| Direct IMD API (`api.imd.gov.in`) | `NOT_AVAILABLE` | Requires IMD registration, API Key + JWT Bearer, and static outbound IPv4 (Render Free has none). |
| NDMA SACHET CAP v1.2 (`/api/alerts/official-sachet`) | `LIVE` / `NOT_MODIFIED_CACHED` / `BLOCKED` / `UNAVAILABLE` / `ERROR` | Official government bulletins only; live probe (2026-12-30) returned HTTP 200 HTML-rendered feed, no `ETag`. |
| Protection capacity (`/api/protection/nearby`) | `availableCapacity: null`, `openNow: null` when unknown | Google Places supplies locations, not live occupancy/capacity. |
| Protection summary (`/api/protection/summary`) | `available: false`, `dataStatus: 'UNAVAILABLE'`, `null` counts/gap | Demand/gap/fulfillment remain `null` (no validated demand model). |
| Healthcare bed/staff inventory | `UNAVAILABLE` / `null` until facility-entered | In-memory profile/settings/checklist reset on Render Free cold start; Supabase persistence is recommended. |
| Ward attributes outside curated Pune pilot | `null` (`profileAvailable: false`) | Never borrowed from nearest curated ward. |
| Seasonal climatology (8–12 months) | `SEASONAL_WARM_CLIMATOLOGY` (never `'HEATWAVE IS COMING'`) | Reanalysis normals (`2001-2020` NASA POWER), not official IMD `1991-2020` station normals. |
| Copernicus CDS (`COPERNICUS_CDS_API_KEY`) | Diagnostics flag only (`copernicusEra5Wired: false`) | Current ERA5 client uses Open-Meteo archive T-7d daily mean proxy. |

---

## 3. Deferred Lockfile-Synced Dependency Cleanup (`package.json` + `package-lock.json`)

- **Why deferred:** `package-lock.json` is `lockfileVersion: 3` and is not regenerated in this sandbox (no `npm`). Removing `@google/genai` (verified 0 imports across `server.ts`, `src/`, `index.html`, `vite.config.ts`) or moving frontend/build packages out of `dependencies` without regenerating `package-lock.json` would cause `npm ci` to fail with `EUSAGE` in both `Dockerfile` and `render.yaml`.
- **Dockerfile compatibility:** Verified `Dockerfile` Stage 1 (`builder`) runs `RUN npm ci` + `RUN npm run build` (before `NODE_ENV=production`), and Stage 2 (`runner`) sets `ENV NODE_ENV=production` + runs `RUN npm ci --omit=dev` copying only `dist/` and `server.js`.
- **Exact runtime imports verified in `server.ts`, `src/server/`, `src/services/`:** only `dotenv`, `express`, and `@supabase/supabase-js` (plus Node built-ins `fs`, `path`, `url`, `node:crypto`).
- **Action required on Node 22:**
  1. Remove unused `@google/genai` from `dependencies`.
  2. Move `@tailwindcss/vite`, `@types/leaflet`, `@vitejs/plugin-react`, `@vis.gl/react-google-maps`, `esbuild`, `leaflet`, `lucide-react`, `motion`, `react`, `react-dom`, `tsx`, `vite` to `devDependencies`.
  3. Run `npm install` to regenerate `package-lock.json`.
  4. Verify `docker build -t thermashield-360 .` and `npm ci --include=dev && npm run build`.

---

## 4. Required Approval-Gated & External Actions
1. **Rotate Google API key** exposed in git history commit `f00d264f174b74f0958cdd1ff1a5aaa39e5d7564` (5 files) and restrict replacement keys; rotate CARTO key previously committed in HEAD (removed in Wave 1).
2. **Confirm Render dashboard settings:** `ALLOWED_ORIGINS` (exact Cloudflare Pages origin), `FRONTEND_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `region` (`oregon` vs Singapore), and whether to upgrade off `plan: free` (ephemeral RAM + no static IPv4).
3. **Run Node 22 verification suite** before merging `feat/thermashield-remediation` → `main`:
   ```bash
   npx tsc --noEmit -p tsconfig.json
   npx tsc --noEmit -p tsconfig.server.json
   npm run build
   npm run test:unit
   npm run test:providers   # networked smoke check
   docker build -t thermashield-360 .
   ```
   *(Note: update `src/tests/heatwaveAndWeather.test.ts` 1-day `ORANGE` → `YELLOW` expectation if still asserting the pre-IMD-2-day behavior, as flagged by `@thermal-science`.)*
