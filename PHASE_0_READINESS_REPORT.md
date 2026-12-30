# ThermaShield 360 — Phase 0 Readiness Report

> **Date:** 2026-12-30  
> **Scope:** Baseline verification, environment/credential matrix, live-state gaps, deployment posture, blockers, and required approvals prior to Wave 1+ remediation.  
> **Safety Note:** No secret values are included anywhere in this document. No destructive database or git history actions were executed.

---

## 1. Verified Repository & Branch Baseline

| Attribute | Verified Value |
|---|---|
| Repository | `RootOpsOfficial/ThermaShield360` (`https://github.com/RootOpsOfficial/ThermaShield360.git`) |
| Working Branch | `feat/thermashield-remediation` (created from `main`) |
| Base Commit | `0c85196` (`deployment` — empty Cloudflare Pages trigger commit on top of PR #1 merge `6ef19c3`) |
| Prior PR Merge | `6ef19c3` (`Merge pull request #1 from RootOpsOfficial/fix/real-data-integrity`, head `d5e7f52`) |
| Working Tree (at Phase 0 start) | Clean (`nothing to commit, working tree clean`) |
| Other Branches | `main`, `origin/main`, `origin/fix/real-data-integrity` |
| Tracked `.env` Files | `.env.example` only (`.gitignore` excludes `.env`, `.env.*`, `*.key`, `*.pem`, `service-account*.json`) |

---

## 2. Sandbox Toolchain Status

| Tool | Status | Impact |
|---|---|---|
| `python3` | **Installed** (`Python 3.14.11`) | Available for static checks and independent math verification |
| `psql` | **Installed** (`psql (PostgreSQL) 18.7`) | Available for local SQL syntax/inspection (no live Supabase connection configured) |
| `node` | **MISSING** | Blocks `npm start`, `tsx` scripts, runtime smoke tests |
| `npm` / `npx` | **MISSING** | Blocks installs, `npm run lint`, `npm run build`, `npm run test:unit` |
| `tsc` | **MISSING** | Blocks TypeScript type-checking (`tsc --noEmit`) |
| `vite` | **MISSING** | Blocks client bundle verification |
| `docker` | **MISSING** | Blocks `Dockerfile` build/boot verification |
| `supabase` CLI | **MISSING** | Blocks local Supabase DB replay / migration dry-run |

> [!WARNING]
> Because `node`/`npm`/`tsc`/`vite`/`docker`/`supabase` are unavailable in this sandbox, **no JS/TS compilation, build, unit test suite, or Docker image build can be executed here.** All TypeScript/React changes must be verified on a Node 22.x dev machine or CI runner before merging to `main`.

---

## 3. Environment Variable Matrix (Names Only — No Values)

| Variable | Service / Scope | Required | Secret | Used By Code? | Notes |
|---|---|---|---|---|---|
| `SUPABASE_URL` | Render (backend) | **Yes** | No | Yes (`src/server/supabase.ts`, `envCheck.ts`) | Falls back to `VITE_SUPABASE_URL` on server if unset |
| `SUPABASE_SERVICE_ROLE_KEY` | Render (backend) | **Yes** | **Yes** | Yes (`src/server/supabase.ts`, `envCheck.ts`) | Must NEVER use `VITE_` prefix or reach browser |
| `VITE_SUPABASE_URL` | Cloudflare Pages (build) | For Auth UI | No | Yes (`src/lib/supabase.ts`) | Hardcoded fallback removed in Wave 1 (`FE-1`/`DB-9`) |
| `VITE_SUPABASE_ANON_KEY` | Cloudflare Pages (build) | For Auth UI | Public anon | Yes (`src/lib/supabase.ts`) | Protected by Supabase RLS; must be guarded when unset |
| `VITE_API_BASE_URL` | Cloudflare Pages (build) | **Yes** (split deploy) | No | Yes (`src/lib/api.ts`) | Required when frontend (CF Pages) & backend (Render) use different origins |
| `ALLOWED_ORIGINS` | Render (backend) | **Recommended** | No | Yes (`server.ts`) | Comma-separated exact origins for CORS allowlist |
| `FRONTEND_URL` | Render (backend) | Optional | No | Yes (`server.ts`) | Single origin for CORS allowlist |
| `GOOGLE_MAPS_API_KEY` | Render (backend) | Optional | **Yes** | Yes (`google*Service.ts`, `placesService.ts`) | Server-side geocoding, routes, places |
| `GOOGLE_PLACES_API_KEY` | Render (backend) | Optional | **Yes** | Yes (falls back to `GOOGLE_MAPS_API_KEY`) | Added to `envCheck.ts` in Wave 1 (`BE-7`) |
| `VITE_GOOGLE_MAPS_API_KEY` | Cloudflare Pages (build) | Optional | Public (restrict by HTTP referrer) | Yes (`GoogleThermalGisMap.tsx`, `RealGoogleRegionalMap.tsx`) | Restrict in Google Cloud Console |
| `VITE_CARTO_API_KEY` | Cloudflare Pages (build) | Optional | Public (restrict if used) | Yes (`LocalHeatRiskMap.tsx`, `RealtimeThermalHeatmap.tsx`, `MunicipalWardRealMap.tsx`) | Hardcoded key literal removed in Wave 1 (`FE-2`/`GIS-5`) |
| `CARTO_API_KEY` | Render (backend) | Unused | Optional | No | Candidate for removal from `render.yaml`/`.env.example` |
| `NASA_FIRMS_MAP_KEY` | Render (backend) | Optional | **Yes** | Yes | Satellite thermal anomalies |
| `OPENAQ_API_KEY` | Render (backend) | Optional | **Yes** | Yes (`openaqClient.ts`) | OpenAQ v3 (`X-API-Key`; v2 retired Jan 31, 2025) |
| `COPERNICUS_CDS_API_KEY` | Render (backend) | Unused currently | **Yes** | **No** (checked in diagnostics only) | `era5Client.ts` proxies Open-Meteo archive instead |
| `NOAA_NCEI_TOKEN` | Render (backend) | Optional | **Yes** | Yes | Historical GHCN-Daily climate data |
| `PROVIDER_REQUEST_TIMEOUT_MS` | Render (backend) | Optional | No | Yes | Added to `envCheck.ts` in Wave 1 (`BE-7`) |
| `DATA_MODE` | Render (backend) | Optional | No | Diagnostics label (`live`) | Keep `live` in production |
| `ALLOW_DEMO_DATA` | Render (backend) | Keep unset | No | Test-only switch | Flagged as warning in `envCheck.ts` if `true` in production |
| `VITE_ENABLE_DEMO_LOGIN` | Dev only | Keep unset in prod | No | Wave 1 `AuthContext.tsx`/`LoginPage.tsx` | Demo login gated behind `DEV && === 'true'` |
| `PORT` / `NODE_ENV` | Render | Injected / `production` | No | `server.ts` | Binds `0.0.0.0:$PORT` |
| `DATA_GOV_IN_*`, `*_REFRESH_INTERVAL_MS`, `*_BASE_URL`, `NOAA_USER_AGENT` | `.env.example` / `render.yaml` | Unused/Defer | Mixed | Mostly unused | Tracked for cleanup under `BE-7` |

---

## 4. Credential Rotation Checklist (User Action Required)

> [!CAUTION]
> **Rotation Status: NOT CONFIRMED** for both keys below. Values are intentionally omitted.

- [ ] **CARTO Basemaps API Key (EXPOSED IN HEAD before Wave 1 remediation)**
  - Locations at base `0c85196`: `src/components/LocalHeatRiskMap.tsx:176-178`, `src/components/RealtimeThermalHeatmap.tsx:143-145`.
  - Actions: Rotate/revoke key in CARTO dashboard → update `VITE_CARTO_API_KEY` in Cloudflare Pages (if still using CARTO tiles) → verify Wave 1 removes literals from HEAD (`git grep` check).
- [ ] **Google API Key (`AIza*` — EXPOSED IN GIT HISTORY)**
  - History: Added in commit `f00d264`, removed from HEAD in commit `7a12864` (0 matches in HEAD `0c85196`).
  - Actions: Rotate/revoke key in Google Cloud Console → issue separate restricted browser (`VITE_GOOGLE_MAPS_API_KEY`, HTTP referrer-restricted) and server (`GOOGLE_MAPS_API_KEY`, IP/API-restricted) keys → decide whether `git filter-repo` history scrub is required (only with explicit team coordination and backup).
- [ ] **Audit confirmation:** No `.env`, `.pem`, `.key`, `service-account*.json`, or HS256 JWT secrets were found in git history.

---

## 5. Supabase Live Database State — Unverified Items & Introspection SQL

The following **could NOT be verified read-only from the repository**:
1. Whether project `pdrcrtlihvscwzzmrbqn` was initialized with `supabase-schema.sql` (legacy), `thermashield_360_final.sql` (canonical candidate), or both (causing silent `IF NOT EXISTS` drift).
2. Whether `postgis` and `uuid-ossp` extensions are enabled.
3. Live columns, enums, unique constraints, indexes, triggers (especially on `auth.users`), and active RLS policies (`pg_policies`).
4. Whether legacy `DEMO_IMPORT` seed rows (`ward-21..05`, `al-1..3`, `act-1..4`, `cw-01..08`, 2011 demographics) remain in live tables.
5. Current contents of `institutional_approval_configs` (whether `rootopsofficial@gmail.com` or other approvers are configured).
6. Backup / Point-in-Time Recovery (PITR) status and Supabase Auth settings (`email_confirmed_at` enforcement, redirect URLs).

### Read-Only Introspection SQL (Safe to Run in Supabase SQL Editor)

```sql
-- 1. Extensions
SELECT extname, extversion FROM pg_extension WHERE extname IN ('postgis', 'uuid-ossp');

-- 2. Tables in public schema
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;

-- 3. Detect schema drift: legacy supabase-schema.sql vs thermashield_360_final.sql
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'wards', 'ward_demographics', 'civic_protection_assets',
    'municipal_action_queue', 'municipal_alerts', 'healthcare_facilities',
    'weather_observations', 'weather_forecasts', 'ward_risk_snapshots',
    'profiles', 'user_onboarding', 'institutional_access_requests',
    'institutional_approval_configs'
  )
ORDER BY table_name, ordinal_position;

-- 4. Enum labels
SELECT t.typname, e.enumlabel
FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder;

-- 5. Unique constraints & indexes
SELECT conname, conrelid::regclass AS table_name, pg_get_constraintdef(c.oid)
FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
WHERE n.nspname = 'public' AND contype IN ('p', 'u')
ORDER BY table_name, conname;

-- 6. RLS status & policies
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

-- 7. Auth triggers on auth.users
SELECT tgname, tgrelid::regclass, pg_get_triggerdef(oid)
FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal;

-- 8. Non-destructive legacy demo row counts (verify before any cleanup)
SELECT 'wards_demo' AS check_name, COUNT(*) FROM wards WHERE verified_status = FALSE
UNION ALL SELECT 'alerts_demo_ids', COUNT(*) FROM municipal_alerts WHERE id IN ('al-1','al-2','al-3')
UNION ALL SELECT 'actions_demo_ids', COUNT(*) FROM municipal_action_queue WHERE id IN ('act-1','act-2','act-3','act-4')
UNION ALL SELECT 'assets_demo_ids', COUNT(*) FROM civic_protection_assets WHERE legacy_id ~ '^cw-0[1-8]$';

-- 9. Institutional approval config summary (verify approver configuration)
SELECT role, role_label, array_length(authorized_approver_emails, 1) AS approver_count, auto_approve_domains, updated_at
FROM institutional_approval_configs ORDER BY role;
```

---

## 6. Deployment Posture Review (Render & Cloudflare Pages)

### Render (`render.yaml`)
- **Region:** `oregon` (note: pre-deployment checklist mentioned verifying whether dashboard uses `oregon` or `singapore`).
- **Plan:** `free` — **no static outbound IPv4**, which blocks IP-whitelisted official `api.imd.gov.in` calls directly from Render free tier (`IMD-6`). Also subject to cold-start spin-down (~50 s).
- **Build command:** `npm install && npm run build` (recommend switching to `npm ci && npm run build` for reproducible builds under `BE-7`).
- **Health check:** `/health` (OK).
- **CORS:** Must configure exact `ALLOWED_ORIGINS` (Cloudflare Pages production URL) before deploying Wave 1 fail-closed CORS (`BE-4`).
- **Env hygiene:** `render.yaml` lists unused `CARTO_API_KEY`, `COPERNICUS_CDS_*`, `ECMWF_OPEN_DATA_BASE_URL`, etc., and omits `GOOGLE_PLACES_API_KEY` and `PROVIDER_REQUEST_TIMEOUT_MS`.

### Cloudflare Pages (`public/_headers`, `public/_redirects`, `src/lib/api.ts`)
- **Routing:** Hash-based SPA routing (`#login`, `#citizen/*`, etc.). `public/_redirects` has `/* /index.html 200` (verify no loop warning on CF Pages; Wave 1 adds explicit `/api/*` JSON 404 on Render and `text/html` error detection in `src/lib/api.ts`).
- **Headers:** Pre-Wave 1 `public/_headers` lacked CSP, HSTS, and `Permissions-Policy`; Wave 1 removes inline `window.process` shim and external `unpkg.com` Leaflet CSS to support strict CSP (`FE-4`).
- **Required CF Pages build env:** `VITE_API_BASE_URL` (pointing to Render backend), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, plus optional restricted `VITE_GOOGLE_MAPS_API_KEY` / `VITE_CARTO_API_KEY`.
- **Leftover config:** `vercel.json` remains in repo root — remove or document if unused.

---

## 7. Blockers & Required User Approvals

| Item | Type | Required Action |
|---|---|---|
| Missing Node/npm/tsc/vite/docker/supabase in sandbox | Technical blocker | Run `npm ci && npm run lint && npm run build && npm run test:unit` and `docker build` on a Node 22.x host/CI before merging |
| Exposed CARTO & Google `AIza*` keys | Security approval | Rotate both keys immediately; confirm if `git filter-repo` history cleanup is wanted |
| Live Supabase schema drift (`SS` vs `TF`) | DB approval | Run Section 5 introspection SQL and verify backup/PITR before authoring any additive migration |
| Legacy `DEMO_IMPORT` row cleanup | Destructive DB approval | Backup + verify zero FK dependencies before any `DELETE` |
| `ALLOWED_ORIGINS` & `VITE_API_BASE_URL` prod values | Config action | Confirm exact Cloudflare Pages & Render production URLs before deploying fail-closed CORS |
| Official IMD API (`api.imd.gov.in`) | External access | Requires `.gov.in`/approved account + API key + JWT + static egress IPv4 (upgrade Render plan or static-IP proxy). **Alternative ready now:** NDMA SACHET CAP v1.2 (public RSS/XML, no IP whitelist) |

---

## 8. Immediate Next Actions

1. **Wave 1 completion & review:** Finish all Wave 1 edits on `feat/thermashield-remediation` (security/CORS/auth/hooks/CARTO/CSP/readiness docs).
2. **User actions (parallel):** Rotate CARTO & Google keys; run Section 5 read-only Supabase introspection SQL; confirm `ALLOWED_ORIGINS` & `VITE_API_BASE_URL`.
3. **Node 22.x verification:** Execute `npm run lint`, `npm run build`, `npm run test:unit`, and `docker build` outside this sandbox.
4. **Wave 2+:** Real-data integrity & mock removal (`GIS-1..3`, `GIS-6..7`, `FE-7`, `MET-5`), scientific/meteorological fixes (`SCI-1..9`, `MET-2..8`, `IMD-1..5`), Supabase additive migrations + RLS tightening (`DB-2`, `DB-4..8`), and NDMA SACHET CAP v1.2 integration.
