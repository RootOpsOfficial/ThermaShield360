# ThermaShield 360 — Extreme Heatwave Early Warning & Human Thermal Stress Index

> **SIH 2026 Solution:** SIH26083  
> **Core Principle:** Predict the Heat → Understand the Impact → Protect People → Verify the Outcome  
> **Target Audience:** Citizens, Outdoor Workforces, Municipal Corporations, Healthcare Grids, and Disaster Management Authorities (EOC).

---

## 1. System Architecture

ThermaShield 360 supports **split production hosting** (**Cloudflare Pages** frontend + **Render** Express API backend) as well as **single-service local/Docker execution** serving `dist/` from `server.js`.

```
┌─────────────────────────────────────────────────────────────────────────┐
│             FRONTEND (Cloudflare Pages — Vite React 19 SPA)             │
│  - React 19 + TypeScript + Tailwind CSS v4                              │
│  - 5 Operational Workspaces: Citizen, Worker, Municipal, Health, EOC    │
│  - Maps: Leaflet (OSM / optional CARTO) + optional Google Maps JS API   │
│  - Security headers & CSP via public/_headers                           │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ HTTPS + CORS (VITE_API_BASE_URL)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              BACKEND API (Render Web Service — Express 4)               │
│  - server.js (bundled via esbuild, Node 22.x)                           │
│  - Biometeorological Engine (empirical WBGT, Bröde UTCI, NWS Heat Index)│
│  - Provenance & Validation Ledger + Multi-Horizon Early Warning Ladder  │
│  - Rate limiting, fail-closed CORS, role-gated write endpoints          │
│  - Health Probes (/health, /api/health, /api/health/diagnostics)        │
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │                                 │
                    ▼                                 ▼
┌──────────────────────────────────┐   ┌──────────────────────────────────┐
│        SUPABASE CLOUD            │   │       EXTERNAL DATA FEEDS        │
│  - PostgreSQL + RLS              │   │  - Open-Meteo (model analysis)   │
│  - Auth (Email, OTP, PKCE OAuth) │   │  - ECMWF IFS / NOAA GFS (proxy)  │
│  - Role Profiles & Onboarding    │   │  - NOAA GEFS 14-day ensemble     │
│  - Institutional Review Desk     │   │  - ERA5 T-7d (Open-Meteo archive)│
│  - Municipal Actions & Alerts    │   │  - NASA POWER (2001–2020 normal) │
└──────────────────────────────────┘   │  - NDMA SACHET CAP v1.2 bulletins│
                                       │  - OpenAQ v3, NASA FIRMS         │
                                       │  - Optional Google Maps/Routes/  │
                                       │    Places/Geocoding APIs         │
                                       │  - IMD API v1: NOT CONNECTED*    │
                                       └──────────────────────────────────┘
```

\* Official **IMD API v1** (`https://api.imd.gov.in/public/index.php`) requires IMD API key + JWT + a single **static IPv4** whitelist (unavailable on Render Free, Railway Free, or Vercel Serverless). Official public heat bulletins are polled separately via **NDMA SACHET CAP v1.2** (`GET /api/alerts/official-sachet`).

### Supported Coverage & Known Limitations (Release Verification Notes)
- **Model vs Official:** Calculated WBGT, UTCI, Heat Index, and heatwave classifications are *model-derived* screening outputs — **not** official IMD declarations.
- **Climatological Baselines:** Departure-based heatwave checks use NASA POWER 2001–2020 MERRA-2 coarse reanalysis monthly normals, **not** IMD 1991–2020 daily station normals.
- **Curated Ward Profiles:** UHI offsets, built density, tree canopy, and vulnerability scores in `municipalData.ts` / `geoData.ts` are curated estimates, not live sensor readings. Areas outside the curated dataset return `null` (`profileAvailable: false`).
- **Google APIs Optional:** Maps fall back cleanly to free open basemaps (`ThermalRiskMap` with Leaflet + smooth canvas grid). Google Geocoding/Places/Routes telemetry reports `UNKNOWN` until real requests succeed.
- **Healthcare Contact Redaction:** Unauthenticated / Judge Preview reads of `GET /api/healthcare/workspace/profile` and `GET /api/healthcare/workspace/settings` redact private staff phone/email fields.
- **CSV / JSON / Printable SitRep:** Export utilities neutralize spreadsheet formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR).
- **Historical Reports:** Earlier `PHASE_*_REPORT.md` files reflect historical snapshots at their noted commits; always rely on current branch HEAD and executed test output.

---

## 2. Prerequisites

- **Node.js:** `22.x` (pinned in `.node-version` and `package.json` `engines`)
- **Package Manager:** npm v10+
- **Supabase Account:** PostgreSQL + Authentication project (apply `thermashield_360_final.sql` and `supabase-profiles-migration.sql`; treat `supabase-schema.sql` as legacy/frozen)

---

## 3. Environment Variables Reference

Copy `.env.example` to `.env` for local development. **Never** place secrets or service-role keys in any `VITE_*` variable — all `VITE_*` variables are compiled into the public browser bundle.

### A. Public Frontend Configuration (Cloudflare Pages — build time)

| Variable Name | Purpose | Required | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | Deployed Render backend origin (e.g. `https://thermashield360.onrender.com`) | Yes (split deploy) | Leave empty only for same-origin local/Docker |
| `VITE_SUPABASE_URL` | Supabase project URL | Yes (for auth) | Public project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon public key | Yes (for auth) | Protected by RLS |
| `VITE_GOOGLE_MAPS_API_KEY` | Browser Maps JavaScript key | Optional | Restrict by HTTP referrer in Google Cloud |
| `VITE_CARTO_API_KEY` | Optional CARTO basemap key | Optional | Falls back to OSM tiles if unset |
| `VITE_ENABLE_DEMO_LOGIN` | Enables Instant Demo buttons in **dev only** | Keep unset in prod | Ignored when `import.meta.env.DEV` is false |

### B. Server Configuration (Render — runtime secrets)

| Variable Name | Purpose | Required | Sensitivity |
|---|---|---|---|
| `PORT` | HTTP port to bind | Auto-injected | Public (default `3000`) |
| `NODE_ENV` | `production` or `development` | Yes in prod | Public |
| `ALLOWED_ORIGINS` | Comma-separated exact HTTPS frontend origins (e.g. your Cloudflare Pages URL) | **Yes in prod** | Server Config (CORS fails closed in prod if unset) |
| `FRONTEND_URL` | Optional single frontend origin for CORS | Optional | Server Config |
| `ALLOWED_ORIGIN_PATTERNS` | Optional comma-separated exact preview hostnames (HTTPS only) | Optional | Server Config |
| `SUPABASE_URL` | Supabase project URL for backend | Yes | Server Config |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key | Yes | **CRITICAL SECRET** |
| `GOOGLE_MAPS_API_KEY` | Server-side Google Routes, Places, Geocoding key | Optional | **SECRET** |
| `GOOGLE_PLACES_API_KEY` | Dedicated Places key (falls back to `GOOGLE_MAPS_API_KEY`) | Optional | **SECRET** |
| `NASA_FIRMS_MAP_KEY` | NASA VIIRS thermal anomaly key | Optional | **SECRET** |
| `OPENAQ_API_KEY` | OpenAQ v3 sensor key | Optional | **SECRET** |
| `NOAA_NCEI_TOKEN` | NOAA NCEI historical token | Optional | **SECRET** |
| `PROVIDER_REQUEST_TIMEOUT_MS` | Outbound provider request timeout | Optional | Default in client code |
| `COPERNICUS_CDS_API_KEY` | Reserved (CDS direct API is **not wired**; ERA5 uses Open-Meteo archive proxy) | Unused | **SECRET** |
| `DATA_MODE` | Keep `live` (never serve synthetic weather) | Yes | Default: `live` |
| `ALLOW_DEMO_DATA` | Test-only flag — keep unset in production | Keep unset | Server Config |

---

## 4. Local Development

```bash
# 1. Install dependencies (Node 22.x)
npm ci

# 2. Type-check
npm run lint

# 3. Run offline unit tests (requires Node 22 / tsx)
npm run test:unit

# 4. Optional live-network provider checks
npm run test:pipeline
npm run test:locations

# 5. Start unified dev server (http://localhost:3000)
npm run dev
```

---

## 5. Production Build & Start

1. `vite build` outputs the static SPA to `dist/`.
2. `esbuild server.ts` bundles the Express API to `server.js`.

```bash
npm run build
npm start
# Health check: http://0.0.0.0:3000/health
```

---

## 6. Cloud Deployment Guide (Split Hosting)

### A. Frontend — Cloudflare Pages
- **Build command:** `npm run build:client`
- **Build output directory:** `dist`
- **SPA fallback & security headers:** `public/_redirects` and `public/_headers` (CSP, HSTS, `Permissions-Policy`)
- **Build-time env vars:** `VITE_API_BASE_URL` (pointing to your Render HTTPS URL), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `VITE_GOOGLE_MAPS_API_KEY`, optional `VITE_CARTO_API_KEY` (leave `VITE_ENABLE_DEMO_LOGIN` unset).

### B. Backend — Render Web Service
- **Blueprint:** `render.yaml` (`buildCommand: npm ci && npm run build`, `startCommand: npm start`, `healthCheckPath: /health`)
- **Important:** `render.yaml` currently specifies `region: oregon` and `plan: free`. Verify your dashboard region matches your intended deployment region (e.g. Singapore). Free tier has cold starts (~50 s), ephemeral RAM, and no static egress IPv4 (required for official IMD API v1 whitelisting).
- **Required env vars on Render:** `NODE_ENV=production`, `ALLOWED_ORIGINS` (exact Cloudflare Pages origin), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus any optional provider keys.

### C. Docker (Single-Service Alternative)

```bash
docker build -t thermashield-360 .
docker run -p 3000:3000 --env-file .env thermashield-360
```

---

## 7. Google OAuth & Supabase Authentication Configuration

1. In **Google Cloud Console → Credentials → OAuth 2.0 Client ID**:
   - **Authorized JavaScript origins:** your Supabase URL (`https://<YOUR-PROJECT-REF>.supabase.co`), `http://localhost:3000`, and your Cloudflare Pages domain (`https://<YOUR-PAGES-DOMAIN>`).
   - **Authorized redirect URI:** `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`.
2. In **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://<YOUR-PAGES-DOMAIN>` (or `http://localhost:3000` locally).
   - **Redirect URLs:** include `http://localhost:3000/**`, `http://127.0.0.1:3000/**`, and `https://<YOUR-PAGES-DOMAIN>/**`.
   - Ensure email confirmation is enabled (institutional role promotion requires a confirmed email).

---

## 8. Official Warning Feeds: NDMA SACHET vs IMD API v1

- **NDMA SACHET CAP v1.2 (`GET /api/alerts/official-sachet`):** Live public bulletin feed parsed with strict XML/HTML guards, `ETag`/`If-None-Match` support, and bounded TTL caching. Returns honest statuses (`LIVE`, `NOT_MODIFIED_CACHED`, `BLOCKED`, `UNAVAILABLE`, `ERROR`) and never fabricates alerts.
- **IMD API v1 (`api.imd.gov.in`):** Currently **NOT CONNECTED**. Enabling it requires institutional registration, API key + JWT authentication, and a static outbound IPv4 address (e.g. NAT gateway / paid tier / VPS egress proxy).

---

## 9. Health Checks & Data Transparency

- `GET /health` — liveness probe (`{ "status": "ok", ... }`)
- `GET /api/health` — API health check
- `GET /api/health/diagnostics` — non-secret boolean env/DB status
- `GET /api/db/status` — Supabase configuration & connectivity check
- **Data honesty:** Weather values are **model analysis** (Open-Meteo / ECMWF / GFS proxy), not direct station observations. WBGT and UTCI are **model-derived approximations**. Hospitalization surge, mortality risk, demand, and protection-gap figures are reported as **`NOT AVAILABLE`** until validated datasets/models are connected.
