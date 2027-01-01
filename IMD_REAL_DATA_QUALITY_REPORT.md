# IMD Real Data Quality Report — ThermaShield 360

- **Audit Snapshot (UTC):** `2026-12-30T22:11:16Z` (IST: `2026-12-31T03:41:16+05:30`)
- **Branch / Commit:** `feat/thermashield-remediation` @ `d516a75`
- **Feeds Audited (Live Authenticated Bulk JSON):**
  1. `GET /api/v1/current_wx` — **443 rows**, 21 uniform keys, `224,145 B` (`908 ms`)
  2. `GET /api/v1/cityforecastloc` — **581 rows**, 40 uniform keys, `727,026 B` (`570 ms`)
  3. `GET /api/v1/cityforecast` — **585 rows**, 38 uniform keys, `700,389 B` (`571 ms`)
  4. `GET /api/v1/districtnowcast` — **138 rows**, 26 uniform keys, `40,862 B` (`333 ms`)
- **Strict Security:** Zero secrets stored or printed. Only public meteorological observations/bulletins analyzed.

---

## 1. Executive Summary — Top Real-World Bugs Discovered

| Severity | Finding | Evidence | Impact if Unfixed |
|---|---|---|---|
| **P0** | **`cityforecastloc` uses `'99.9'` as missing-temperature sentinel** (while `cityforecast` sends `'NA'`) | 4 occurrences: `42262` Aligarh (`Day_4_Max_Temp`), `43071` Jeur (`Day_3_Max_Temp`), `99454` TAMAKA (`Todays_Forecast_Max_Temp`, `Day_2_Max_Temp`). | `parseImdNumeric()` (`imdApiGateway.ts:825`) returns `99.9°C` as a real forecast temperature — triggers false extreme heatwave alerts! |
| **P0** | **Pune is completely missing from `cityforecastloc` & `cityforecast`** | `43063` (Pune-Shivajinagar), `43067` (Pune-Pashan), `43069` (Baramati) are in `current_wx` **only** (`0` matches in `cityforecast*`). Nearest `cityforecastloc` city to Pune is **`43111` Mahabaleshwar** (`68.55 km`, hill station!). | Displaying nearest `cityforecastloc` forecast as "Pune" substitutes a 1,353 m hill station! |
| **P0** | **60.7% of `current_wx` stations are `STALE` (>8 h old), including both Pune stations** | `269/443` `STALE`, `78/443` `AGING`, only `96/443` `FRESH` (≤4 h). Pune `43063` is **`791 min` (13.2 h)** old (`31.4°C` daytime reading vs `22.0°C` current Open-Meteo!); Pune `43067` is **`1,151 min` (19.2 h)** old! | Blending stale daytime synoptic obs into current nighttime thermal stress produces **~9.4°C errors**. |
| **P1** | **2 impossible wind-speed spikes in `current_wx` (likely knot-value typos)** | `42395` Farbesganj: `175.9 km/h` (≈95 kt); `42792` Sundergarh: `177.8 km/h` (≈96 kt). | Corrupts wind-cooling terms in WBGT/UTCI/apparent temp if unvalidated. |
| **P1** | **1 extreme departure outlier in `cityforecast*`** | `30008` Kollam: `Today_Min_Departure_from_Normal = "25.8"`°C. | False extreme warm-night anomaly if used raw without plausibility bounds. |
| **P1** | **2 out-of-range `Nebulosity = "9"` values in `current_wx`** | `42973` Chandbali (`WC=47`, Thickening fog), `42674` DAMOH (`WC=5`, Haze). Valid okta scale is `0–8` (WMO `9` = sky obscured). | `imdApiGateway.ts:903` accepts `9` unchecked; breaks okta/8 cloud fraction (`9/8 = 1.125`). |
| **P1** | **`districtnowcast` has 0 Maharashtra districts & empty `message` on all 4 active Yellow warnings** | 138 rows total (`0` MH districts). Active warnings (`566` KULLU, `567` KANGRA, `569` CHAMBA, `570` LAHUL&SPITI) have `color=2, cat2=2, cat3=3, message=""`. | Absence from `districtnowcast` must **not** be reported as "All Clear / No Warning" for MH/India; UI must render category codes when `message` is empty. |
| **P2** | **`parseImdDistrictNowcastList()` puts `cat1=1` ("No Weather") into `activeCategories`** | `src/services/data/imd/imdApiGateway.ts:981–985` loops `for (i = 1; i <= 19; i++)`. | Pollutes all 134 Green districts with a fake "active category" `{key:'cat1', value:1}`. |
| **P2** | **OpenAQ v3 returns severely stale stations near Pune** | `AAQMS Karve Road Pune` last updated `2018-02-22`; `Karve Road Pune - MPCB` last updated `2025-05-23`. | Mixing multi-year-old PM2.5 readings into live dashboards without `datetimeLast` filtering. |

---

## 2. Key Integrity, Duplicate & Join Coverage Audit

| Check | Result | Detail |
|---|---|---|
| `current_wx` unique `Station Id` | **`443 / 443`** | **0 duplicates** |
| `cityforecastloc` unique `Station_Code` | **`581 / 581`** | **0 duplicates** |
| `cityforecast` unique `Station_Code` | **`585 / 585`** | **0 duplicates** |
| `districtnowcast` unique `Obj_id` | **`138 / 138`** | **0 duplicates** (`Obj_id` range `67..807`) |
| `districtnowcast` unique `State_District` | **`138 / 138`** | **0 duplicates** |
| **`current_wx ∩ cityforecastloc`** | **`267 / 443` (60.3%)** | `176` `current_wx` stations lack IMD-supplied Lat/Lng; `314` `cityforecastloc` cities lack `current_wx` |
| **`current_wx ∩ cityforecast`** | **`268 / 443` (60.5%)** | +1 station (`42706` Bankura) |
| `cityforecastloc` valid India bbox (`6–38°N, 68–98°E`) | **`580 / 581` (99.8%)** | **1 null coord:** `30001` **Tawang** (`Latitude: null, Longitude: null`); `0` outside India bbox; `0` `(0,0)` |
| `current_wx` `Station: null` | **`33 / 443` (7.4%)** | 3-digit ID prefixes: `434` (21, Sri Lanka), `435` (5, Maldives), `428` (4), `431` (1), `432` (1), `433` (1). **0** of those 33 match `cityforecastloc`. |

---

## 3. Exact Difference: `cityforecast` (585) vs `cityforecastloc` (581)

### 4 Stations Present in `cityforecast` ONLY (`0` in `cityforecastloc` only)

| `Station_Code` | `Station_Name` | `Date` | `Today_Max_temp` | `Today_Min_temp` | In `current_wx`? |
|---|---|---|---:|---:|---|
| `42706` | **Bankura** | `2026-12-30` | `27.5` | `17.8` | **Yes** |
| `90135` | **Kufri** | `2026-12-30` | `null` | `-0.6` | No |
| `90147` | **Pragati Maidan** | `2026-12-30` | `17.5` | `7.1` | No |
| `90149` | **New Delhi Railway Station** | `2026-12-30` | `null` | `null` | No |

### Value Differences on the 581 Shared Stations (**339 total field diffs**)

| Field | Diff Count | Sample (`cityforecastloc` vs `cityforecast`) |
|---|---:|---|
| `Past_24_hrs_Rainfall` | `303` | `10001`: `'NIL'` (cfl) vs `null` (cf) |
| `Station_Name` | `32` | `30016`: `'mamallapuram'` (cfl) vs `'Mamallapuram'` (cf) |
| `Day_4_Max_Temp` | `1` | `42262` Aligarh: **`'99.9'`** (cfl) vs `'NA'` (cf) |
| `Day_3_Max_Temp` | `1` | `43071` Jeur: **`'99.9'`** (cfl) vs `'NA'` (cf) |
| `Todays_Forecast_Max_Temp` | `1` | `99454` TAMAKA: **`'99.9'`** (cfl) vs `'NA'` (cf) |
| `Day_2_Max_Temp` | `1` | `99454` TAMAKA: **`'99.9'`** (cfl) vs `'NA'` (cf) |

---

## 4. Schema Quality: Mixed Types & Sentinel Values (`null` / `NA` / `NIL` / `--`)

### `current_wx` (443 rows, all uniform 21 keys)
- **Mixed JSON types:** `Wind Direction` (`str`: 227, `int`: 204, `null`: 12); `Wind Speed KMPH` (`str`: 239, `int`: 204); `WEATHER_ICON` (`int`: 314, `str`: 129).
- **Undocumented Wind Direction values (29 unique vs 17 documented in `api_reference.html`):** includes `10, 30, 40, 60, 80, 130, 150, 280, 330, 350`.
- **Sentinels found:**
  - `Mean Sea Level Pressure`: `'NA'` × **102**
  - `Weather Code`: `null` × **250**
  - `Nebulosity`: `null` × **34** (plus `'9'` × **2** out-of-range)
  - `Station`: `null` × **33**
  - `Wind Direction`: `null` × **12**
  - `Humidity`: `null` × **4**; `Temperature`: `null` × **3**; `Feel Like`: `'NA'` × **3**
  - `Sunrise` / `Sunset` / `Moonset`: `'--'` × **54**; `Moonrise`: `'--'` × **54** + `'--:--'` × **269**
- **Humid Heat-Index sanity check (`|Feel Like - Temp| > 10°C`):** 3 real tropical stations — `43354` Punalur (`T=34.2°C, RH=73% → FL=49.1°C`), `43266` Agati (`30.2°C, 88% → 40.8°C`), `43358` Kovilankulam (`31.4°C, 79% → 41.9°C`). Consistent with NOAA Heat Index magnitudes.
- **Top `WEATHER_MESSAGE` values:** `Clear Sky` (101), `Mist` (82), `Haze` (69), `Partly Cloudy Sky` (49), `Mainly Clear Sky` (43), `Generally Cloudy Sky` (41), `Cloudy Sky` (16), `Overcast Sky` (13).

### `cityforecastloc` (581 rows, all uniform 40 keys, all `Date = 2026-12-30`)
- `Today_Max_temp`: `null` × **214** (36.8%)
- `Today_Max_Departure_from_Normal`: `null` × **259** (44.6%)
- `Today_Min_temp`: `null` × **120**, `'NA'` × **1**
- `Today_Min_Departure_from_Normal`: `null` × **189** (32.5%)
- `Past_24_hrs_Rainfall`: `'NIL'` × **531**, `'NA'` × **20**
- `Relative_Humidity_at_0830`: `null` × **142**, `'NA'` × **58**
- `Relative_Humidity_at_1730`: `null` × **218**, `'NA'` × **37**
- `Day_7_Max_Temp` / `Day_7_Min_temp`: `null` × **96** each; `Day_7_Forecast`: `null` × **132**
- `Sunrise_time` / `Sunset_time`: `'--'` × **9**; `Moonset_time`: `'--'` × **14**; `Moonrise_time`: `'--'` × **319**
- `Latitude` / `Longitude`: `null` × **1** (`30001` Tawang)
- **Sentinel bug:** `'99.9'` × **4** (Section 1 above)

---

## 5. `current_wx` UTC Observation Time & Freshness Distribution

Measured against audit time **`2026-12-30T22:11:16Z`** using `imdApiGateway.ts` thresholds (`FRESH ≤ 4 h`, `AGING 4–8 h`, `STALE > 8 h`):

- **`FRESH` (≤ 240 min):** **96 / 443 (21.7%)**
- **`AGING` (241–480 min):** **78 / 443 (17.6%)**
- **`STALE` (> 480 min):** **269 / 443 (60.7%)** — median station is **`2026-12-30T12:00Z` (10.2 h old!)**

| Obs Time (UTC) | Age (min / hr) | Stations | Bucket |
|---|---|---:|---|
| `2026-12-30T21:00:00Z` | `71 m` / `1.2 h` | 92 | `FRESH` |
| `2026-12-30T20:00:00Z` | `131 m` / `2.2 h` | 2 | `FRESH` |
| `2026-12-30T19:00:00Z` | `191 m` / `3.2 h` | 2 | `FRESH` |
| `2026-12-30T18:00:00Z` | `251 m` / `4.2 h` | 34 | `AGING` |
| `2026-12-30T17:00:00Z` | `311 m` / `5.2 h` | 2 | `AGING` |
| `2026-12-30T16:00:00Z` | `371 m` / `6.2 h` | 2 | `AGING` |
| `2026-12-30T15:00:00Z` | `431 m` / `7.2 h` | 40 | `AGING` |
| `2026-12-30T13:00:00Z` | `551 m` / `9.2 h` | 1 | `STALE` |
| `2026-12-30T12:00:00Z` | `611 m` / `10.2 h` | **237** | `STALE` |
| `2026-12-30T11:00:00Z` | `671 m` / `11.2 h` | 1 | `STALE` |
| `2026-12-30T09:00:00Z` | `791 m` / `13.2 h` | 6 | `STALE` |
| `2026-12-30T06:00:00Z` | `971 m` / `16.2 h` | 1 | `STALE` |
| `2026-12-30T03:00:00Z` | `1,151 m` / `19.2 h` | 23 | `STALE` |

*(Note: 11 stations report off-synoptic UTC hours `06, 11, 13, 16, 17, 19, 20Z`.)*

---

## 6. Key Indian Cities & Coastal Stations Snapshot

| WMO ID | Station | Obs Time (UTC) | Age / Freshness | T (°C) | FL (°C) | RH (%) | Wind (km/h) | MSLP (hPa) | Neb | In `cityforecastloc`? |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---|
| `43063` | **Pune-Shivajinagar** | `2026-12-30T09:00Z` | `791 m` (`STALE`) | `31.4` | `31.6` | `41` | `7.4` | `1012` | `4` | **NO** |
| `43067` | **Pune-Pashan** | `2026-12-30T03:00Z` | `1,151 m` (`STALE`) | `18.0` | `18.0` | `90` | `0.0` | `1016` | `0` | **NO** |
| `43069` | **BARAMATI** | `2026-12-30T12:00Z` | `611 m` (`STALE`) | `29.8` | `—` | `38` | `5.6` | `1009` | `—` | **NO** |
| `43003` | **Mumbai-Santacruz** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `27.0` | `28.2` | `62` | `9.3` | `1012` | `0` | Yes (`19.12, 72.84`) |
| `43057` | **Mumbai-Colaba** | `2026-12-30T15:00Z` | `431 m` (`AGING`) | `27.0` | `30.1` | `84` | `0.0` | `1014` | `0` | Yes (`18.89, 72.81`) |
| `42182` | **New Delhi-Safdarjung** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `10.0` | `10.0` | `84` | `5.6` | `1020` | `2` | Yes (`28.58, 77.20`) |
| `42181` | **New Delhi-Palam** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `10.2` | `10.2` | `84` | `11.1` | `1020` | `3` | Yes (`28.57, 77.12`) |
| `42180` | **New Delhi-Ayanagar** | `2026-12-30T09:00Z` | `791 m` (`STALE`) | `17.2` | `17.2` | `54` | `11.1` | `1021` | `2` | Yes (`28.48, 77.13`) |
| `42184` | **New Delhi-Ridge** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `10.0` | `8.2` | `76` | `13.0` | `1018` | `5` | Yes (`28.68, 77.22`) |
| `42647` | **Ahmedabad** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `17.0` | `17.0` | `32` | `22.2` | `1016` | `5` | Yes (`23.07, 72.63`) |
| `42867` | **Nagpur-Sonegaon Airport** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `18.0` | `18.0` | `77` | `7.4` | `1018` | `0` | Yes (`21.10, 79.05`) |
| `42921` | **Nashik** | `2026-12-30T18:00Z` | `251 m` (`AGING`) | `21.6` | `21.6` | `78` | `0.0` | `1017` | `1` | Yes (`20.00, 73.78`) |
| `43128` | **Hyderabad** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `20.8` | `20.8` | `89` | `0.0` | `1016` | `0` | Yes (`17.45, 78.47`) |
| `43295` | **Bengaluru-City** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `20.0` | `20.0` | `91` | `5.6` | **`NA`** | `1` | Yes (`12.97, 77.58`) |
| `43296` | **Bengaluru-HAL Airport** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `19.0` | `19.0` | `94` | `14.8` | `1019` | `4` | Yes (`12.95, 77.63`) |
| `43278` | **Chennai-Nungambakkam** | `2026-12-30T15:00Z` | `431 m` (`AGING`) | `27.0` | `29.8` | `81` | `3.7` | `1015` | `4` | Yes (`13.07, 80.20`) |
| `43279` | **Chennai- Meenambakkam** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `26.0` | `26.0` | `89` | `3.7` | `1013` | `3` | Yes (`13.00, 80.18`) |
| `42807` | **Kolkata-Alipore** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `19.6` | `19.6` | `92` | `0.0` | `1016` | `1` | Yes (`22.53, 88.33`) |
| `42809` | **Kolkata-Dum Dum** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `19.8` | `19.8` | `89` | `0.0` | `1016` | `1` | Yes (`22.65, 88.45`) |
| `43353` | **Kochi** | `2026-12-30T18:00Z` | `251 m` (`AGING`) | `28.8` | `34.2` | `80` | `3.7` | `1013` | `3` | Yes (`9.94, 76.27`) |
| `43150` | **Visakhapatnam** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `24.0` | `24.0` | `91` | `3.7` | `1015` | `4` | Yes (`17.72, 83.32`) |
| `43371` | **Thiruvananthapuram-City** | `2026-12-30T18:00Z` | `251 m` (`AGING`) | `28.0` | `33.3` | `87` | `0.0` | `1013` | `3` | Yes (`8.48, 76.95`) |
| `43372` | **Thiruvananthapuram- Airport** | `2026-12-30T21:00Z` | `71 m` (`FRESH`) | `28.0` | `33.8` | `89` | `7.4` | `1010` | `2` | Yes (`8.47, 76.95`) |

> **Pune Cross-Provider Check:** At `2026-12-30T22:11Z` (`2026-12-31T03:41 IST`), Open-Meteo reports Pune at **`22.0°C`, RH `69%`, W `0.4 km/h`** (`2026-12-31T03:30 IST`), while IMD `43063` reports `31.4°C` from **`2026-12-30T09:00Z`** (`14:30 IST` — 13.2 h old!) and `43067` reports `18.0°C` from **`2026-12-30T03:00Z`** (`08:30 IST` — 19.2 h old!). And nearest `cityforecastloc` to Pune is **`43111` Mahabaleshwar (`68.55 km` away)**, followed by `99940` Navi Mumbai/Panvel (`93.39 km`, `Max=null`), `43058` Alibag (`104.71 km`), `43109` Harnai (`112.37 km`), and `43113` Satara (`114.20 km`).

---

## 7. `districtnowcast` Quality Summary (138 Rows, All `Date = 2026-12-30`)

- **Color distribution:** `1` (Green): **134** | `2` (Yellow): **4** | `3` (Orange): **0** | `4` (Red): **0**
- **Color-vs-category consistency:** **0 mismatches** across all 138 rows.
- **`cat1..cat19` active counts:** `cat1=1` (134 Green rows = "No Weather"), `cat2=2` (4 rows, Light rain), `cat3=3` (4 rows, Light snow). All other numeric categories `0`; `cat16` empty on all 138 rows.
- **`message` field:** **Empty string `""` on ALL 138 rows** (including the 4 active Yellow warnings!).
- **Active Yellow rows:** `566` **KULLU**, `567` **KANGRA**, `569` **CHAMBA**, `570` **LAHUL&SPITI** — all `toi="1458"`, `vupto="1758"`, `cat2=2`, `cat3=3`, `color=2`, `message=""`.
- **`toi` / `vupto` ambiguity:** 5 unique `toi` values (`1458, 1733, 1900, 2030, 2330`) and 5 unique `vupto` values (`0230, 1758, 2033, 2200, 2330`). Timezone (IST vs UTC) is **not** declared inside the JSON payload — document/verify timezone before comparing `vupto` against `Date.now()`.
- **Regional coverage:** **0 Maharashtra districts** present in this snapshot. Absence does **not** imply "All Clear."

---

## 8. Recommended Minimal Code Fixes (For Implementation Phase)

1. **Reject `99.9` / extreme temperature & departure sentinels in `parseImdCityForecastList()`** (`src/services/data/imd/imdApiGateway.ts:917`):
   - Treat `val === 99.9 || val === -99.9 || val === 999` (or out-of-range `T < -40 || T > 58`, `|dep| > 20`) as `null`.
   - Alternatively prefer `cityforecast` values when joining temperatures, since `cityforecast` already returned `'NA'` for those 4 `99.9` entries.
2. **Validate `current_wx` physical ranges in `parseImdCurrentWxList()`** (`src/services/data/imd/imdApiGateway.ts:877`):
   - Clamp/null `nebulosityOktas` when `< 0 || > 8` (treat WMO `9` as `null` — sky obscured, not 9/8 cloud fraction).
   - Flag/null `windSpeedKmh` when `> 150` (unless corroborated by cyclone/severe storm alert) to block `175.9`/`177.8` kt-conversion typos.
   - Validate `relativeHumidityPct` in `[0, 100]` and `temperatureC` in `[-40, 58]`.
3. **Exclude `cat1` ("No Weather") from `activeCategories` in `parseImdDistrictNowcastList()`** (`src/services/data/imd/imdApiGateway.ts:981–985`):
   - Start loop at `i = 2` (or skip `i === 1`), so Green districts have `activeCategories: []`.
4. **Filter OpenAQ stations by `datetimeLast` freshness** before feeding PM2.5/PM10 into any live card or index (rejecting 2018/2025 stale readings).
5. **Surface `obsAgeMinutes` / `freshness` and `distanceKm` / `isHyperlocal` prominently in UI & fusion logic:** never merge `STALE` (>8 h) IMD synoptic data into live hourly conditions or present Mahabaleshwar (68.55 km) as Pune's forecast.
6. **Add a clean `JSON.parse()` error guard** in `fetchImdGatewayEndpoint()` because IMD's gateway can stamp `Content-Type: application/json` onto non-JSON bodies.
