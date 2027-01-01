# ThermaShield 360 — Execution Progress

- **PR #1 (`fix/real-data-integrity`):** Merged into `main` at `6ef19c3` (followed by `0c85196 deployment`).
- **Current remediation branch:** `feat/thermashield-remediation` (based on `main` @ `0c85196`). Nothing pushed to `origin`, nothing deployed, no live Supabase/Render/Cloudflare settings changed.

## Wave 1 Commits (on `feat/thermashield-remediation`)
- `34f98a6` — `phase(0-1)`: security hardening, fail-closed CORS, role-gated write routes, CSP headers, CARTO key removal, honest APIs, API JSON 404 catch-all.
- `52c0357` — `phase(2)`: removed fabricated hospitals/beds, synthetic Places/Geocoding fallbacks, fake curved healthcare route, BKC Mumbai coordinate typo (`18.0664` → `19.0664`), point-to-segment route distance, `MunicipalWardRealMap` fit bug.
- `e2f3352` — `phase(3)`: UTCI/HI/Tw/WBGT physics & domain-bound fixes, `wind10mTo2m`, IMD coastal/2-day/warm-night rules, GHI switch, IST/UTC-offset TZ fixes, ERA5 honest labeling, single-source fusion fix, bounded LRU caches.
- `502a1cd` — `phase(4,6)`: added NDMA SACHET CAP v1.2 client (`src/services/data/sachet/sachetCapClient.ts`), aligned IMD v1 types, documented IMD prerequisites.

## Wave 2 (in progress on `feat/thermashield-remediation`)
- Frontend UI fake-default scrubbing, lazy provider mounting, `DataValidationCenter`/`SourceDataTable` server-import decoupling, `PHASE_1_IMPLEMENTATION_REPORT.md`.
- Additive Supabase hardening migration SQL (not applied to production), `databaseService.ts`/`municipalData.ts`/`healthcareWorkspaceService.ts` fixes, `PHASE_4_DATABASE_AND_SACHET_REPORT.md`.
- `GET /api/alerts/official-sachet`, `package.json` Node 22 + `@google/genai` cleanup, `tsconfig.server.json`, `.node-version`, `.env.example`, `render.yaml`, `PHASE_2_REAL_DATA_INTEGRITY_REPORT.md`.
- `src/types.ts` union updates, `scientificVectors.test.ts`, offline test updates, `PHASE_3_SCIENTIFIC_VALIDATION_REPORT.md`.
- Dead-code deletion (`RegionalHeatMap.tsx`, `FutureRiskPage.tsx`), `src/lib/geoUtils.ts`, disaster static-string cleanup, doc refresh (`README.md`, `report.md`, `docs/*`), `PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md`.

## Verification Caveat
The remediation sandbox has **Python 3.14** and `psql` (no live DB), but **no `node`, `npm`, `npx`, `tsc`, `vite`, `docker`, or `supabase` CLI**. Static checks and Python numerical/regex/coordinate verifications were run; all Node `22.x` builds and tests (`npm run lint`, `npm run build`, `npm run test:unit`, browser/CSP/CORS checks) remain **PENDING** in a Node `22.x` environment before merging/deploying.

## Remaining Live / External Verification Items
1. Rotate the previously exposed CARTO basemap key (removed from HEAD) and any historical Google API keys if still active.
2. Run read-only Supabase live schema introspection queries (see `PHASE_0_READINESS_REPORT.md`) before applying any additive migration.
3. Run `npm ci && npm run lint && npm run build && npm run test:unit` on Node `22.x`.
4. Verify live Open-Meteo, NASA POWER, NOAA GEFS, OpenAQ, and NDMA SACHET responses from a networked environment.
5. Verify Render dashboard region (`oregon` vs Singapore) and configure `ALLOWED_ORIGINS` + `VITE_API_BASE_URL` for split hosting.
6. Confirm browser rendering, CSP headers, auth/email-confirmation flow, and role-gated write endpoints.
