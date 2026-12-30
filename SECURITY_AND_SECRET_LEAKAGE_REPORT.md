# Security & Secret Leakage Audit Report — ThermaShield 360

- **Branch / Commit audited:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)
- **Audit mode:** Static source code, config, and git-tracked file scan (offline; zero live calls to `api.imd.gov.in`; zero secret values printed, logged, or committed).
- **Files in scope:** `server.ts`, `src/services/data/imd/imdApiGateway.ts`, `src/services/data/imd/imdClient.ts`, `src/services/data/nasa/firms/firmsClient.ts`, `src/services/data/sachet/sachetCapClient.ts`, `src/services/data/openaq/openaqClient.ts`, `src/services/data/noaa/ncei/nceiClient.ts`, `src/services/data/google/googleMapsClient.ts`, `src/server/authMiddleware.ts`, `src/server/authProfileService.ts`, `src/server/envCheck.ts`, `src/server/googleGeocodingService.ts`, `src/server/googlePlacesService.ts`, `src/server/healthcareWorkspaceService.ts`, `.env.example`, `render.yaml`, `public/_headers`, `vite.config.ts`, `package.json`, `tsconfig.json`, `tsconfig.server.json`, and all 199 git-tracked files.

---

## Executive Summary

**Overall Security Posture: GOOD base hardening, with 1 P1 mass-assignment / demo-gate bypass, 2 P1/P2 API error/disclosure & config gaps, and multiple P2/P3 defense-in-depth findings.**

### Secret Leakage Verdict
- **Tracked `.env` files in HEAD:** Only `.env.example` (no `.env`, `.env.local`, `.env.production`).
- **Historical commits touching `.env` (excluding `.env.example`):** **0** commits found.
- **Hardcoded secrets in HEAD (`git grep` + full 199-file Python regex scan):**
  - Google API keys (`AIza...{35}`): **0 matches**
  - CARTO JWT / Bearer tokens (`eyJ...`): **0 matches**
  - AWS keys (`AKIA...`), PEM private keys, Supabase PATs (`sbp_...`), `sk-...` keys, 32-hex literals in code/config: **0 matches**
  - Hardcoded `IMD_API_KEY`, `IMD_PASSWORD`, `IMD_JWT_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `X-API-KEY`: **0 matches**
  - Raw or URL-encoded `NASA_FIRMS_MAP_KEY` inside URLs: **0 matches**
- **`SEC-FIRMS-1` verification:** **PASS** (with 1 P3 defense-in-depth note on `err.message`). `src/services/data/nasa/firms/firmsClient.ts:112` defines `publicSourceUrl` with `[REDACTED]` in place of `mapKey` and uses `publicSourceUrl` on every return path (`firmsClient.ts:153`, `178`, `206`, `223`, `258`). Neither raw nor percent-encoded `mapKey` appears in `sourceUrl` or `rawData.sourceUrl`.
- **Browser bundle isolation for IMD:** **PASS.** `imdApiGateway.ts` and `imdClient.ts` are imported only by server/test modules (`imdClient.ts`, `providerHealthService.ts`, `provenanceLedger.ts`, `imdIntegration.test.ts`). Zero frontend `VITE_IMD_*` references exist in application code (only the unit-test fixture string in `src/tests/deploymentReadiness.test.ts:29`).
- **Note on scan noise:** The initial broad pattern matched 3 placeholder template lines in `.env.example:58,61,101` (`your-google-maps-browser-key`, `your-google-maps-server-key`, `your-copernicus-cds-api-key`) — confirmed non-secret placeholders.

---

## Findings Ranked P0–P3

### P0 (Critical — Active secret leak / unauthenticated RCE / auth bypass)
**None found** in `HEAD d516a75`.

---

### P1 (High)

#### SEC-1 — Mass assignment & `ALLOW_DEMO_DATA` bypass in Healthcare workspace mutations
- **Evidence:**
  - `server.ts:2645-2648`: `POST /api/healthcare/workspace/profile` passes raw `req.body.updates` straight to `updateFacilityProfile(updates || {}, updatedBy)`.
  - `src/server/healthcareWorkspaceService.ts:1044-1051`: `const nextProfile = { ...facilityProfile, ...updates };` — an authenticated `healthcare` or `disaster_management` user can overwrite `isDemoMode: true`, `isEntered`, `updatedBy`, `lastEvaluated`, or inject arbitrary fields, bypassing the `process.env.ALLOW_DEMO_DATA !== 'true'` gate enforced on `POST /api/healthcare/workspace/demo-toggle` (`server.ts:2665`).
  - `server.ts:2715-2716` & `src/server/healthcareWorkspaceService.ts:1217-1223`: `POST /api/healthcare/workspace/settings` spreads arbitrary `req.body` keys directly onto the global `healthcareSettings` singleton.
  - Note: JS object spread does not pollute `Object.prototype`, so this is mass assignment / control-gate bypass / arbitrary state corruption (not classic prototype pollution).
- **Minimal fix:** Whitelist allowed scalar/field keys in both `updateFacilityProfile` and `updateHealthcareSettings` (mirroring `sanitizeOnboardingPayload` in `src/server/authProfileService.ts:56-77`), validate numeric bounds (`>= 0`, finite), and explicitly preserve server-controlled metadata (`isDemoMode`, `updatedBy`, `lastEvaluated`).

#### SEC-2 — IMD & SACHET proxy routes return HTTP 200 on upstream error/block
- **Evidence:**
  - `server.ts:2507` (`/api/imd/current`), `server.ts:2519` (`/api/imd/forecast`), `server.ts:2532` (`/api/imd/nowcast`):
    ```ts
    res.status(result.status === 'NOT_CONFIGURED' || result.status === 'MISSING_JWT' ? 503 : 200).json(result);
    ```
    When `result.status` is `'FAILED'` or `'BLOCKED'` (upstream HTTP 401/403/429/500/503, timeout, HTML error page, malformed JSON), the API responds **HTTP 200** with `data: null` / `station: null` / `districts: []`.
  - `server.ts:2563-2582` (`/api/alerts/official-sachet`): returns **HTTP 200** even when `result.status` is `'BLOCKED'`, `'UNAVAILABLE'`, or `'ERROR'` (`alerts: []`).
- **Impact:** Breaks monitoring, uptime probes, and client error handling; violates the repo's honest-status contract (never return HTTP 200 empty on provider failure).
- **Minimal fix:** Map `NOT_CONFIGURED`, `MISSING_JWT`, `FAILED`, `UNAVAILABLE`, `ERROR` → `503` (or `502` on upstream 5xx / `429` when upstream rate-limited) and `BLOCKED` → `502` (not `401`/`403` to avoid confusing user auth). Keep `VERIFIED`, `LIVE`, `NOT_MODIFIED_CACHED`, and `STALE` (with cached data) as `200`.

---

### P2 (Medium)

#### SEC-3 — Missing `Content-Security-Policy` on Express production static serving & inconsistent `X-Frame-Options`
- **Evidence:**
  - `public/_headers:3,7` sets `X-Frame-Options: SAMEORIGIN` and a `Content-Security-Policy` for Cloudflare Pages hosting.
  - `server.ts:106-116` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` — but **no `Content-Security-Policy`** when Express serves `dist/` directly (`server.ts:3455-3460`).
- **Minimal fix:** Emit the same baseline CSP header from `server.ts` middleware in production (matching `public/_headers:7`) and align `X-Frame-Options` (`DENY` vs `SAMEORIGIN`).

#### SEC-4 — Raw `err?.message` returned on HTTP 500 across 11 routes & unauthenticated diagnostics exposure
- **Evidence:**
  - `server.ts:362`, `804`, `1793`, `2878`, `2930`, `2943`, `2957`, `2970`, `2983`, `3001`, `3019` return `err?.message` directly to clients in HTTP 500 responses (could disclose internal database schema, Supabase error text, or upstream host details).
  - `server.ts:334-363` (`GET /api/health/diagnostics`) is unauthenticated and exposes `dbHealth.error` (`server.ts:339`) and provider configuration booleans (`server.ts:341-354`). It does **not** leak secret values.
  - **Good:** Zero `err.stack` leaks found anywhere in tracked `.ts`/`.tsx` files.
- **Minimal fix:** Return generic error strings on HTTP 500 (log details server-side only). Optionally gate `/api/health/diagnostics` behind `requireAuth` + `requireApprover` or strip `dbHealth.error` details in production.

#### SEC-5 — Weak `pathOverride` guard & unvalidated partial `lat`/`lon` in `imdApiGateway.ts`
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:535-538`:
    ```ts
    const safePath = options.pathOverride && options.pathOverride.startsWith('/api/')
      ? options.pathOverride
      : spec.defaultPath;
    ```
    Not currently reachable from HTTP routes (good — zero active SSRF), but `startsWith('/api/')` alone permits path traversal (`/api/../../public/ip.php`), query/fragment injection (`/api/v1/foo?bar=1`), or hitting `/api/oauth/token.php` with GET.
  - `src/services/data/imd/imdApiGateway.ts:563`: `if (options.lat !== undefined && options.lon !== undefined)` silently drops a single coordinate if only `lat` or only `lon` is provided.
- **Minimal fix:** Validate `pathOverride` against `/^\/api\/v1\/[a-z0-9_]+$/i` (no `..`, `?`, `#`, `\`, CR/LF) and assert `url.origin === new URL(baseUrl).origin`. Reject partial `(lat xor lon)` with HTTP 400 `ImdGatewayResult`.

#### SEC-6 — Missing `IMD_*` env vars & narrow secret-name regex in `envCheck.ts`
- **Evidence:**
  - `src/server/envCheck.ts:12-28` omits `IMD_API_KEY`, `IMD_EMAIL`, `IMD_PASSWORD`, `IMD_JWT_TOKEN`, `IMD_API_BASE_URL`, `IMD_TIMEOUT_MS`, and `ALLOWED_ORIGIN_PATTERNS`.
  - `src/server/envCheck.ts:47`: `/^VITE_.*(SERVICE_ROLE|IMD|SECRET)/i` catches `VITE_IMD_*`, `VITE_.*SERVICE_ROLE`, and `VITE_.*SECRET`, but misses `VITE_.*(PRIVATE_KEY|PASSWORD|TOKEN|MAP_KEY|NCEI|OPENAQ|FIRMS|JWT|CDS_API_KEY)`.
  - `render.yaml` omits all `IMD_*` variables (so IMD stays unconfigured unless added manually in Render UI) and retains unused vars (`COPERNICUS_CDS_URL`, `NASA_FIRMS_BASE_URL`, `OPENAQ_BASE_URL`, `NOAA_USER_AGENT`, `ECMWF_OPEN_DATA_BASE_URL`, `NASA_POWER_BASE_URL`, `VITE_OPEN_METEO_BASE_URL`).
- **Minimal fix:** Add the `IMD_*` entries (marked `secret: true` for key/email/password/jwt) and `ALLOWED_ORIGIN_PATTERNS` to `SERVER_ENV_SPECS`, and broaden the `VITE_` secret-name regex.

#### SEC-7 — Backend falls back to browser key `VITE_GOOGLE_MAPS_API_KEY`
- **Evidence:** `server.ts:346`, `src/services/data/google/googleMapsClient.ts:8`, `src/server/googleGeocodingService.ts:47`, `src/server/googlePlacesService.ts:52`.
- **Impact:** Encourages sharing one unrestricted key between browser and server instead of strict separation (HTTP-referrer-restricted browser key vs IP-restricted server key). Also causes misleading diagnostics (`googleMaps: true`) when only the browser key is set.
- **Minimal fix:** Remove `process.env.VITE_GOOGLE_MAPS_API_KEY` fallback from server-side services (or emit a clear warning in `envCheck.ts`).

---

### P3 (Low / Defense-in-Depth)

#### SEC-8 — Potential URL/key echo in `firmsClient.ts` `err.message` & unencoded `mapKey` path segment
- **Evidence:**
  - `src/services/data/nasa/firms/firmsClient.ts:111`: `mapKey` interpolated raw into `endpoint` without `encodeURIComponent(mapKey)`.
  - `src/services/data/nasa/firms/firmsClient.ts:254`: `errorMessage: err.message || 'FIRMS connection failure'` — while `sourceUrl` is properly redacted via `publicSourceUrl`, a network/proxy error message could theoretically echo the full request URL containing `mapKey`.
- **Minimal fix:** Use `encodeURIComponent(mapKey)` when constructing `endpoint`, and sanitize `err.message` by replacing `mapKey` (and `encodeURIComponent(mapKey)`) with `[REDACTED]` before storing/returning `errorMessage`.

#### SEC-9 — `imdApiGateway.ts` raw token-endpoint error message & baseUrl private-host guard
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:429`: `resolveJwtToken` returns raw `err.message` on exception.
  - `src/services/data/imd/imdApiGateway.ts:369-373`: `readBaseUrl()` validates `https://<host>(:<port>)` but does not reject loopback/RFC1918/metadata hosts (low risk since env-only).
  - `src/services/data/imd/imdApiGateway.ts:699-705`: `sourceUrl` is clean (credentials sent in `X-API-KEY` / `Authorization` headers only). Still, consider sanitizing `lastError` against any secret env values before returning.

#### SEC-10 — `authMiddleware.ts` Bearer whitespace parsing quirk
- **Evidence:** `src/server/authMiddleware.ts:30`: `const token = authHeader.split(' ')[1]?.trim();` returns `""` (401 fail-closed) on `Authorization: Bearer  <token>`.
- **Minimal fix:** Use `authHeader.slice('Bearer '.length).trim()` (safe fail-closed preserved).

#### SEC-11 — Static `IMD_JWT_TOKEN` expiry not inspected client-side
- **Evidence:** `src/services/data/imd/imdApiGateway.ts:436-438`: returns static `IMD_JWT_TOKEN` blindly without checking `exp` claim; relies on HTTP 401 from IMD.
- **Minimal fix:** Decode (do not trust for auth, just pre-flight check) base64url JWT `exp` claim if present and return `MISSING_JWT` with an explicit expired message when clearly past expiry.

#### SEC-12 — In-memory healthcare state shared across all authenticated users
- **Evidence:** `src/server/healthcareWorkspaceService.ts:37`, `72`, `85` — `facilityProfile`, `healthcareSettings`, and `operationalChecklist` are module-level singletons (non-persistent, wiped on Render free-tier spin-down, shared across tenants).
- **Minimal fix:** Move to Supabase tables scoped by `facility_id`/org before multi-hospital production rollout.

---

## Verified Controls (PASS)

| Control | Evidence | Verdict |
|---|---|---|
| No secrets / `.env` committed in HEAD or git history | Python scan (199 files) + `git log --all --stat` | PASS |
| No historical Google (`AIza...`) or CARTO JWT keys in HEAD | `git grep -E` across `HEAD` = 0 matches | PASS |
| `SEC-FIRMS-1` raw & encoded `sourceUrl` redaction | `firmsClient.ts:112,153,178,206,223,258` | PASS |
| IMD credentials server-only, never logged or in `sourceUrl` | `imdApiGateway.ts:394-475,584,619-623` | PASS |
| `/api/imd/status` exposes booleans & metadata only | `server.ts:2491-2500` | PASS |
| CORS fail-closed in production (no `*`, no wildcard `*.pages.dev`) | `server.ts:239-307` | PASS |
| All mutating workspace/auth/review routes gated with `requireAuth` + role/approver | `server.ts:2639-2720,3037-3185,3315-3355` | PASS |
| Self-elevation blocked + email confirmation checked | `authProfileService.ts:206-281` | PASS |
| Onboarding mass-assignment prevented | `authProfileService.ts:56-77` | PASS |
| Self-approval forbidden + atomic pending transition | `authProfileService.ts:568-606` | PASS |
| SACHET XXE protection (`DOCTYPE`/`ENTITY` rejected) + state/id regex | `sachetCapClient.ts:44-46,173-191,238-248` | PASS |
| SACHET single-pass XML entity decoder (no double unescape) | `sachetCapClient.ts:197-226` | PASS |
| Rate limiter uses `req.ip` (`trust proxy: 1`), bounded 5k keys | `server.ts:101,119-192` | PASS |
| Express JSON body limit (`1mb`) & `x-powered-by` disabled | `server.ts:100,104` | PASS |
| Zero `dangerouslySetInnerHTML` / `innerHTML` / `eval` / `new Function` / `err.stack` leaks | 199-file regex scan = 0 matches | PASS |
| Unknown `/api/*` returns JSON 404 (never SPA HTML 200) | `server.ts:3450-3453` | PASS |
| `IMD` `id` / `sid` / `lat` / `lon` validation | `imdApiGateway.ts:541-582` | PASS (minor partial lat/lon gap in SEC-5) |
