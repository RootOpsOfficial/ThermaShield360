# ThermaShield 360 — Pre-Deployment Checklist

- **PR #1 (`fix/real-data-integrity`):** Merged into `main` at `6ef19c3` (deployment baseline: `0c85196`).
- **Active remediation branch:** `feat/thermashield-remediation` (local; not pushed).
- **Split production topology:** Frontend on **Cloudflare Pages**, backend API on **Render** (`https://thermashield360.onrender.com`).

## Steps (in order)
1. **Verify on Node `22.x` (mandatory before merge):**
   ```bash
   npm ci
   npm run lint
   npm run build
   npm run test:unit
   ```
   *(Sandbox lacks Node/npm/tsc, so these were NOT run during remediation.)*
2. **Rotate credentials & confirm hygiene:**
   - Rotate the previously committed CARTO key (removed from HEAD in `34f98a6`) and any historical Google API keys if still active.
   - Ensure `VITE_ENABLE_DEMO_LOGIN` is **unset** on Cloudflare Pages.
   - Confirm no `service_role` or secret keys use a `VITE_` prefix.
3. **Review and merge branch:**
   - Inspect `git log --oneline main..feat/thermashield-remediation` and `git diff --stat main..feat/thermashield-remediation`.
   - Read `PHASE_0_READINESS_REPORT.md` through `PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md` and `THERMASHIELD_IMPLEMENTATION_TRACKER.md`.
   - Push and open a PR after Node `22.x` CI passes.
4. **Live Supabase verification (before running any migration):**
   - Take a backup (`pg_dump` or verify PITR).
   - Run the read-only introspection queries from `PHASE_0_READINESS_REPORT.md` to confirm whether `thermashield_360_final.sql` or `supabase-schema.sql` is live and whether legacy `DEMO_IMPORT` rows exist.
   - Review `supabase/migrations/20261230000001_phase4_additive_hardening.sql` and test on staging before applying to production with explicit approval.
5. **Cloudflare Pages (frontend):**
   - Build command: `npm run build:client`, output directory: `dist`.
   - Confirm `public/_redirects` and `public/_headers` (CSP/HSTS) apply cleanly and do not block Google Maps / Supabase / Render / OSM tiles.
   - Set `VITE_API_BASE_URL` to the exact Render HTTPS origin.
6. **Render (backend):**
   - Build command: `npm ci && npm run build`; start command: `npm start`; health check: `/health`.
   - Confirm dashboard region (`render.yaml` lists `oregon`; verify vs intended Singapore region).
   - Set `NODE_ENV=production` and `ALLOWED_ORIGINS` to the exact Cloudflare Pages origin (**CORS fails closed in production if unset**).
7. **IMD API v1 & NDMA SACHET:**
   - **NDMA SACHET CAP v1.2** (`GET /api/alerts/official-sachet`) requires no static IP or API key; verify live response after deploy.
   - **Official IMD API v1** remains **disabled** until IMD registration, API key + JWT, and a **static outbound IPv4** (not available on Render Free) are provisioned.
8. **Post-deploy smoke tests:**
   - `GET /health` and `GET /api/health` return `200 { status: "ok" }`.
   - `GET /api/db/status` reports real `isSupabaseConfigured` + connectivity.
   - Unknown `/api/does-not-exist` returns JSON `404` (not `index.html` `200`).
   - Unauthenticated `POST /api/municipal/alerts` and `POST /api/healthcare/workspace/profile` return `401`.
   - Verify no CORS or CSP errors across all 5 workspaces and hard-refresh deep links.

## Environment Variables
| Variable | Service | Required | Secret | Purpose |
|---|---|---|---|---|
| `SUPABASE_URL` | Render | Yes | No | Database connection |
| `SUPABASE_SERVICE_ROLE_KEY` | Render | Yes | **Yes** | Server-side DB operations |
| `ALLOWED_ORIGINS` | Render | **Yes in prod** | No | Exact HTTPS CORS origins (fails closed if unset) |
| `FRONTEND_URL` | Render | Optional | No | Single CORS origin |
| `ALLOWED_ORIGIN_PATTERNS` | Render | Optional | No | Exact preview hostnames (HTTPS only) |
| `GOOGLE_MAPS_API_KEY` | Render | Optional | Yes | Safe routes, Places, Geocoding |
| `GOOGLE_PLACES_API_KEY` | Render | Optional | Yes | Places (falls back to `GOOGLE_MAPS_API_KEY`) |
| `NASA_FIRMS_MAP_KEY` | Render | Optional | Yes | Thermal anomaly hotspots |
| `OPENAQ_API_KEY` | Render | Optional | Yes | Air quality sensors |
| `NOAA_NCEI_TOKEN` | Render | Optional | Yes | Historical climate token |
| `PROVIDER_REQUEST_TIMEOUT_MS` | Render | Optional | No | Outbound provider timeout |
| `COPERNICUS_CDS_API_KEY` | Render | Unused | Yes | Reserved (not wired; ERA5 uses Open-Meteo archive proxy) |
| `ALLOW_DEMO_DATA` | Render | Keep unset | No | Test-only |
| `PORT`, `NODE_ENV` | Render | Auto / `production` | No | Runtime |
| `VITE_API_BASE_URL` | Cloudflare Pages | Yes (split deploy) | No | Backend HTTPS origin |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Cloudflare Pages | Yes (for auth) | Public/RLS | Frontend auth |
| `VITE_GOOGLE_MAPS_API_KEY` | Cloudflare Pages | Optional | Public (restrict by referrer) | Map JS API |
| `VITE_CARTO_API_KEY` | Cloudflare Pages | Optional | Public | Optional CARTO basemap (OSM fallback if unset) |
| `VITE_ENABLE_DEMO_LOGIN` | Cloudflare Pages | Keep unset in prod | No | Dev-only demo buttons |

## Legacy Demo Seed Rows in Supabase (Manual, Backup First)
The backend filters legacy `DEMO_IMPORT` / demo IDs on read (`src/server/demoSeed.ts`), so they are not displayed. To archive/delete them manually, see the **commented** instructions in `supabase/migrations/20261230000001_phase4_additive_hardening.sql` (do not run without backup and approval).

## Remaining Known Limitations
- Node `22.x` builds, unit tests, and live provider checks have not yet been executed in this sandbox.
- Live Supabase schema, RLS policies, and row contents remain unverified read-only.
- Ward profiles in `src/server/geoData.ts` are unverified project estimates with approximate 4-vertex footprints.
- Mortality, hospitalization, demand, protection-gap, and street-level canopy models are not validated and report `NOT AVAILABLE`.
- `npm run lint` runs `tsc --noEmit` only (no ESLint configuration yet).
