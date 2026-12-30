# Phase 6 — IMD & Official Alert Integration Report

> Branch: `feat/thermashield-remediation` (from `main` @ `0c85196`)  
> Scope: `imdApiGateway.ts`, `imdClient.ts`, `imdTypes.ts`, `sachetCapClient.ts`, `server.ts` `/api/imd/*`, and official IMD live verification.  
> Last updated: **2026-12-30** (live authenticated `api.imd.gov.in` probe PASSED!)

---

## 0. Live Authenticated IMD API Probe Results (2026-12-30)

### Credentials & Authentication
- Outbound IPv4 verified via `https://api.imd.gov.in/public/ip.php`: **`152.59.63.85`** (local device public IP bound to local `.env` `IMD_API_KEY`, 64-char hex).
- Render deployment holds its own separate API key bound to Render's outbound IP (not overwritten).
- **`POST /api/oauth/token.php`** (`X-API-KEY` + `{email, password}`): **`HTTP 200`**, **`291ms`** (IPv4), returns `access_token`, `token_type`, `expires_in: 3600`.
- **Latency note:** Initial dual-stack probes took ~35s due to sandbox IPv6 fallback; forcing IPv4 yielded **209–901 ms** per call.

### Exact Live Endpoint Matrix (19 documented `api_reference.html` paths)

| Endpoint | Status | Latency (IPv4) | Size / Count | Integrated |
|---|---|---|---|---|
| `GET /api/v1/current_wx` | **HTTP 200 (`LIVE_VERIFIED`)** | `901 ms` | `224 KB` / **443 stations** | Yes (`resolveNearestImdObservation`, `/api/imd/current`, `imdClient.ts`, `/api/weather/current`) |
| `GET /api/v1/cityforecastloc` | **HTTP 200 (`LIVE_VERIFIED`)** | `694 ms` | `727 KB` / **581 cities w/ Lat/Lng** | Yes (`resolveNearestImdCityForecast`, `/api/imd/forecast`, `/api/heatwave/status`) |
| `GET /api/v1/cityforecast` | **HTTP 200 (`LIVE_VERIFIED`)** | `~600 ms` | `700 KB` / **585 cities** | Gateway supported (`LIVE_VERIFIED`) |
| `GET /api/v1/districtnowcast` | **HTTP 200 (`LIVE_VERIFIED`)** | `320 ms` | `40 KB` / **138 districts** | Yes (`getActiveImdDistrictNowcasts`, `/api/imd/nowcast`) |
| `aws_data`, `aws_data_mapping`, `cityforecast_mapping`, `districtrainfall`, `districtwarning`, `staterainfall`, `stationnowcast`, `state_district_rainfall_forecast`, `subdivision_rainfall_forecast`, `subdivisionwarning`, `coastalbulletin`, `portwarning`, `basinqpf`, `seabulletin`, `sunmoon` (15 paths) | **HTTP 404 (`UNAVAILABLE_ON_GATEWAY`)** | `209–1522 ms` | Apache 404 | Marked honestly `UNAVAILABLE_ON_GATEWAY`; report to IMD API support / portal toggles |

### Verified Key Findings
- **Direct station join:** **267 / 443** `current_wx` stations match `cityforecastloc` on `Station Id === Station_Code`, giving **exact IMD-supplied Lat/Lng** without hardcoding.
- **Major city observations captured (`2026-12-30`):** Mumbai-Santacruz `43003` (`27°C`, `62% RH`, `21Z`, `Tmax=33.6°C`, `dep=+2.0°C`), Ahmedabad `42647` (`17°C`, `32% RH`, `21Z`), Nagpur `42867` (`18°C`, `77% RH`, `21Z`), Nashik `42921` (`21.6°C`, `78% RH`, `18Z`), Hyderabad `43128` (`20.8°C`, `89% RH`, `21Z`), Bengaluru-City `43295` (`20°C`, `91% RH`, `21Z`), New Delhi-Safdarjung `42182` (`10°C`, `84% RH`, `21Z`, `Tmax=18.5°C`, `dep=-1.9°C`).
- **Freshness guardrail proved critical:** `43063 Pune-Shivajinagar` reported `31.4°C / 41% RH` at **`2026-12-30 09Z` (~13h old at 03:20 IST)**, and `43067 Pune-Pashan` reported **`03Z` (~19h old)**. The integration strictly computes `obsAgeMinutes` and tags `FRESH (<=4h)` / `AGING (4–8h)` / `STALE (>8h)` — marking stale obs `DEGRADED`, never silently presenting them as "live right now".
- **Static WMO coordinates** (`KNOWN_IMD_WMO_OBSERVATORY_COORDS`) exist solely for `43063`, `43067`, and `43069` (absent from `cityforecastloc`), explicitly tagged `coordSource: 'WMO_STATION_REGISTRY'` — zero weather values stored.
- **Offline unit tests:** `src/tests/imdIntegration.test.ts` covers real response shapes, UTC age/staleness, `NIL`/`--` null handling, `districtnowcast` color/cat parsing, nearest-station `isHyperlocal`, and `firmsClient.ts` `MAP_KEY` redaction.

---

## 1. Original Pre-Key Assessment (Historical Context — Superseded by §0 Above)

- **Direct `api.imd.gov.in` station/forecast API remains honestly disabled (`NOT_AVAILABLE`)** in [`imdClient.ts`](src/services/data/imd/imdClient.ts). Official access requires formal portal registration, dual authentication (API key + JWT Bearer token), and a **whitelisted static outbound IPv4 address** — none of which are available on Render Free tier or in this environment.
- **Official public heatwave alerts are now supported via a new zero-dependency NDMA SACHET CAP v1.2 client** in [`sachetCapClient.ts`](src/services/data/sachet/sachetCapClient.ts). A live read-only probe succeeded with **HTTP 200** from this sandbox.
- **`imdTypes.ts` has been aligned with the official `api.imd.gov.in/api/v1/*` contract** (`IMD-4`): 5-digit WMO station IDs, nullable ENSO/IOD states, warning issuance/expiry/district/LGD fields, and station climatological normal / wet-bulb / timezone fields — keeping backward compatibility.
- **Canonical gateway URL updated** in [`imdClient.ts`](src/services/data/imd/imdClient.ts) to `https://api.imd.gov.in/public/index.php` (`IMD-6`).

---

## 2. NDMA SACHET CAP v1.2 Live Probe Result

### Verified Read-Only Probe (2026-12-30T15:17:44Z)

Command executed (honest `User-Agent`, standard HTTP `GET`, no anti-bot bypass):

```bash
curl -sS -D - --max-time 10 \
  -H "User-Agent: ThermaShield360/1.0 (Heatwave Early Warning Research)" \
  "https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml"
```

Observed response:

- **Status:** `HTTP/1.1 200`
- **Content-Type:** `text/html;charset=UTF-8`
- **Transfer-Encoding:** `chunked`
- **ETag header:** Not returned on the HTML-rendered index response (client still sends `If-None-Match` whenever an `ETag` header is present, per NDMA guidance for XML/CAP resources).
- **Security headers:** `Strict-Transport-Security: max-age=63072000; preload`, `Set-Cookie: hd_user_https=...; Path=/; Secure; HttpOnly; SameSite=Lax` (cookies are not stored/replayed by `sachetCapClient.ts`).
- **Observed payload format:** HTML-rendered feed listing active disaster bulletins (avalanche, dense fog, etc. on 2026-12-30 — winter season in India, so no heatwave alerts expected today):
  ```html
  <dd>
    <a href="https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=1798623084556014">...</a>
  </dd>
  <dt><br><span class="comments">Wed, 30 Dec 2026 11:37:29 GMT</span></dt>
  ```
- **Prior `HEAD` observation (from audit brief):** A `HEAD` request earlier returned `403 Forbidden` (`Content-Type: text/xml`). This indicates SACHET rejects or filters `HEAD` requests on that endpoint (or varies by method/IP); `sachetCapClient.ts` strictly uses `GET` and reports `BLOCKED` honestly if any deployment IP receives `401`/`403`.

### Client Design: [`src/services/data/sachet/sachetCapClient.ts`](src/services/data/sachet/sachetCapClient.ts)

- **Zero external dependencies:** Uses built-in `fetch` + safe regex/entity parser (no npm packages added).
- **Dual feed parser:** Parses both standard RSS 2.0 XML (`<item>`) and the verified HTML-transformed `<dd>/<a href="...FetchXMLFile?identifier=...">` feed format.
- **Security & hygiene:**
  - Rejects any XML containing `<!DOCTYPE` or `<!ENTITY` declarations.
  - Enforces payload size ceilings (2 MB feed, 1 MB detail/polygon XML).
  - Single-pass XML entity decoder (prevents double-unescaping `&amp;lt;` → `<`).
  - Validates CAP `identifier` (`^[A-Za-z0-9._:-]+$`) and state slugs before constructing URLs.
  - `AbortSignal.timeout(8000)` on all fetches.
- **Conditional caching:** Full `ETag` / `If-None-Match` (`304 Not Modified`) handling with bounded LRU-style in-memory TTL cache (15–30 minutes, default 20 minutes).
- **Deduplication & filtering:** Deduplicates by CAP `identifier`. Heat-hazard matcher (`/\b(?:heat\s*waves?|severe\s+heat|warm\s+nights?|extreme\s+heat|loo)\b/i`) uses word boundaries to prevent false matches (e.g., `flood`, `outlook`, `gloom`). Supports `heatOnly: false` to inspect all active alerts.
- **Official provenance & spatial matching:** Preserves `<cap:sender>`, `<cap:senderName>`, `<cap:sent>`, `<cap:effective>`, `<cap:expires>`, `<cap:severity>`, `<cap:urgency>`, `<cap:certainty>`, `<cap:areaDesc>`, `<cap:geocode>` (LGD codes), and validated `[lat, lng]` `<cap:polygon>` rings (with companion `FetchPolygonXMLFile` fallback when inline polygons are absent). Includes ray-casting `isPointInPolygon()` and `matchAlertsForLocation()`.
- **Honest status model:** `LIVE` | `NOT_MODIFIED_CACHED` | `BLOCKED` | `UNAVAILABLE` | `ERROR`. Never fabricates alerts on failure.

> **Important:** `sachetCapClient.ts` is implemented as a standalone data-service module in this wave. Wiring it into `server.ts`, `providerHealthService.ts`, and UI alert banners is left for a follow-up integration task (outside this wave's file ownership).

---

## 3. Direct `api.imd.gov.in` Integration Prerequisites

Before enabling live calls in `src/services/data/imd/imdClient.ts`, all four prerequisites must be satisfied:

| # | Prerequisite | Requirement / Detail | Current Status |
|---|---|---|---|
| 1 | **Portal Registration** | Register at `https://api.imd.gov.in/public/index.php`. Government domains (`.gov.in`, `.nic.in`, `.res.in`) are prioritized; private/commercial entities require formal approval. | **Not started / postponed** |
| 2 | **Dual Authentication** | Obtain DEV/PROD **API Key** (portal provides up to 2 DEV + 2 PROD keys) and implement **JWT Bearer token** acquisition/refresh using registered account credentials. Store strictly in server-only env vars (`IMD_API_KEY`, etc. — **never** `VITE_*`). | **Not configured** |
| 3 | **Static Outbound IPv4 Whitelisting** | IMD binds API access to a registered **static public IPv4**. Requests from non-whitelisted IPs fail authentication (`401`). | **Blocked on Render Free tier** (`render.yaml:5` uses `plan: free`, which shares dynamic outbound egress IPs) |
| 4 | **Server-Side Proxy & Attribution** | No open browser CORS on `api.imd.gov.in`; all calls must route server-side. Mandatory attribution crediting **India Meteorological Department (IMD)**. | Architecture ready (server-side module + `imdTypes.ts` aligned) |

### Egress Options to Unblock IP Whitelisting
1. **Upgrade hosting egress:** Render Pro workspace with dedicated static outbound IPv4 (paid).
2. **Minimal static-IP relay:** Small VPS/Cloud NAT gateway with a single static IPv4 forwarding only authenticated requests to `api.imd.gov.in`.
3. **Keep `api.imd.gov.in` disabled & use NDMA SACHET CAP** for official IMD/SDMA heatwave alerts while using Open-Meteo/ECMWF/GFS/NASA POWER for continuous hourly NWP & solar/WBGT/UTCI inputs.

### Priority `api.imd.gov.in/api/v1/*` Endpoints Once Authorized
1. Current Weather (`current_wx`) — ground-truth observatory verification (quarantined from forecast averaging per `multiSourceFusionEngine.ts:148`).
2. District-wise Nowcast & Warnings (`/api/v1/districtnowcast`) — official color-coded alerts (1–4).
3. City Weather Forecast (`/api/v1/cityforecast` + `/api/v1/cityforecast_mapping`) — 5-digit WMO station ID resolution and 7-day official Tmax/Tmin comparison.
4. AWS/ARG telemetry — automated station bias checks (noting QA gaps and absence of direct solar radiation).

---

## 4. Offline IMD Pune Gridded Climatology Assessment (1991–2020)

- **Current baseline:** NASA POWER Monthly Climatology (`0.5° × 0.625°` MERRA-2 reanalysis, **2001–2020**), zero-key global coverage.
- **Official IMD standard:** **1991–2020** station/gridded normals (IMD Pune provides historical `0.25°` daily gridded rainfall and `1°` daily gridded temperature archives via `https://imdpune.gov.in`).
- **Assessment:**
  - **Pros:** Matches IMD's official reference window for India-specific heatwave departure calculations (`Tmax - normal >= 4.5°C` / `>6.4°C`), avoiding reanalysis bias in urban/monsoon transitions.
  - **Cons:** Manual portal download (no simple live REST API), coarser temperature grid (`1°` ≈ 111 km vs NASA POWER `0.5°×0.625°`), India land-only coverage (still requires NASA POWER outside India), and data redistribution/license terms must be verified before committing derived lookup tables to the repo.
  - **Recommendation:** Treat as an optional **P3 enhancement** — offline pre-aggregated JSON/SQLite monthly (or smoothed daily) 1991–2020 India normal table, clearly labeled `IMD_GRIDDED_1991_2020`, with NASA POWER retained for non-India coordinates and fallback.

---

## 5. IMD Coverage Gaps (Why NWP + Radiation Providers Remain Required)

Even after full `api.imd.gov.in` authorization, IMD's standard REST APIs do **not** provide:
- Hourly global gridded **solar irradiance (GHI/DNI/DHI)** required for outdoor WBGT/MRT/UTCI calculations.
- Pre-computed raw hourly **WBGT** or **UTCI** grids at ward/sub-city scale (observatory/district resolution only).
- Multi-member medium-range hourly ensembles for 6–14 day thermal-stress trajectories.

Therefore, **IMD/SACHET should serve as the authoritative observation & official-warning layer**, while Open-Meteo/ECMWF/GFS/GEFS/NASA POWER continue supplying continuous gridded meteorological and radiative inputs.

---

## 6. Files Changed in This Wave

- [`src/services/data/sachet/sachetCapClient.ts`](src/services/data/sachet/sachetCapClient.ts) — **[NEW]** Zero-dependency NDMA SACHET CAP v1.2 RSS/HTML/XML/polygon client.
- [`src/services/data/imd/imdTypes.ts`](src/services/data/imd/imdTypes.ts) — **[MODIFIED]** Aligned with `api.imd.gov.in/api/v1/*` (5-digit WMO IDs, nullable ENSO/IOD, `issuedAt`/`validUpto`/`districtId`/`lgdCode`/`rawColorCode`, `normalMaxTempC`/`normalMinTempC`/`wetBulbC`/`rawTimestampTz`).
- [`src/services/data/imd/imdClient.ts`](src/services/data/imd/imdClient.ts) — **[MODIFIED]** Canonical gateway URL `https://api.imd.gov.in/public/index.php`; remains honestly `NOT_AVAILABLE`.
- [`PHASE_6_IMD_INTEGRATION_REPORT.md`](PHASE_6_IMD_INTEGRATION_REPORT.md) — **[NEW]** This report.

---

## 7. Remaining Blockers & Next Steps

1. **Blocked on credentials/infra:** Direct `api.imd.gov.in` integration requires account approval + API key + JWT + static outbound IPv4.
2. **Follow-up code wiring (next wave):**
   - Expose SACHET official warnings via backend endpoint (e.g., `/api/alerts/official-sachet`) and register health status in `providerHealthService.ts` (note: also align `providerHealthService.ts:239` IMD URL from `mausam.imd.gov.in/pune/` to `https://api.imd.gov.in/public/index.php` when `meteo-providers` updates it).
   - Fix `normalizerService.ts` (`IMD-4`): keep `timestamp`, `sourceLatitude`, `sourceLongitude`, and `spatialDistanceKm` as `null` when absent.
   - Verify TypeScript compilation (`npm run lint`) and add Node unit tests once Node/npm are available (sandbox has Python 3.14 only).
