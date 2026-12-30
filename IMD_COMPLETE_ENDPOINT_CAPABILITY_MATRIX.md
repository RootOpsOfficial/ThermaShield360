# IMD Complete Endpoint Capability Matrix — ThermaShield 360

- **Audit Date (UTC):** `2026-12-30T22:11:16Z` (IST: `2026-12-31T03:41:16+05:30`)
- **Branch / Commit:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)
- **Official Sources Cross-Checked:**
  1. `IMD_API_Portal_User_Guide.pdf` (9 pp., official IMD API Management Platform guide)
  2. `https://api.imd.gov.in/public/api_reference.html` (HTTP 200, 58,832 bytes, 3,689 ms IPv4)
  3. `src/services/data/imd/imdApiGateway.ts` (19 modeled entries vs **22** documented `/api/v1/*` paths)
  4. Bounded, single-JWT, IPv4-forced live probe batch against `https://api.imd.gov.in` (egress IP `152.59.63.85`)
- **Strict Security:** Zero secret values (API keys, emails, passwords, JWTs) are printed or saved.

---

## 1. Executive Summary

| Metric | Count |
|---|---:|
| API Index items listed on `api_reference.html` | 29 (9 categories have **no URL** on the page) |
| Numbered API sections on `api_reference.html` | 20 |
| Unique `/api/v1/*` base paths documented on `api_reference.html` | **22** (20 sections + `cityforecast_mapping` + `aws_data_mapping`) |
| Paths modeled in `src/services/data/imd/imdApiGateway.ts` | **19** (**3 cyclone endpoints missing**) |
| **`LIVE_VERIFIED` (HTTP 200 JSON)** | **4** (`current_wx`, `cityforecastloc`, `cityforecast`, `districtnowcast`) |
| **`ACCESS_DENIED_ON_GATEWAY` (HTTP 403 JSON)** | **2** (`cyclonetrack`, `cyclonecou` — registered at gateway, denied for this account) |
| **`API_NOT_FOUND_AT_GATEWAY` (HTTP 404 JSON)** | **1** (`cyclonewind` — plus trailing-slash variants) |
| **`UPSTREAM_NOT_FOUND_AFTER_GATEWAY` (HTTP 404 HTML disguised as `application/json`)** | **15** (14 return Apache/2.4.58 `mausam.imd.gov.in` 404 HTML; `aws_data` returns shorter 236 B HTML 404) |
| Unimplemented `api_reference.html` Index categories (no `/api/v1/*` URL) | **9** |

> **Key Gap Found:** `src/services/data/imd/imdApiGateway.ts` only lists 19 of the **22** documented `/api/v1/*` endpoints. Three Cyclone APIs (`cyclonetrack`, `cyclonewind`, `cyclonecou`) are documented in `api_reference.html` (#18–#20) and missing from `IMD_GATEWAY_ENDPOINTS`. Live probing proved `cyclonetrack` and `cyclonecou` are **real registered routes** on IMD's API gateway (returning HTTP 403 `{"error": "Access denied for this API endpoint"}` rather than 404).

> **Critical Gateway Behavior:** For 15 of the 22 paths, the API gateway **accepts** authentication and route matching, proxies to upstream (`mausam.imd.gov.in` Apache/2.4.58 or the AWS backend), and forwards an **HTML 404 body with `Content-Type: application/json`**! Similarly, `districtnowcast?id=1` returns **HTTP 400** plain text (`Invalid ID or No Data Available`) with `Content-Type: application/json`. Never trust `Content-Type` alone before `JSON.parse()`.

---

## 2. Classification Legend

- `LIVE_VERIFIED` — Authenticated GET returned HTTP 200 valid JSON array/object on 2026-12-30.
- `ACCESS_DENIED_ON_GATEWAY` — Gateway recognized the route and returned HTTP 403 JSON (`Access denied for this API endpoint`). Requires portal scope enablement from IMD.
- `API_NOT_FOUND_AT_GATEWAY` — Gateway itself returned HTTP 404 JSON (`{"error": "API not found"}`).
- `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` — Gateway accepted auth/route and forwarded upstream; upstream returned HTML 404 (masked with `Content-Type: application/json`).
- `DOC_INDEX_ONLY_NO_URL` — Listed in `api_reference.html` API Index without any endpoint URL or schema.

---

## 3. Complete 22-Endpoint Matrix (`/api/v1/*`)

All documented endpoints use HTTP `GET` and require **both** `X-API-KEY` and `Authorization: Bearer <token>` headers (User Guide §7). Authentication token endpoint is `POST /api/oauth/token.php` (HTTP 200, 267 ms; see `IMD_AUTH_SECURITY_TEST_REPORT.md`).

| # | Doc Section | Path | Documented Params | In `imdApiGateway.ts`? | Live Status | HTTP / Latency / Bytes (Tested Variants) | Observed Response Shape / Note |
|---:|---|---|---|---|---|---|---|
| 1 | #1 | `/api/v1/cityforecast` | Optional `?id=WMO_ID` (e.g. `42182`) | Yes (`cityforecast`) | **`LIVE_VERIFIED`** | Bulk: `200` / `571 ms` / `700,389 B`<br>`?id=42182`: `200` / `360 ms` / `1,107 B` | JSON array (585 cities bulk; 1 for `?id=42182`); 38 keys, **no** Lat/Lng. 4 extra stations vs `cityforecastloc`. |
| 2 | #1/#2 | `/api/v1/cityforecast_mapping` | None | Yes (`cityforecast_mapping`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `251 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` (Apache/2.4.58) with `Content-Type: application/json`. |
| 3 | #2 | `/api/v1/cityforecastloc` | Optional `?id=WMO_ID` (e.g. `42182`) | Yes (`cityforecastloc`) | **`LIVE_VERIFIED`** | Bulk: `200` / `570 ms` / `727,026 B`<br>`?id=42182`: `200` / `226 ms` / `1,161 B` | JSON array (581 cities bulk; 1 for `?id=42182`); 40 keys incl. `Latitude`/`Longitude`. Contains `99.9` missing-temp sentinels (see Quality Report). |
| 4 | #3 | `/api/v1/current_wx` | Optional `?id=StationId` | Yes (`current_wx`) | **`LIVE_VERIFIED`** | Bulk: `200` / `908 ms` / `224,145 B`<br>`?id=43063`: `200` / `246 ms` / `510 B` | JSON array (443 stations bulk; 1 for `?id=43063`); 21 keys incl. undocumented `Feel Like`, `WEATHER_ICON`, `WEATHER_MESSAGE`, `BACKGROUND*`, `Sunrise/Sunset/Moonrise/Moonset`. |
| 5 | #4 | `/api/v1/districtnowcast` | Optional `?id=Obj_id` (e.g. `1`) | Yes (`district_nowcast`) | **`LIVE_VERIFIED`** | Bulk: `200` / `333 ms` / `40,862 B`<br>`?id=1`: `400` / `268 ms` / `31 B` | JSON array (138 districts, **0 Maharashtra**); 26 keys. `?id=1` returned plain text `'Invalid ID or No Data Available'` with `Content-Type: application/json`. Color scale: `1=Green..4=Red`. |
| 6 | #5 | `/api/v1/districtrainfall` | Optional `?id=OBJ_ID` (e.g. `164`) | Yes (`district_rainfall`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `270 ms` / `280 B`<br>`?id=164`: `404` / `285 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 7 | #6 | `/api/v1/districtwarning` | Optional `?id=Obj_id` (e.g. `573`) | Yes (`district_warning`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `279 ms` / `280 B`<br>`?id=573`: `404` / `293 ms` / `280 B`<br>`/` slash: `404` / `199 ms` / `25 B` JSON | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. **WARNING:** Documented color scale is **REVERSED** vs nowcast (`1=Red`, `2=Orange`, `3=Yellow`, `4=Green`). Trailing slash returns gateway JSON 404. |
| 8 | #7 | `/api/v1/stationnowcast` | Optional `?id=StationName` (e.g. `Adilabad`) | Yes (`station_nowcast`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `260 ms` / `280 B`<br>`?id=Adilabad`: `404` / `271 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. Color scale: `1=Green..4=Red`. |
| 9 | #8 | `/api/v1/staterainfall` | Optional `?id=slug` (e.g. `jammu`) | Yes (`state_rainfall`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `217 ms` / `280 B`<br>`?id=jammu`: `404` / `253 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. Note doc typos: `Cumulative Departue Per`, `Monthly Acutual`. |
| 10 | #9 | `/api/v1/aws_data` | Optional `?id=CALL_SIGN` (`NDL`) or `?sid=1..36` (`7`, `21`) | Yes (`aws_data`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `279 ms` / `236 B`<br>`?id=NDL`: `404` / `274 ms` / `236 B`<br>`?sid=21`: `404` / `270 ms` / `236 B`<br>`?sid=7`: `404` / `233 ms` / `236 B`<br>`/` slash: `404` / `189 ms` / `25 B` JSON | Shorter 236 B HTML 404 (no Apache signature — separate upstream target from the 14 `mausam.imd.gov.in` routes). Trailing slash returns gateway JSON 404. |
| 11 | #9 | `/api/v1/aws_data_mapping` | None | Yes (`aws_data_mapping`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `276 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 12 | #10 | `/api/v1/basinqpf` | Optional `?id=Obj_Id` (e.g. `100`) | Yes (`basin_qpf`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `219 ms` / `280 B`<br>`?id=100`: `404` / `312 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 13 | #11 | `/api/v1/portwarning` | Optional `?id=PortId` | Yes (`port_warning`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `376 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 14 | #12 | `/api/v1/seabulletin` | Optional `?id=BulletinId` (e.g. `108`) | Yes (`sea_bulletin`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | Bulk: `404` / `235 ms` / `280 B`<br>`?id=108`: `404` / `243 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 15 | #13 | `/api/v1/coastalbulletin` | None | Yes (`coastal_bulletin`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `246 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 16 | #14 | `/api/v1/subdivisionwarning` | None | Yes (`subdivision_warning`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `516 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 17 | #15 | `/api/v1/sunmoon` | Required `?lat=&lon=` | Yes (`sunmoon`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `?lat=18.5204&lon=73.8567`: `404` / `267 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 18 | #16 | `/api/v1/subdivision_rainfall_forecast` | None | Yes (`subdivision_rainfall_forecast`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `244 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 19 | #17 | `/api/v1/state_district_rainfall_forecast` | None | Yes (`state_district_rainfall_forecast`) | `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` | `404` / `263 ms` / `280 B` | HTML 404 from `mausam.imd.gov.in` disguised as `application/json`. |
| 20 | #18 | `/api/v1/cyclonetrack` | None documented | **NO (missing)** | **`ACCESS_DENIED_ON_GATEWAY`** | `403` / `199 ms` / `47 B` | Gateway JSON `{"error": "Access denied for this API endpoint"}` — **real route, blocked by account scope**. |
| 21 | #19 | `/api/v1/cyclonewind` | None documented | **NO (missing)** | `API_NOT_FOUND_AT_GATEWAY` | `404` / `214 ms` / `25 B` | Gateway JSON `{"error": "API not found"}` — not mounted on gateway. |
| 22 | #20 | `/api/v1/cyclonecou` | None documented | **NO (missing)** | **`ACCESS_DENIED_ON_GATEWAY`** | `403` / `205 ms` / `47 B` | Gateway JSON `{"error": "Access denied for this API endpoint"}` — **real route, blocked by account scope**. |

---

## 4. API Index Items on `api_reference.html` With No URL (`DOC_INDEX_ONLY_NO_URL`)

The top index of `api_reference.html` lists **9** additional product names that have **no endpoint URL, no parameters, and no response schema** anywhere in the page:
1. All India Weather Forecast Bulletin
2. Weather at your location (Mausamgram)
3. Fishermen Warning
4. Highway Nowcast Warning (NHAI)
5. Highway Warning - 5 Days (NHAI)
6. Radar Image
7. Lightning Data
8. Agromet Advisory
9. Seasonal Rainfall Forecast

*(Also note: legacy names `cityforecastwarning` and `stationrainfall` noted in `imdApiGateway.ts` comments are absent from `api_reference.html`.)*

---

## 5. Trailing-Slash & Parameterization Verification

- **Trailing slash check:** Both `/api/v1/aws_data/` (189 ms) and `/api/v1/districtwarning/` (199 ms) return `HTTP 404 {"error": "API not found"}` (25 B JSON) from the gateway itself — confirming canonical IMD routes do **not** use trailing slashes.
- **Query parameter check:** Adding documented query parameters (`?id=NDL`, `?sid=21`, `?sid=7`, `?id=164`, `?id=573`, `?id=Adilabad`, `?id=jammu`, `?id=100`, `?id=108`, `?lat=18.5204&lon=73.8567`) did **not** revive any of the 404 endpoints — confirming the 15 `UPSTREAM_NOT_FOUND_AFTER_GATEWAY` routes are genuinely missing/unmapped upstream on IMD's servers, not `PARAMETER_REQUIRED` errors.
- **Live query-param support on `LIVE_VERIFIED` endpoints:** `?id=43063` works on `current_wx` (246 ms, 1 row); `?id=42182` works on `cityforecast` (360 ms, 1 row) and `cityforecastloc` (226 ms, 1 row). Bulk calls remain vastly more efficient for national/multi-city lookup (`570–908 ms` for 443–585 stations).

---

## 6. Critical Schema / Documentation Discrepancies & Recommended Code Fixes

1. **Add the 3 missing Cyclone endpoints to `src/services/data/imd/imdApiGateway.ts`** (`cyclonetrack`, `cyclonecou` marked `ACCESS_DENIED_ON_GATEWAY` / `UNAVAILABLE_ON_GATEWAY`, `cyclonewind` marked `UNAVAILABLE_ON_GATEWAY`) so the catalog accurately reflects all **22** documented `/api/v1/*` paths.
2. **Document & guard the inverted color scale in `districtwarning` (#6)** (`1=Red, 2=Orange, 3=Yellow, 4=Green`) vs `districtnowcast` (#4) & `stationnowcast` (#7) (`1=Green, 2=Yellow, 3=Orange, 4=Red`). Do **not** reuse `parseImdDistrictNowcastList()`'s color map if IMD enables `districtwarning`.
3. **Never rely on `Content-Type: application/json` alone** on IMD responses: upstream 404 HTML and HTTP 400 plain text (`districtnowcast?id=1`) both carry `Content-Type: application/json`. Guard `res.json()` parsing cleanly (see `IMD_AUTH_SECURITY_TEST_REPORT.md`).
4. **Update `imdApiGateway.ts` endpoint metadata comments:** `districtnowcast` has **138** districts returned (not all-India) and `0` active Maharashtra districts during this snapshot — clarify that absence from `districtnowcast` does **not** mean "No Warning."
5. **Request IMD portal enablement** for `districtwarning` (official Heat Wave code `9`, Hot Day `10`, Warm Night `11`), `aws_data` + `aws_data_mapping`, `cyclonetrack`, `cyclonecou`, and `sunmoon` — cite exact HTTP `404` HTML (`mausam.imd.gov.in`) / `403` JSON responses in the support ticket per User Guide §10.
6. **Optional parser parity:** `cityforecast` / `cityforecastloc` expose 3 extra documented fields not yet extracted (`Previous_Day_Relative_Humidity_at_1730`, `Moonrise_time`, `Moonset_time`), and `current_wx` exposes `WEATHER_ICON`, `BACKGROUND`, `BACKGROUND_URL`, `Moonrise`, `Moonset`.
7. **Node.js IPv4 note:** `api.imd.gov.in` resolves fast (`189–908 ms`) over IPv4; ensure production/local Node runtimes do not stall on broken IPv6 fallback (e.g. `dns.setDefaultResultOrder('ipv4first')` or `NODE_OPTIONS=--dns-result-order=ipv4first`).
