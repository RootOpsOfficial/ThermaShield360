# IMD Auth, Environment & Security Test Report — ThermaShield 360

- **Audit Date (UTC):** `2026-12-30T22:11:16Z` (IST: `2026-12-31T03:41:16+05:30`)
- **Branch / Commit:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)
- **Local Egress IP (`https://api.imd.gov.in/public/ip.php`):** `152.59.63.85` (HTTP 200, 311 ms IPv4, `application/json`, 35 B)
- **Strict Security:** **Zero** secret values (API keys, emails, passwords, tokens, Supabase/Google/NASA/NOAA/OpenAQ/CARTO keys) appear in this report. Duplicate keys are referenced solely by line number.

---

## 1. `.env` Audit — CRITICAL Duplicate Key Trap

- `.env` contains **35 unique keys** across 37 lines; `.env` is properly gitignored (`.gitignore:5:.env`) and **not tracked** in Git (`git ls-files .env` empty).
- `PORT` is present but empty (`line 27`, `len=0`).
- `IMD_SERVER_IP` (`line 17`, `len=12`) **matches** live egress IP `152.59.63.85` (`True`).
- **TWO duplicate keys have conflicting values (`values_match=False`):**

| Key | Line | Non-empty | Len | Safe Metadata | Live Test Result |
|---|---:|---|---:|---|---|
| `IMD_API_BASE_URL` | 15 | `True` | 29 | `https://api.imd.gov.in/api/v1` (`path='/api/v1'`) | **WRONG** (would double-prefix `/api/v1/api/v1/...` if not stripped by `readBaseUrl()` regex) |
| `IMD_API_BASE_URL` | 37 | `True` | 22 | `https://api.imd.gov.in` (`path=''`) | **CORRECT** |
| `IMD_API_KEY` | 16 | `True` | 64 | Redacted (`KEY_LINE_16`) | **HTTP 403** (`194 ms`) — `{"error": "IP address 152.59.63.85 not authorized"}` |
| `IMD_API_KEY` | 34 | `True` | 64 | Redacted (`KEY_LINE_34`) | **HTTP 200** (`333 ms`) — Authorized for `152.59.63.85` |

> **P0 Operational Hazard:** Standard Node.js `dotenv.config()` uses **first-key-wins** semantics (does not overwrite existing entries unless `override: true`). Running the backend locally against the current `.env` will load **`KEY_LINE_16`** and fail every IMD request with **HTTP 403 `IP address 152.59.63.85 not authorized`**, even though the working key (`KEY_LINE_34`) is in the exact same file!
>
> **Note on `readBaseUrl()`:** `src/services/data/imd/imdApiGateway.ts:374` checks `/^https:\/\/[a-z0-9.-]+(:\d+)?$/i`, so it silently discards `https://api.imd.gov.in/api/v1` from line 15 and falls back to `DEFAULT_BASE_URL` (`https://api.imd.gov.in`). That prevents double-prefixing, but masks the misconfiguration.
>
> **2026-12-31 Resolution Update:** Obsolete duplicate lines `15` (`IMD_API_BASE_URL` with `/api/v1`) and `16` (old HTTP 403 `IMD_API_KEY`) were **removed** from local `.env` (zero secrets printed). Post-edit check verified **`REMAINING_DUPLICATES=NONE`** and `POST /api/oauth/token.php` returned **`HTTP 200`**. Note: local dynamic ISP egress IP subsequently rotated from `152.59.63.85` → **`152.58.16.114`** (`MATCHES_IMD_SERVER_IP=False`), which triggers IP-allowlist HTTP `403` on gated feeds (`districtnowcast`) — confirming again why production IMD access requires a static server IPv4 (and Render's static outbound IPv4 must be verified against Render's `IMD_API_KEY`).

---

## 2. Token Generation Test (`POST /api/oauth/token.php`)

- **Request:** Single `POST https://api.imd.gov.in/api/oauth/token.php` (`Content-Type: application/json`, `Accept: application/json`, body `{email, password}` read in-memory from `.env`).
- **Response:**
  - HTTP Status: **`200`**
  - Latency: **`267 ms`** (IPv4)
  - Payload size: **`163 bytes`**
  - Content-Type: **`application/json`**
  - Response JSON keys: **`['access_token', 'token_type', 'expires_in']`**
  - `token_type`: **`'Bearer'`**
  - `expires_in`: **`3600`** seconds (1 hour, matching User Guide §7–§8)
  - `access_token` length: **`104` characters**
  - **Notable format finding:** Token did **not** split into 3 dot-separated JWT segments (`len(parts) != 3`), indicating an opaque or compact non-JWS bearer token on the wire even though the portal documentation refers to it as a "JWT Bearer Token." Because of this, **do not** attempt client/server-side base64 JWT `exp` decoding to compute expiry; rely on `expires_in` from `token.php` (which `imdApiGateway.ts:resolveJwtToken` already does!).
- **Reuse:** One single token was generated and reused across the entire live probe batch without hammering `token.php`.

---

## 3. Authentication & Authorization Matrix (Live Verified)

All negative tests were run strictly once each against `GET /api/v1/districtnowcast` (lightweight 40 KB endpoint) with 250 ms spacing:

| Scenario | HTTP | Latency | Content-Type | Gateway JSON Body (`error`) | `imdApiGateway.ts` Handling |
|---|---:|---:|---|---|---|
| No auth headers | `401` | `319 ms` | `application/json` | `{"error": "API key missing"}` | Prevented by preflight check (`NOT_CONFIGURED` / `MISSING_JWT`) |
| `X-API-KEY` only (no Bearer token) | `401` | `182 ms` | `application/json` | `{"error": "Authorization header missing or invalid"}` | Prevented by `resolveJwtToken()` |
| Bearer token only (no `X-API-KEY`) | `401` | `191 ms` | `application/json` | `{"error": "API key missing"}` | Prevented by `apiKey` check |
| Valid Bearer + invalid `X-API-KEY` (`0`×64) | `403` | `213 ms` | `application/json` | `{"error": "Invalid API key"}` | Returns `BLOCKED` (`httpStatus: 403`) |
| Valid `X-API-KEY` + invalid Bearer token | `401` | `233 ms` | `application/json` | `{"error": "Invalid or expired JWT token"}` | Refreshes token once (when `IMD_EMAIL`+`IMD_PASSWORD` set), retries once; else `BLOCKED` |
| Valid Bearer + `KEY_LINE_16` (wrong IP) | `403` | `194 ms` | `application/json` | `{"error": "IP address 152.59.63.85 not authorized"}` | Returns `BLOCKED` (`httpStatus: 403`) |
| Valid Bearer + `KEY_LINE_34` on `cyclonetrack` / `cyclonecou` | `403` | `199–205 ms` | `application/json` | `{"error": "Access denied for this API endpoint"}` | Returns `BLOCKED` (`httpStatus: 403`) |
| Valid Bearer + `KEY_LINE_34` on `districtnowcast` | `200` | `333 ms` | `application/json` | JSON array (138 items) | Returns `VERIFIED` |

---

## 4. Non-JSON Error Body Hazard (Verified Live)

| Endpoint | HTTP | Gateway `Content-Type` Header | Actual Body |
|---|---:|---|---|
| `/api/v1/districtnowcast?id=1` | `400` | **`application/json`** | Plain text: `Invalid ID or No Data Available` (31 B) |
| `/api/v1/aws_data` (+ `?id=NDL`, `?sid=21`, `?sid=7`) | `404` | **`application/json`** | HTML 404 (236 B) |
| 14 unmounted `mausam.imd.gov.in` routes (incl. `districtwarning`, `sunmoon`, etc.) | `404` | **`application/json`** | Apache/2.4.58 HTML 404 (280 B) |
| `/api/v1/cyclonewind`, `/api/v1/aws_data/`, `/api/v1/districtwarning/` | `404` | `application/json` | Valid JSON `{"error": "API not found"}` (25 B) |

**Implication:** Even on HTTP 200 or when `Content-Type` claims `application/json`, `res.json()` can throw `SyntaxError`. `imdApiGateway.ts` handles non-OK statuses before `res.json()`, and should also catch `res.json()` parse failures cleanly so a malformed 200 response never throws an unhandled exception.

---

## 5. Secondary Provider Read-Only Connectivity & Key Status (Redacted)

One read-only sample per provider was tested (zero secrets logged; all URLs containing keys were redacted in-memory):

| Provider | Endpoint Tested | HTTP | Latency | Bytes | Key Present | Live Status / Notable Finding |
|---|---|---:|---:|---:|---|---|
| **Open-Meteo** | `/v1/forecast` (Pune `18.5204, 73.8567`) | `200` | `815 ms` | `497 B` | N/A | **OK.** `tz=Asia/Kolkata`, `2026-12-31T03:30 IST`: `T=22.0°C`, `RH=69%`, `W=0.4 km/h`, `SW=0.0 W/m²`. |
| **NASA POWER** | `/api/temporal/daily/point` (`20261220–20261225`) | `200` | `1,127 ms` | `1,192 B` | N/A | **OK.** Returned `T2M_MAX`, `T2M_MIN`, `RH2M`, `ALLSKY_SFC_SW_DWN` (e.g. Dec 20–22 `T2M_MAX`: `29.22 / 29.04 / 29.16 °C`). |
| **OpenAQ v3** | `/v3/locations` (Pune, `radius=25000, limit=3`) | `200` | `802 ms` | `4,533 B` | `True` | **OK (STALE STATIONS WARN).** Key valid; returned `found=>3`, **but** top 2 hits are stale: `AAQMS Karve Road Pune` last updated **`2018-02-22T03:00:00Z`**, `Karve Road Pune - MPCB` last updated **`2025-05-23T15:30:00Z`**. App MUST filter by `datetimeLast` freshness! |
| **NASA FIRMS** | `/mapserver/mapkey_status/` | `200` | `3,427 ms` | `96 B` | `True` | **OK.** `transaction_limit: 5000`, `current_transactions: 0`, `transaction_interval: "10 minutes"`. (Note: URL contains `MAP_KEY` query param — keep server-side & redacted!) |
| **NOAA NCEI** | `/cdo-web/api/v2/datasets?limit=2` | `200` | `1,501 ms` | `347 B` | `True` | **OK.** `count=11`, datasets `['GHCND', 'GSOM']`. |
| **Google Geocoding** | `/maps/api/geocode/json?address=Pune,India` | `200` | `717 ms` | `2,674 B` | `True` | **OK.** `status="OK"`, `error_message=""`, `results=1`. |
| **NDMA SACHET RSS** | `/cap_public_website/rss/rss_india.xml` | `200` | `284 ms` | `48,413 B` | N/A | **OK (HTML, NOT XML).** `Content-Type: text/html;charset=UTF-8`; standard XML parsing fails (`mismatched tag: line 10, col 2`). Verified `src/services/data/sachet/sachetCapClient.ts` already explicitly documents & handles this HTML feed structure. |

---

## 6. Deployment & Static-IP Readiness Notes

1. **Dynamic / shared egress risk:** The working `KEY_LINE_34` is bound to local IP `152.59.63.85`. Cloud platforms with rotating outbound IPs (e.g., Render free tier without static egress IP add-on) will fail with **HTTP 403 `IP address <x.x.x.x> not authorized`** unless a static outbound IPv4 is registered on the IMD portal.
2. **No secrets persisted:** Neither the bearer token nor any API key was written to disk during this audit (only public weather JSON responses were saved temporarily to scratch space outside the repository).
3. **Portal hygiene reminders (User Guide §3, §5, §11):**
   - Portal enforces max **2 DEV + 2 PROD** keys.
   - API usage statistics must be shared with IMD upon request.
   - Remove unused duplicate keys and never put `IMD_API_KEY`, `IMD_EMAIL`, `IMD_PASSWORD`, or `NASA_FIRMS_MAP_KEY` in `VITE_*` frontend variables.
