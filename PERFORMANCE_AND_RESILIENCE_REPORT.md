# Performance & Resilience Audit Report — ThermaShield 360

- **Branch / Commit audited:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)
- **Audit mode:** Static analysis of backend gateway, caching, concurrency, timeouts, error semantics, and build/test configuration (Node/npm not installed locally; offline resilience test suite drafted at `src/tests/imdResilience.test.ts` for Node 22 CI).
- **Files in scope:** `src/services/data/imd/imdApiGateway.ts`, `src/services/data/imd/imdClient.ts`, `src/services/normalization/normalizerService.ts`, `server.ts`, `src/services/data/providerHealthService.ts`, `src/services/validation/provenanceLedger.ts`, `src/services/data/openMeteoLimiter.ts`, `src/services/data/openMeteo/openMeteoClient.ts`, `src/services/data/openaq/openaqClient.ts`, `src/services/data/nasa/firms/firmsClient.ts`, `src/services/data/nasa/power/nasaPowerClient.ts`, `src/services/data/noaa/ncei/nceiClient.ts`, `src/services/data/sachet/sachetCapClient.ts`, `src/server/weatherService.ts`, `src/server/googleGeocodingService.ts`, `src/server/googlePlacesService.ts`, `package.json`, `tsconfig.json`, `tsconfig.server.json`, `render.yaml`, `vite.config.ts`.

---

## Executive Summary

The backend demonstrates strong foundational engineering: Express 4 async error wrapping (`server.ts:216-234`), single-flight deduplication on `imdApiGateway` and `openMeteoLimiter`, honest stale-cache preservation of `observedAt` / `retrievedAt`, bounded in-memory rate limits, and JSON 404 fallback on unknown `/api/*`.

However, **several concrete P1/P2 resilience defects** exist around **cache poisoning on HTTP 200 JSON error objects**, **unbounded response bodies**, **un-cleared `Promise.race` timers**, **single-slot location cache thrashing**, **missing HTTP 429 backoff**, and **`refresh=true` single-flight bypass**.

---

## Findings Ranked P0–P3

### P1 (High)

#### RES-1 — HTTP 200 JSON error objects are cached as `VERIFIED` for up to 2 hours (Cache Poisoning)
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:689-705`: after checking `res.ok` and `ct.includes('json')`, `fetchImdGatewayEndpoint` caches **any** parsed JSON as `status: 'VERIFIED'` for up to `CITY_FORECAST_BULK_TTL_MS = 2 * 60 * 60 * 1000` (2 hours!) without checking `Array.isArray(data)` (for bulk endpoints) or API-level `{ error / status: 'error' }` envelopes.
  - `parseImdCurrentWxList`, `parseImdCityForecastList`, `parseImdDistrictNowcastList` (`imdApiGateway.ts:878, 916, 968`) silently return `[]` when `rawList` is not an array.
- **Impact:** If IMD returns HTTP 200 `{ "error": "rate limit" }` or `{ "message": "Invalid token" }`, the gateway caches an empty "VERIFIED" result for 10 min – 2 hours, wiping out stale good data and hiding the outage.
- **Minimal fix:** Accept an optional `validatePayload?: (data: unknown) => boolean` option on `fetchImdGatewayEndpoint` (or check `Array.isArray(data)` for `current_wx`, `cityforecast`, `cityforecastloc`, `district_nowcast`). When invalid, fail without overwriting any existing cached entry, falling back to `STALE` if available.

#### RES-2 — No response body size limit in `imdApiGateway.ts` (OOM risk on Render 512 MB)
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:418` (`token.php`) and `695` (`res.json()`): unbounded JSON parsing.
  - Contrast with `src/services/data/sachet/sachetCapClient.ts:41-42` which defines `MAX_FEED_BYTES = 2MB` and `MAX_XML_BYTES = 1MB`.
- **Impact:** A malfunctioning upstream or error proxy returning a huge response can exhaust memory on the Render free-tier container.
- **Minimal fix:** Check `Content-Length` header and read via bounded stream/text ceiling (e.g., 5 MB for bulk IMD feeds, 64 KB for `token.php`) before `JSON.parse`.

#### RES-3 — HTTP error-code mismatch on `/api/imd/*` & `/api/alerts/official-sachet`
- **Evidence:** `server.ts:2507, 2519, 2532` (returns HTTP 200 for `FAILED`/`BLOCKED`) and `server.ts:2563` (returns HTTP 200 for `BLOCKED`/`UNAVAILABLE`/`ERROR`). Also tracked as `SEC-2`.
- **Impact:** Masks real upstream outages from health monitors and frontends expecting non-2xx on failure.

---

### P2 (Medium)

#### RES-4 — `Promise.race(..., 4000ms)` timer leaks & orphaned 15–30s upstream calls
- **Evidence:**
  - `server.ts:1565-1568` (`GET /api/weather/current`) and `server.ts:1845-1848` (`GET /api/heatwave/status`):
    ```ts
    await Promise.race([
      resolveNearestImdObservation(lat, lng),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]);
    ```
  - The 4,000 ms `setTimeout` is **never cleared** when IMD resolves early (retains timer closures for 4 seconds on every request).
  - When the 4 s timeout wins, the underlying `fetchImdGatewayEndpoint` keeps running up to `15s * 2 + 400ms = 30.4s` (because `REQUEST_TIMEOUT_MS` defaults to `15000` at `imdApiGateway.ts:346` and `MAX_RETRIES = 1` at `348`).
  - `/api/weather/current` and `/api/heatwave/status` silently omit `imdObservation` / set `imdOfficialDeparture: null` on timeout with no provenance indicator distinguishing "timeout" vs "unconfigured" vs "distant station".
- **Minimal fix:** Use a helper `withTimeout(promise, ms)` that calls `clearTimeout(timer)` in `finally`. (Keep the shared single-flight bulk fetch un-aborted so the cold cache finishes warming for the next caller, OR pass an optional caller-level `timeoutMs` cap.) Optionally include `imdStatus: 'TIMEOUT' | 'NOT_CONFIGURED' | 'OK' | 'NO_NEARBY_STATION'`.

#### RES-5 — Staggered 401 refresh thundering herd & lost token-refresh error details
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:400-405`: `if (!forceRefresh && cachedJwt ...)` is skipped whenever `forceRefresh = true`.
  - If Request A gets 401 and refreshes `cachedJwt` at t=100ms, Request B (which sent the old token before t=100ms) receives 401 at t=120ms and calls `resolveJwtToken(true)` — triggering a **redundant** `POST /api/oauth/token.php` mint!
  - `src/services/data/imd/imdApiGateway.ts:653-661`: if `resolveJwtToken(true)` fails (returns `{ token: null, error }`), the error is discarded and execution falls through to return `BLOCKED` with a generic message.
  - Note: `refreshedOn401` properly prevents an infinite 401 loop (at most 1 refresh per request).
- **Minimal fix:** Pass `rejectedToken` to `resolveJwtToken(forceRefresh, rejectedToken)` — if `cachedJwt && cachedJwt.token !== rejectedToken && cachedJwt.expiresAtMs - JWT_REFRESH_BUFFER_MS > Date.now()`, reuse the freshly minted token immediately! When refresh fails, include `fresh.error` in the returned `errorMessage`.

#### RES-6 — `JWT_REFRESH_BUFFER_MS` (5 min) causes per-request token minting if `expires_in <= 300`
- **Evidence:** `src/services/data/imd/imdApiGateway.ts:349, 400, 422`:
  ```ts
  const ttlSec = typeof json.expires_in === 'number' && json.expires_in > 60 ? json.expires_in : 3600;
  ```
  If IMD returns `expires_in: 120..300`, `expiresAtMs - 300_000 > Date.now()` is immediately `false` on the very next call, hammering `token.php` on every request.
- **Minimal fix:** Use `const bufferMs = Math.min(JWT_REFRESH_BUFFER_MS, Math.floor((ttlSec * 1000) * 0.2));` so the refresh buffer is always strictly smaller than the token TTL.

#### RES-7 — No `429` backoff / `Retry-After` / cooldown & `token.php` lacks content-type / safe JSON parsing
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:663-686`: HTTP `429` breaks immediately with no `Retry-After` handling, no domain cooldown (unlike `openMeteoLimiter.ts:106-109`), and no retry/negative cache. Under load, every request continues hitting `api.imd.gov.in`.
  - `src/services/data/imd/imdApiGateway.ts:418`: `resolveJwtToken` calls `await res.json()` without checking `content-type` or safe JSON parsing (HTML 200 error page throws raw `SyntaxError`).
  - `src/services/data/imd/imdApiGateway.ts:690`: `if (!ct.includes('json'))` is overly loose.
  - `src/services/data/imd/imdApiGateway.ts:695`: malformed JSON throws inside the `try` block and is **retried** once after 400ms (amplifying broken upstream responses).
- **Minimal fix:** Parse JSON via `safeParseJson` (from `clientUtils.ts`) + tighten content-type check to `/\b(?:application|text)\/(?:[\w.+-]+\+)?json\b/i`; do NOT retry `SyntaxError`/non-JSON; add a bounded `imdCooldownUntil` obeying `Retry-After` (capped e.g. 60s) on HTTP 429.

#### RES-8 — `bypassCache` (`?refresh=true`) bypasses single-flight deduplication & loses stale fallback
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:615, 738`: when `bypassCache` is `true`, `inFlightRequests` is skipped and `cached` is forced to `undefined` (`609`).
  - Concurrent `?refresh=true` requests (up to 6/min per IP × many IPs) trigger parallel 727 KB `cityforecastloc` + 224 KB `current_wx` downloads, and if the refresh fails, even an existing valid snapshot in `gatewayCache` is ignored.
- **Minimal fix:** Keep single-flight deduplication active for concurrent `bypassCache` requests (only skip reading the TTL cache, still share an active flight via `inFlightRequests`) and keep `existingCached` available for stale fallback on error.

#### RES-9 — Single-slot location cache thrashing & missing single-flight in `providerHealthService` and `provenanceLedger`
- **Evidence:**
  - `src/services/data/providerHealthService.ts:15-17, 89-93`: single global `cachedHealth` / `lastHealthCheckKey` — two concurrent users in different cities thrash the cache and re-probe all 11 providers (no `inFlight` Map either!).
  - `src/services/validation/provenanceLedger.ts:69-71, 88-96`: identical single-slot `activeLedger` / `lastIngestKey` thrash + no single-flight.
  - `server.ts:539` (`/api/intelligence/readiness`): calls `fetchWeatherData(lat, lng)` AND THEN `checkAllProvidersHealth(lat, lng, false)` (which runs 4×150ms = 600ms stagger + 6 parallel providers including IMD). Worst-case cold-cache latency can exceed 30s.
- **Minimal fix:** Replace single-slot cache variables with bounded LRU `Map<string, ...>` (e.g., max 50 locations) + `inFlight` `Map<string, Promise<...>>` in both `providerHealthService.ts` and `provenanceLedger.ts`.

#### RES-10 — `package.json` `lint` skips backend & tests; `tsconfig.server.json` inherits `DOM` lib
- **Evidence:**
  - `package.json:16`: `"lint": "tsc --noEmit"` uses `tsconfig.json`, which explicitly **excludes** `server.ts`, `src/server`, and `src/tests` (`tsconfig.json:31-36`). There is no `lint:server` script invoking `tsconfig.server.json`!
  - `tsconfig.server.json:1-15`: extends `tsconfig.json` and overrides `types: ["node"]`, but inherits `"lib": ["ES2022", "DOM", "DOM.Iterable"]`, allowing accidental DOM globals in Node backend code.
  - Note: all scripts currently referenced in `package.json` point to existing files. New `src/tests/imdResilience.test.ts` awaits coordinator wiring into `test:unit`.
- **Minimal fix:** Add `"lint:server": "tsc -p tsconfig.server.json --noEmit"` and run both in `"lint"`, and set `"lib": ["ES2022"]` in `tsconfig.server.json`.

#### RES-11 — `openAqClient` negative cache overwrites valid stale data; `render.yaml` free-tier constraints
- **Evidence:**
  - `src/services/data/openaq/openaqClient.ts:24-28, 119, 139, 342`: `setOpenAqCache(cacheKey, errPayload)` unconditionally overwrites a previously valid operational payload with a 15s error entry on transient failure (unlike `openMeteoLimiter.ts:199-211`).
  - `render.yaml:10`: `plan: free` spins down on idle (wiping `gatewayCache`, `cachedJwt`, rate-limit stores, and in-memory healthcare state) and provides **no static outbound IPv4**, which breaks IMD `X-API-KEY` IP whitelisting in direct production deploys.
- **Minimal fix:** Only write negative cache entries in `setOpenAqCache` if no operational entry exists (or preserve stale). Plan upgrade/static-egress proxy required before enabling live IMD on Render.

---

### P3 (Low / Operational Hygiene)

#### RES-12 — Un-cleared `setTimeout` handles on `fetch` error paths across 6 provider clients
- **Evidence:** `clearTimeout(timeout)` is placed after `await fetch(...)` (not in `finally`) in:
  - `src/services/data/nasa/firms/firmsClient.ts:144-147`
  - `src/services/data/openMeteo/openMeteoClient.ts:62-66`
  - `src/services/data/openaq/openaqClient.ts:95-103`
  - `src/services/data/noaa/ncei/nceiClient.ts:95-104`
  - `src/services/data/nasa/power/nasaPowerClient.ts:36-40`
  - `src/services/data/google/googleMapsClient.ts:14-21`
  - `src/server/googleGeocodingService.ts:114-118, 198-202`
  - `src/server/googlePlacesService.ts:98-121`
- **Minimal fix:** Wrap `fetch` in `try { ... } finally { clearTimeout(timeout); }` (or use `AbortSignal.timeout(ms)` like `imdApiGateway.ts`).

#### RES-13 — Duplicate parsing of `cityforecastloc` in `imdClient.ts` & silent coordinate-join failure note
- **Evidence:**
  - `src/services/data/imd/imdClient.ts:63-66` calls `resolveNearestImdObservation` (which fetches & parses `cityforecastloc`) and `resolveNearestImdCityForecast` (which parses `cityforecastloc` again) concurrently.
  - `src/services/data/imd/imdApiGateway.ts:1061-1067`: if `cfRes` fails completely, `resolveNearestImdObservation` still matches the 3 hardcoded `KNOWN_IMD_WMO_OBSERVATORY_COORDS` stations without surfacing `cfRes.errorMessage` in the result.
- **Minimal fix:** Cache parsed station/city arrays keyed by `wxRes.retrievedAt` / `cfRes.retrievedAt` (or expose a helper combining both), and append `cfRes.errorMessage` to a warning note when `cfRes` fails.

#### RES-14 — FIFO eviction instead of LRU in `imdApiGateway.ts` & `unsafe` `.json()` in 5 non-IMD clients
- **Evidence:**
  - `src/services/data/imd/imdApiGateway.ts:375-381`: `gatewayCache` evicts oldest inserted key instead of least-recently-used.
  - `src/services/data/openaq/openaqClient.ts:224`, `src/services/data/noaa/ncei/nceiClient.ts:201`, `src/server/googleGeocodingService.ts:128, 212`, `src/server/googlePlacesService.ts:133`, `src/server/healthcareService.ts:129, 603` call `res.json()` directly without `safeParseJson`.
  - `src/services/data/imd/imdApiGateway.ts:1032, 1109`: `resolveNearestImdObservation` / `resolveNearestImdCityForecast` do not reject `NaN`/out-of-range coords directly (rely on `parseCoords(req)` in `server.ts`).
  - `server.ts:2533`: `/api/imd/nowcast` `catch {}` silently swallows error details without server-side logging.
  - `src/services/normalization/normalizerService.ts:93`: dead ternary `isOperational && typeof current?.weather_code === 'number' ? null : null`.
  - `src/services/normalization/normalizerService.ts:284` (`normalizeNoaaGefsPayload`): falls back to `payload.retrievedAt` when `data?.run` is missing (unlike IMD/NASA POWER which keep missing timestamps empty/null).

---

## Verification of Offline Resilience Behavior

An offline deterministic test suite has been drafted at [imdResilience.test.ts](file:///home/hacky/Desktop/ThermaShield360/src/tests/imdResilience.test.ts) using **mocked `globalThis.fetch` only** (zero live network calls; `globalThis.fetch` and `process.env` restored in `finally`). It covers:
1. Missing credentials (`NOT_CONFIGURED` / `MISSING_JWT`) with zero network calls
2. JWT single-flight concurrency (N concurrent calls → 1 `token.php` call)
3. 401 auto-refresh + single retry succeeding, and repeated 401 terminating as `BLOCKED` (no infinite loop)
4. HTTP 403 (`BLOCKED`, no stale fallback), HTTP 404 (`FAILED`), HTTP 429 (`FAILED`), HTTP 500/503 (bounded retry + recovery/failure)
5. HTML error page (`HTTP 200 text/html`) rejected & not cached
6. Malformed JSON (`HTTP 200 application/json`) rejected & not cached
7. Timeout (`TimeoutError` / `AbortError`) handled cleanly as `FAILED`
8. Stale-cache fallback preserving original `retrievedAt` timestamp with `status: 'STALE'`, `fromCache: true`
9. Cache expiry triggering a fresh upstream fetch
10. Secret redaction in IMD `sourceUrl`/`errorMessage`/`getImdGatewayConfigStatus()` and `firmsClient` `sourceUrl`/`rawData.sourceUrl`
11. Invalid `lat` / `lng` / `id` / `sid` rejection (HTTP 400, zero network calls)

*Note: Local sandbox lacks Node/npm, so `imdResilience.test.ts` must be executed in Node 22 CI (`npx tsx src/tests/imdResilience.test.ts`) after wiring into `package.json` `test:unit`.*
