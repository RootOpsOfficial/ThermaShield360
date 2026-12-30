# Phase 5 — Quality, Performance, Hygiene & Documentation Report

**Branch:** `feat/thermashield-remediation` (from `main` @ `0c85196`)  
**Scope:** Wave 1 (`34f98a6`, `52c0357`, `e2f3352`, `502a1cd`) + Wave 2 quality, dead-code removal, utility deduplication, documentation accuracy, and deferred consolidation roadmap.

---

## 1. Wave 1 & Wave 2 Quality / Performance / Hygiene Changes

### A. Dead Code Removed (Zero-Import Verified)
| Deleted File | Evidence | Notes |
|---|---|---|
| `src/components/disaster/RegionalHeatMap.tsx` | `grep -rn RegionalHeatMap src/ server.ts index.html` → 0 imports | Replaced by `RealGoogleRegionalMap.tsx`; removed hardcoded Pune SVG paths & `"Tier-3 Surge"` badge. |
| `src/pages/FutureRiskPage.tsx` | `grep -rn FutureRiskPage src/ server.ts index.html` → 0 imports | Unused 6-line wrapper; `App.tsx` `case 'future':` renders `EarlyWarningHeatwavePage` directly. |

*Retained intentionally:* `src/components/data/ProvenanceTable.tsx` is actively imported by `src/components/data/DataValidationCenter.tsx` (L23) and `src/pages/ThermalStressPage.tsx` (L3). Retained as a documented re-export wrapper around `SourceDataTable`.

### B. Shared Utilities & Static Data Cleanup
- **`src/lib/geoUtils.ts` [NEW]:** Exports shared Haversine `calculateDistanceKm()`, `isValidLatLng()`, and `isValidIndiaCoord()` (bounds `6..38°N, 68..98°E`).
- **`src/data/allIndiaDisasterService.ts`:** Replaced distorted Euclidean `Math.hypot` degree distance (`GIS-10`) with `calculateDistanceKm()` from `src/lib/geoUtils.ts`. Scrubbed leftover unverified `"IMD Doppler"`, `"IMD NWP Model"`, `"IMD MesoNet"`, and `"Survey of India"` strings (`IMD-3`) while keeping `disasterSanitizer.ts` compatibility intact.
- **`src/data/disasterData.ts`:** Scrubbed leftover unverified `"IMD ..."` and `"Survey of India"` strings (`IMD-3`) without altering exported symbols or `disasterSanitizer.ts` behavior.
- **Wave 1 GIS & Performance fixes (`52c0357`, `e2f3352`, `34f98a6`):**
  - Fixed BKC Mumbai landmark coordinate (`18.0664` → `19.0664`, ~111 km error).
  - Replaced vertex-only route proximity check with `pointToSegmentDistanceKm()` in `googleRoutesService.ts` and guarded `'MOST PROTECTION POINTS'` label.
  - Added bounded TTL/LRU caches across `healthcareService.ts` (500), `googlePlacesService.ts` (200), `googleGeocodingService.ts` (500), `spatialHeatmapService.ts` (200), `weatherService.ts` (500), `climatologyBaseline.ts` (500), `openMeteoLimiter.ts` (500), `openaqClient.ts` (200), and rate-limit store in `server.ts` (5,000).
  - Added `AbortController` cancellation on pan/zoom in `RealtimeThermalHeatmap.tsx` and 5 s timeouts on Nominatim calls in `server.ts`.
  - Fixed `MunicipalWardRealMap.tsx` `didFitRef.current = fitKey` bug (re-fits on city switch) and relabeled 4-vertex rectangles honestly as `"approximate ward footprint (unverified)"`.
  - Fixed `GoogleThermalGisMap.tsx` React Rules-of-Hooks violation, removed synthetic 4-box heat polygons, and removed hardcoded CARTO key literals from `LocalHeatRiskMap.tsx` and `RealtimeThermalHeatmap.tsx`.
  - Removed unused `HEALTHCARE_FACILITIES` imports from `placesService.ts` and `healthcareService.ts`.

### C. Documentation Refreshed
- **`README.md`:** Updated for split Cloudflare Pages + Render hosting, Node `22.x`, removed hardcoded Supabase project ref, documented fail-closed `ALLOWED_ORIGINS` / `VITE_API_BASE_URL` / `VITE_ENABLE_DEMO_LOGIN`, clarified unused `COPERNICUS_CDS_API_KEY`, and distinguished **NDMA SACHET CAP v1.2** from unconfigured **IMD API v1**.
- **`report.md`:** Removed non-existent file citations (`src/server/biometeorology.ts`, `src/server/puneWardsGeo.ts`, `/api/weather/heatmap-points`), removed false `"Liljegren"` / `"Steadman Apparent Temperature"` / live Pune microclimate / exact-boundary claims, and documented actual model-derived approximations honestly.
- **`docs/THERMASHIELD_EXECUTION_PROGRESS.md` & `docs/THERMASHIELD_PRE_DEPLOYMENT_CHECKLIST.md`:** Updated PR #1 status (merged to `main` at `6ef19c3`), current branch (`feat/thermashield-remediation`), Node `22.x` pending verification, and live Supabase/Render checks.

---

## 2. Static Checks Executed in Sandbox
- Zero-import verification via `grep -rn` before deleting `RegionalHeatMap.tsx` and `FutureRiskPage.tsx`.
- Wave 1 Python 3 coordinate validation:
  - `src/data/allLocations.ts`: 191 entries, `outsideIndia=[]`, `cityOutliers(>50km)=[]`
  - `src/server/geoData.ts`: 52 wards, 27 landmarks, 58 lat/lng pairs, `outsideIndia=[]`, `cityOutliers(>50km)=[]` (BKC fixed)
- Wave 1 Python 3 `pointToSegmentDistanceKm` check: midpoint 100 m north of 2 km segment → `vertex_only=1.059km` (missed) vs `segment=0.100km` (caught).
- Leftover-claim grep & delimiter balance checks on edited files.

---

## 3. Deferred Consolidation Roadmap (Post-Phase 5)
1. **Consolidate Map Components (9 → 2):** Merge `PuneWardMap.tsx` into `MunicipalWardRealMap.tsx`; retire `InteractiveGisMap.tsx` once Protection view uses the shared Leaflet base; unify `LocalHeatRiskMap.tsx` and `LocationHeatRiskMap.tsx` into one reusable Leaflet risk-map component alongside `RealtimeThermalHeatmap.tsx` (and optional `GoogleThermalGisMap.tsx` / `RealGoogleRegionalMap.tsx` adapter).
2. **Modularize `server.ts` (~3,000 lines):** Split routes into Express routers by workspace (`routes/citizen.ts`, `routes/healthcare.ts`, `routes/municipal.ts`, `routes/disaster.ts`, `routes/providers.ts`, `routes/auth.ts`) with centralized Zod/schema validation.
3. **Unify Ward & Location Catalogs:** Replace duplicate hardcoded ward lists in `src/server/healthcareWorkspaceService.ts` (Nashik, Mumbai, Delhi, Nagpur, Bengaluru, Ahmedabad) and unused `HEALTHCARE_FACILITIES` in `src/server/geoData.ts` with a single canonical registry (eventually backed by official municipal GeoJSON/GIS data). Deduplicate `REGION_TABS` / `REGION_CATEGORIES` (currently in `allIndiaDisasterService.ts`, `HealthcareLocationSelector.tsx`, `LocationHeatRiskMap.tsx`) and reuse `src/lib/geoUtils.ts` in `geoData.ts` (and backend services).
4. **Prune Sanitized Scenario Data:** Once disaster tests confirm no dependency on static names inside `RAW_REGIONAL_JURISDICTIONS`, strip all dead numeric scenario fields from `src/data/disasterData.ts` and `src/data/allIndiaDisasterService.ts` so only geographic identity/centroids remain in source.
5. **Persist Workspace State:** Move in-memory `facilityProfile` / `operationalChecklist` (`healthcareWorkspaceService.ts`) and `actionsStore` / `alertsStore` fallbacks (`municipalData.ts`) fully to Supabase scoped by organization/facility ID.
6. **Add ESLint + Automated CI:** Configure ESLint + GitHub Actions running typecheck, build, offline unit tests, and secret scanning on every PR.

---

## 4. Exact Node 22.x Verification Commands (NOT Executed in Sandbox)

> **Important:** This sandbox does **not** have `node`, `npm`, `npx`, `tsc`, `vite`, `docker`, or `supabase` CLI installed. **None** of the commands below have been executed yet and **must** be run in a Node `22.x` environment (or CI) before merging to `main`:

```bash
# Verify Node version
node -v   # expected: v22.x

# Clean install
npm ci

# Type-check frontend & server
npm run lint
npx tsc -p tsconfig.server.json --noEmit

# Production build (client + bundled server)
npm run build

# Offline unit & scientific vector tests
npm run test:unit

# Optional live-network provider & location verification
npm run test:providers
npm run test:pipeline
npm run test:locations

# Docker build smoke test
docker build -t thermashield-360 .
```
