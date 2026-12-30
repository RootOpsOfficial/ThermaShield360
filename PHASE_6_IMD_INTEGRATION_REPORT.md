# Phase 6 — IMD & Official Alert Integration Report

> Branch: `feat/thermashield-remediation` (from `main` @ `0c85196`)  
> Scope: `sachetCapClient.ts`, `imdTypes.ts`, `imdClient.ts`, and official IMD integration readiness assessment.  
> Verification date: 2026-12-30

---

## 1. Executive Summary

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
