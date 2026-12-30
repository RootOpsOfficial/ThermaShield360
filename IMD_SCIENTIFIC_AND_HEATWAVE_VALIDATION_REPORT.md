# ThermaShield 360 — Scientific, Heatwave & GIS Validation Report

**Branch / Commit Audited:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)  
**Scope:** Agents D & G — Biometeorology / Thermal Physics, IMD Heatwave Criteria, Timezone Integrity, GIS & Spatial Logic, and Scientific Test Coverage  
**Audit Mode:** Read-only code inspection + offline Python 3.14 numerical verification (zero live calls to `api.imd.gov.in`; no existing source files modified)

---

## Executive Summary

ThermaShield 360's core biometeorological equations and IMD heatwave classifier have solid foundational guardrails — notably, **IMD `current_wx` observations are never forced into outdoor WBGT/UTCI calculations** without solar irradiance and wind-height conversion (`src/services/data/imd/imdClient.ts`, `src/services/normalization/normalizerService.ts:494`), UTCI strictly enforces Bröde et al. (2012) domain bounds instead of diverging, and `classifyHeatwaveDay` correctly compares unrounded departures against IMD thresholds.

However, this audit identified **2 P0-level integrity defects**, **6 P1-level scientific/spatial/timezone defects**, **8 P2-level defects**, and **6 P3-level gaps/cleanup items** across thermal risk scoring, UHI double-counting, humid-heat edge cases, coastal classification, synthetic map polygons/cooling claims, timezone formatting, and missing boundary tests.

| Severity | Count | Headline Themes |
| --- | :---: | --- |
| **P0** | 2 | Double-counting UHI offset in risk scores (`server.ts`, `municipalData.ts`); missing-`utci` null-coercion painting Extreme/OOB humid heat as green/Low (`thermalEngine.ts`, `municipalData.ts`, `RealtimeThermalHeatmap.tsx`) |
| **P1** | 6 | Warm-night criteria dead/unwired; UTC/browser-local timestamp bugs (missing `Asia/Kolkata`); `longRangeEarlyWarning.ts` stale "IMD unavailable" + false ERA5 "1991–2020" labels; `weatherService.ts` caching cold-start `INDETERMINATE` climatology timeout for 5 min; inconsistent convective wind height in `estimateMeanRadiantTemperature`; `GoogleThermalGisMap.tsx` dead thermal layer toggles |
| **P2** | 8 | Stull RH=100% / T<-20°C vs `PHYSICAL_LIMITS`; solar upper-bound mismatch (1400 vs 1500 W/m²); synthetic 5-vertex ward quads & leftover cooling claims (`4.2°C Cooler`, `-3°C`); `resolveWardByCoords` unbounded fallback; `InteractiveGisMap.tsx` SVG clamping & decorative rivers; `LocalHeatRiskMap.tsx` "satellite grid" mislabel & GPS overwrite; `server.ts` `UTCI null°C` string interpolation; limited 27-city coastal station list |
| **P3** | 6 | `MunicipalWardRealMap.tsx` legend omits `Unknown` & unused state; `RealGoogleRegionalMap.tsx` non-standard `'Harmful + Confidence'` label; `RealtimeThermalHeatmap.tsx` static wind arrow; `openMeteoClient.ts` DNI alias confusing audit trail; `data_status` vocabulary mismatch (`MODELLED` vs `STALE`); 9 missing offline boundary test groups |

---

## 1. Thermal Engine Audit (`src/server/thermalEngine.ts`)

### 1.1 Verified Compliant Controls
- **No forced IMD outdoor WBGT/UTCI:** `src/services/data/imd/imdClient.ts` does not import `thermalEngine.ts`. `src/services/normalization/normalizerService.ts:494` sets `solar = null` for IMD ground stations (`"Ground station does not report direct solar radiation flux"`). Confirmed safe.
- **Wind height adjustment (10 m → 2 m):** `wind10mTo2m` (`src/server/thermalEngine.ts:28-32`) applies the neutral logarithmic profile `u(2m) = u(10m) * ln(2/z0) / ln(10/z0)` with `z0` clamped to `[0.0001, 1.5]` m (default `0.1` m → ratio `0.6505`; `0.03` m → `0.7229`; `0.5` m → `0.4628`; `1.0` m → `0.3010`). `calculateWBGT` (`lines 137-139`) applies it by default and allows `{ windHeightM: 2 }` override. `evaluateUTCIWithStatus` (`line 600`) retains 10 m wind as required by COST Action 730.
- **Wet-Bulb Temperature (Stull 2011):** `calculateWetBulbTemp` (`lines 45-59`) enforces `T ∈ [-20, 50]°C` and `RH ∈ [5, 99]%`, and physical invariant `Tw <= Ta`. Verified reference vectors: `Tw(20, 50) = 13.7°C`, `Tw(35, 50) = 26.6°C`, `Tw(45, 50) = 35.2°C`, `Tw(40, 99) = 40.0°C`.
- **NOAA / NWS Heat Index:** `calculateHeatIndex` (`lines 153-188`) implements the official two-step Steadman-average gate (`simpleAvg < 80°F`), Rothfusz regression, and both low-RH (`R < 13, 80 <= T <= 112`) and high-RH (`R > 85, 80 <= T <= 87`) adjustments. Verified: `HI(26.6, 90) = 29.6°C`, `HI(32.2, 70) = 41.0°C`, `HI(40, 10) = 36.7°C`.
- **ITS-90 Saturation Vapour Pressure:** `calculateSaturationVapourPressureHpa` (`lines 194-212`) matches Hardy (1998) / Bröde et al. (2012) coefficients (`es(0) = 6.112`, `es(30) = 42.470`, `es(40) = 73.853`, `es(100) = 1014.18` hPa).
- **UTCI 6th-Order Polynomial & Domain Enforcement:** `UTCI_DOMAIN_BOUNDS` (`lines 239-248`) and `validateUTCIInputs` (`lines 250-275`) enforce `t2m ∈ [-50, 50]°C`, `Tmrt - Ta ∈ [-30, 70]°C`, `va10m ∈ [0.5, 17] m/s`, `wvp ∈ [0, 5.0] kPa`. `evaluateUTCIWithStatus` (`lines 573-627`) returns `{ value: null, status: 'OUT_OF_BOUNDS' }` rather than letting the polynomial blow up.
- **Empirical Transparency:** `estimateGlobeTemp` (`lines 61-93`), `calculateWBGT` (`lines 100-144`), and `calculateTraceableWBGT` (`line 687`) explicitly document that the globe model is an empirical shortwave-wind approximation (`NOT Liljegren 2008`).
- **Thermal Stress Banding:** `categorizeThermalStress` (`lines 740-776`) returns `'UNKNOWN'` when both WBGT and UTCI are null, applies COST Action 730 Extreme threshold `UTCI > 46°C`, and falls back to the remaining valid index when one is null.
- **Solar Radiation (GHI vs DNI):** Primary providers request `shortwave_radiation` (GHI): `weatherService.ts:449`, `openMeteoClient.ts:32`, `ecmwfClient.ts:33`, `gfsClient.ts:33`, `era5Client.ts:37`, `spatialHeatmapService.ts:154`.

### 1.2 Defects Found in Thermal Engine & Call Sites

| ID | Sev | Location | Defect | Impact | Minimal Fix |
| --- | :---: | --- | --- | --- | --- |
| **SCI-01** | **P0** | `src/server/thermalEngine.ts:832-835` & `src/server/municipalData.ts:71-75` | `calculateCompositeRiskScore` returns `{ score: 0, level: 'Low', partial: false, available: false }` whenever `utci === null`, **even though `compositeRiskBreakdown` (`lines 791-824`) does NOT use `utci` at all**. In `municipalData.ts:71-75`, `thermalStressCategory` checks `'UNKNOWN'` (which is false when `wbgt` is valid!). | Extreme Indian humid coastal/monsoon heat pushes `wvp > 5.0 kPa` (verified: `36°C/85% = 5.06 kPa`, `38°C/76% = 5.04 kPa`, `40°C/68% = 5.02 kPa`, `42°C/62% = 5.09 kPa`, `45°C/55% = 5.28 kPa`), causing `utci = null` → **Municipal wards silently display `riskScore: 0, riskLevel: 'Normal'` during Extreme WBGT heat!** | Gate `calculateCompositeRiskScore` on `if (wbgt === null)` only (or return `level: 'UNKNOWN' as RiskLevel` when unavailable), and check `!composite.available` in `municipalData.ts:74`, `server.ts:831,1085,1137,1678`. |
| **SCI-02** | **P0** | `src/server/municipalData.ts:58-71` & `server.ts:1082-1085` | **Double-counting of ward UHI offset.** Both callers add `uhiOffsetDegC` (or `uhiOffsetDegC - 1.5`) into `wardTemp` / `areaTemp` before calling `calculateWBGT`, **and then pass `ward.uhiOffsetDegC` again** into `calculateCompositeRiskScore(wardWbgt, ..., ward.uhiOffsetDegC)` which computes `wbgt + uhi` (`thermalEngine.ts:806`). | Inflates high-UHI wards twice (e.g., Nagpur Itwari `+3.8°C` → effective `+7.6°C` heat-hazard boost; Mumbai Dharavi `+3.6°C` → `+7.2°C`). | Pass `0` as `uhiOffset` to `calculateCompositeRiskScore` whenever `wbgt` was already computed from a UHI-adjusted air temperature (or pass unadjusted ambient `wbgt` once and let `compositeRiskBreakdown` add `uhiOffset`). |
| **SCI-03** | **P1** | `src/server/thermalEngine.ts:224-233` & `613` | `estimateMeanRadiantTemperature` uses **10 m wind speed (`vaRaw`)** directly in `(1 + 0.08 * safeWind)` while `estimateGlobeTemp` uses **2 m wind speed (`wind2m`)** (`lines 137-139`), and lacks `solarIrradianceW > 1500` bounds checking. | Inconsistent convective cooling height between `Tg` and `Tmrt`; extreme solar spikes rely solely on `deltaMrtMaxC = 70` inside `validateUTCIInputs`. | Add `solarIrradianceW > 1500` guard returning `NaN`/null and document or convert convective wind consistently (keep `va10m` for UTCI polynomial itself). |
| **SCI-04** | **P2** | `src/server/thermalEngine.ts:47,81`, `src/services/validation/validationEngine.ts:26-34`, `src/server/weatherService.ts:132`, `src/server/spatialHeatmapService.ts:190` | **Domain boundary mismatches across modules:** `SOLAR_MAX` is `1400` in `validationEngine.ts`, `1500` in `thermalEngine.ts` & `weatherService.ts`, and **unbounded** in `spatialHeatmapService.ts:190`. `TEMP_MIN` is `-40°C` in `validationEngine.ts` / HI, `-50°C` in UTCI, `-20°C` in Stull Tw. `RH_MAX` is `100%` in `validationEngine.ts` / HI / UTCI, but **`99%` in Stull Tw** (`thermalEngine.ts:47`). | Saturated coastal/monsoon air (`RH = 100%`) fails `calculateWetBulbTemp` → `calculateWBGT` returns `null`, dropping the entire hour/grid cell from `weatherService` and `spatialHeatmapService`! Also `solar >= 1500` passes `spatialHeatmapService` validation. | Align `SOLAR_MAX = 1400` (or `1500` consistently) across all four files; clamp or handle `RH ∈ (99, 100]` in `calculateWetBulbTemp` (or document `Tw = Ta` at 100% saturation). |
| **SCI-05** | **P2** | `server.ts:906,1699,1701` | Template strings interpolate `UTCI ${utci}°C` without checking `utci === null`. | When humid heat pushes `wvp > 5.0 kPa`, citizen-facing explanations literally read `"UTCI null°C"`. | Format as `utci !== null ? \`UTCI ${utci}°C\` : 'UTCI out of polynomial domain (wvp > 5 kPa)'`. |
| **SCI-06** | **P2** | `src/server/weatherService.ts:289` | `feelsLike: hi !== null ? round1(hi) : round1(temp)` silently substitutes air temperature when Heat Index is null (out of bounds / invalid RH). | Masks invalid HI as dry-bulb temperature without flagging. | Return `null` when `hi === null` (matching `hourly` behavior at `line 318`). |
| **SCI-07** | **P3** | `src/services/data/openMeteo/openMeteoClient.ts:154-156` & `src/server/weatherService.ts:174,191` | `openMeteoClient.ts` aliases `shortwave_radiation` (GHI) into `current.direct_normal_irradiance`; `weatherService.ts` and `spatialHeatmapService.ts:183` fall back to `direct_normal_irradiance` if `shortwave_radiation` is absent. | Risks conflating beam-only DNI with horizontal GHI in future regressions or external audit tools. | Keep `shortwave_radiation` canonical and emit an explicit warning/flag when falling back to legacy DNI fixtures. |

**Additional Numerical Note (Heat Index at Extreme Indian Dry/Humid Heat):**  
`calculateHeatIndex` matches NWS equations accurately, but Rothfusz extrapolation at extreme Indian dry-bulb peaks produces physically aggressive values when RH is moderate-to-high (verified in Python: `HI(45°C, 40%) = 62.8°C`, `HI(47°C, 30%) = 59.2°C`, `HI(50°C, 50%) = 96.4°C`). Document NWS upper extrapolation limits for extreme temperatures >45°C.

---

## 2. Heatwave Classifier Audit (`src/server/heatwaveClassifier.ts`)

### 2.1 Verified Compliant Controls
- **IMD Regional Thresholds (`IMD_HEATWAVE_CRITERIA`, `lines 32-38`):** Plains `40°C`, Coastal `37°C`, Hilly `30°C`; departure `>= 4.5°C` (Heat Wave), `>= 6.5°C` (Severe Heat Wave); absolute Plains-only `>= 45°C` (Heat Wave) and `>= 47°C` (Severe Heat Wave).
- **Unrounded Departure Comparison (`lines 166-184`):** Compares `rawDepartureC = tmaxC - normalTmaxC` against `4.5` / `6.5` before rounding to 1 decimal place for display (`40.0 - 33.55 = 6.45` → `HEATWAVE`, displayed `6.5°C`).
- **Missing Normal → `INDETERMINATE` (`lines 192-201`):** When `Tmax >= minT` and `normalTmaxC === null` (and below absolute 45°C on Plains), returns `INDETERMINATE` rather than guessing.
- **2-Day Persistence Rule (`lines 285-355`):** `detectHeatwaveEpisode` computes `meetsTwoDayCondition = episodeLengthDays >= 2`, `heatwaveAlertStage` distinguishes single-day `'WATCH'` from `'HEATWAVE'`/`'SEVERE_HEATWAVE'`, and `heatwaveAlertCode` maps 1-day exceedance to `YELLOW`/`ORANGE` instead of `ORANGE`/`RED`.
- **Model-Derived vs Official IMD Declaration:** Clearly documented at `heatwaveClassifier.ts:5-14` and propagated in `weatherService.ts:404-407` and `server.ts:1886`.

### 2.2 Defects Found in Heatwave Classification & Wiring

| ID | Sev | Location | Defect | Impact | Minimal Fix |
| --- | :---: | --- | --- | --- | --- |
| **HW-01** | **P1** | `src/server/heatwaveClassifier.ts:224-255` (unused in `weatherService.ts`, `server.ts`, `longRangeEarlyWarning.ts`) | **Warm-Night criteria (`classifyWarmNight`) is implemented and unit-tested, but never called anywhere in runtime code.** | IMD Warm Night / Severe Warm Night alerts (critical for nighttime thermal recovery / mortality) are completely missing from `/api/weather/forecast`, `/api/heatwave/status`, and early-warning outputs. | Wire `classifyWarmNight(raw.tMin, normalTminC, raw.tMax, region)` into `weatherService.ts` (fetching `T2M_MIN` in `climatologyBaseline.ts`!) and expose `warmNightStatus` on `/api/heatwave/status`. |
| **HW-02** | **P1** | `src/server/weatherService.ts:242-248,432` | `CLIMATOLOGY_WAIT_MS = 3500` races NASA POWER; if NASA POWER is slow (>3.5s on cold start), `weatherService` sets `normalsAvailable: false` (`INDETERMINATE`) and **caches that result for the full 5-minute `CACHE_TTL_MS`**. | Transient slowness on NASA POWER causes 5 minutes of `INDETERMINATE` heatwave classifications even after the background climatology fetch completes and caches in `climatologyBaseline.ts`. | Use a short cache TTL (e.g., 30s) when `!normalsAvailable`, or invalidate the weather cache entry once `climPromise` resolves with valid normals. |
| **HW-03** | **P2** | `src/server/heatwaveClassifier.ts:51-79` | `KNOWN_INDIAN_COASTAL_STATIONS` contains only **27 cities** with a fixed 25 km radius (`COASTAL_STATION_MATCH_KM = 25`). | Unlisted coastal cities/districts (e.g., Alappuzha, Kollam, Karwar, Daman, Vapi, Haldia, Cuttack, Balasore, Kanyakumari-east/Nagercoil outskirts) silently default to `PLAINS` (`40°C` floor instead of `37°C`). | Expand list to cover major coastal IMD districts/observatories or add coastline-distance/polygon lookup; expose `isCoastalOverride` in query/UI when known. |
| **HW-04** | **P2** | `src/server/heatwaveClassifier.ts:357-368` | `interpolateMonthlyNormal` uses linear weight `w = Math.abs(pos - 0.5)` toward the neighbouring month assuming month means sit at mid-month, returning `null` if either neighbour is missing. | Sound approximation, but `dateIso` is not checked for valid calendar day (`2026-02-30` etc.), and a missing **neighbour** month nulls out the **entire** month instead of falling back to `here` with a flag. | Validate `d >= 1 && d <= daysInMonth` and guard malformed strings cleanly. |
| **HW-05** | **P3** | `src/server/heatwaveClassifier.ts:304` | `detectHeatwaveEpisode` notes `"IMD declares a heat wave when criteria hold on >= 2 consecutive days"` without repeating the `>= 2 stations in a meteorological sub-division` rule inside the returned `basis`/API payload (`heatwaveMeta.note` does include it at `weatherService.ts:405`). | Single-station / single-grid exceedance could be misread by downstream consumers inspecting only `episode.meetsTwoDayCondition`. | Add `spatialSubdivisionCriterionVerified: false` or concise caveat comment on `HeatwaveEpisode` JSDoc. |

---

## 3. Timezone Integrity Audit (`UTC` vs `Asia/Kolkata`)

| ID | Sev | Location | Defect | Impact | Minimal Fix |
| --- | :---: | --- | --- | --- | --- |
| **TZ-01** | **P1** | `src/components/RealtimeThermalHeatmap.tsx:396` | `toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })` omits `timeZone: 'Asia/Kolkata'`. | Displays viewer's browser timezone (not IST) for Indian locations. | Add `timeZone: 'Asia/Kolkata'` and append `' IST'`. |
| **TZ-02** | **P1** | `src/server/spatialHeatmapService.ts:377-382` | `now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })` omits `timeZone: 'Asia/Kolkata'`. | On UTC cloud hosts (Render), server-generated heatmap `timestamp` renders **UTC time with no TZ label** (5h30m behind IST). | Add `timeZone: 'Asia/Kolkata'` and append `' IST'`, or return ISO UTC and format client-side in IST. |
| **TZ-03** | **P1** | `src/server/longRangeEarlyWarning.ts:518,592,677,690` | Uses server-local `now.getMonth()` / `now.getFullYear()` (UTC on Render). | Between `00:00–05:30 IST` on the 1st of a month, the server is still in the previous month, shifting seasonal horizon windows by **1 full month**! | Derive current year/month via `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' })`. |
| **TZ-04** | **P2** | `src/services/data/nasa/power/nasaPowerClient.ts:24-26` | Uses `targetDate.setDate(targetDate.getDate() - 3)` (server-local day arithmetic) instead of `setUTCDate`. Also selects `keys.find(...)` (`line 99`) when the target UTC hour is missing. | Potential 1-day drift on non-UTC hosts; silent fallback to `00:00 UTC` (`05:30 IST`) sample masked as `LIVE` hour. | Use `setUTCDate`; mark `availability: 'DEGRADED'` and add warning if `selectedKey !== targetKey`. |
| **TZ-05** | **P2** | `src/services/data/imd/imdApiGateway.ts:879-882` | `parseImdCurrentWxTimeUtc` checks `ageMin < -60` (future skew >1h → `UNKNOWN`), which is good, **but** `src/services/validation/validationEngine.ts:218-230` does **NOT** flag negative `ageMinutes` (future observation timestamps!). | A future-skewed observation timestamp passes Check 5 (`rule_timestamp_freshness`) as fresh (`Math.abs(ageMinutes)`). | Add `if (ageMinutes < -15)` warning/failure in `validationEngine.ts:224`. |

**Verified Compliant Timezone Logic:**
- `parseLocalWallTimeToUtcIso` & `findCurrentLocalHourIndex` (`src/services/data/openMeteoLimiter.ts:43-81`) correctly handle IST `+19800s` offsets and UTC/IST midnight rollovers.
- `weatherService.ts:178`, `ecmwfClient.ts:169`, `gfsClient.ts:169`, `gefsClient.ts:166`, `openMeteoClient.ts:149`, and `provenanceLedger.ts:135-145` all convert/format properly using `utc_offset_seconds` or `timeZone: 'Asia/Kolkata'`.
- `parseImdCurrentWxTimeUtc` (`imdApiGateway.ts:861-889`) correctly treats `current_wx` `Time` as UTC synoptic hour with honest `FRESH` (<=240m) / `AGING` (<=480m) / `STALE` (>480m) buckets.

---

## 4. GIS, Spatial Geometry & Map Component Audit

### 4.1 `src/server/geoData.ts` & Station Proximity Logic

Automated Python 3.14 audit of `src/server/geoData.ts`:
- **Counts:** 52 ward items, 20 `PROTECTION_POINTS`, 38 `HEALTHCARE_FACILITIES`.
- **Integrity Passes:** Zero duplicate IDs, zero duplicate ward centers, zero duplicate names, zero unclosed polygons, zero ward centers outside their own bounding box, all ward/protection/healthcare coordinates lie inside India (`6.0–37.5°N, 68.0–97.5°E`).
- **KNOWN_IMD_WMO_OBSERVATORY_COORDS (`src/services/data/imd/imdApiGateway.ts:349-353`):** Cleanly scoped to ONLY 3 synoptic stations absent from `cityforecastloc`: `43063` (Pune-Shivajinagar, `18.53, 73.85`), `43067` (Pune-Pashan, `18.536, 73.805`), `43069` (Baramati, `18.15, 74.58`), explicitly tagged with `coordSource: 'WMO_STATION_REGISTRY'` vs `'IMD_CITYFORECASTLOC'` (`imdApiGateway.ts:1093-1102`). Zero weather values stored.
- **Station Distance Thresholds Audited:**
  - `15 km` — `resolveNearestImdObservation` default `maxHyperlocalKm` (`imdApiGateway.ts:479,1062`).
  - `25 km` — `resolveNearestImdCityForecast` default `maxHyperlocalKm` (`imdApiGateway.ts:1151`) and `COASTAL_STATION_MATCH_KM` (`heatwaveClassifier.ts:81`).
  - `50 km` — `imdClient.ts:99` `isNearEnough` gate (beyond 50 km marks IMD record `DEGRADED`).
  - `100 km` — `server.ts:1849` cap for attaching `imdOfficialDeparture` on `/api/heatwave/status` (acceptable **only** when `distanceKm` and `isHyperlocal: false` are surfaced clearly in UI).

| ID | Sev | Location | Defect | Impact | Minimal Fix |
| --- | :---: | --- | --- | --- | --- |
| **GIS-01** | **P2** | `src/server/geoData.ts` (all 52 wards) | **100% (52/52) of ward polygons are synthetic 5-vertex (4-corner closed quad) bounding boxes**, NOT authoritative municipal GIS ward polygons (PMC/BMC/NMC/MCD). | Visualized boundaries in `LocalHeatRiskMap`, `MunicipalWardRealMap`, and `InteractiveGisMap` look like rectangular blocks rather than real wards. (`MunicipalWardRealMap.tsx:274` discloses this; others do not.) | Add `boundarySource: 'APPROXIMATE_QUAD'` metadata and display the disclosure badge on `LocalHeatRiskMap` and `InteractiveGisMap` until official municipal GeoJSON/Shapefiles are ingested. |
| **GIS-02** | **P2** | `src/server/geoData.ts:1424,1512` | **Leftover unverified synthetic cooling claims:** `'Dense Tree Canopy (4.2°C Cooler)'` (`line 1424`) and `'Microclimate Waterfront Cooling (-3°C)'` (`line 1512`). | Violates the repository's zero-fabrication scientific policy; no in-situ thermometer network measures `-4.2°C` or `-3°C` cooling deltas. | Remove exact `°C` delta claims → `'Dense Tree Canopy (unmeasured shading)'` and `'Waterfront Tree Canopy (unmeasured)'`. |
| **GIS-03** | **P2** | `src/server/geoData.ts:1344-1365` | `resolveWardByCoords` falls back unconditionally to the nearest ward center in `ALL_REGIONAL_WARDS` with **no maximum distance cap**. | Mitigated in `server.ts:402-406` (`distKm <= 8`), but any direct caller for a rural/unlisted city (e.g., Jodhpur or Shillong) silently receives an unrelated ward hundreds of km away. | Return `CuratedWardInfo | null` when `minDistance > 45` km (or add explicit `maxDistanceKm = 15` parameter). |

### 4.2 Map Component Audit

| Component | Status | Exact Defects (file:line) |
| --- | :---: | --- |
| `src/components/RealtimeThermalHeatmap.tsx` | **P0 / P1 / P3** | **(P0, lines 254-267 & 573-576):** `drawHeatmap` and `markersLayerRef` do NOT null-guard `cell.utci` (or `cell.wbgt`). When `activeMetric === 'utci'` and `cell.utci === null` (humid heat `wvp > 5 kPa`), `(null - minVal) / range` evaluates as `< 0 → 0`, painting **Extreme/OOB humid heat as Emerald Green ("Low Risk")**! **(P1, line 396):** `toLocaleTimeString` missing `timeZone: 'Asia/Kolkata'`. **(P3, lines 586-604):** `showWindArrows` renders a static right-pointing `➔` ignoring actual wind direction. |
| `src/components/GoogleThermalGisMap.tsx` | **P1 / P2** | **(P1, lines 222-233 & 393-400):** Layer selector exposes `'Thermal Stress (WBGT)'` and `'Heat Risk Composite'` buttons, yet `filteredPlaces` ignores them and renders NO thermal overlay (dead layer toggles). **(P2, line 456):** Hardcodes `'Open-Meteo (model analysis):'` instead of `weatherCurrent.provider` / `STALE` state / `imdObservation`. **(P2, lines 203-219):** Silent fallback to curated `protectionPoints` (`rating: 4.5`, `distanceKm || 0.5`) with no `"CURATED / UNVERIFIED"` label. |
| `src/components/LocalHeatRiskMap.tsx` | **P2** | **(P2, line 425):** Loading text claims `"Analyzing local thermal satellite grid..."` (data is Open-Meteo NWP model analysis, NOT satellite imagery). **(P2, lines 167-169):** Calls `requestBrowserGps()` unconditionally on mount even when explicit `initialLat`/`initialLon` props are passed. **(P2, line 314):** Tooltip renders `Score: ${props.risk_score}` without checking `profile_available`. |
| `src/components/InteractiveGisMap.tsx` | **P2** | **(P2, lines 116-117, 253-305):** Synthetic SVG map (`viewBox="0 0 800 600"`) with hardcoded decorative bezier river paths (Pune/Mumbai/Delhi) and edge-clamping in `geoToSvg` that distorts out-of-bounds points. **(Compliant, lines 147-151):** `'Heatwave Risk'` honestly displays `"Ward-level heat-wave data not available"`. |
| `src/components/municipal/MunicipalWardRealMap.tsx` | **P3** | **(Compliant, lines 163-170, 274):** Honest circular centroid footprint when `bounds.length < 3`, legend explicitly states `"approximate ward footprint (unverified)"`. **(P3, lines 157-163, 264):** Popup renders `riskScore` even when `riskLevel === 'Unknown'`, and legend omits `'Unknown'` (`#94A3B8`). Unused `availableCities` (`lines 99-107`). |
| `src/components/disaster/RealGoogleRegionalMap.tsx` | **P3** | **(Compliant, lines 146-159, 419-460):** Clean missing-API-key state, honest legend (`MODEL — NOT OFFICIAL IMD`), includes `'No live data'` pin. **(P3, lines 71-72, 103, 433):** Unused `mapZoom`/`mapError` state; non-standard `'Harmful + Confidence'` severity label. |

---

## 5. Scientific Test Suite Gap Analysis

Inspected `src/tests/scientificVectors.test.ts` (226 lines) and `src/tests/heatwaveAndWeather.test.ts` (522 lines). Existing coverage is clean and deterministic, **missing these 9 boundary/regression test groups:**

1. **Humid-heat `UTCI = null` composite risk regression:** `calculateCompositeRiskScore(33.5, null, 60, 14, 1.5)` must NOT return `{ score: 0, level: 'Low' }` (tests **SCI-01**).
2. **Double-UHI prevention test:** Verify `municipalData.ts` / `/api/citizen/local-risk-map` apply `uhiOffsetDegC` exactly once (tests **SCI-02**).
3. **Exact IMD threshold boundaries:** `departure = 4.49` vs `4.50`, `6.49` vs `6.50`; Plains `44.9` vs `45.0`, `46.9` vs `47.0`; Coastal `36.9` vs `37.0`; Hilly `29.9` vs `30.0`; `elevation === 1000` m; `isCoastal: false` overriding coastal lookup; leap-year `interpolateMonthlyNormal(..., '2024-02-29')`.
4. **Warm-night runtime integration:** Verify `weatherService` attaches warm-night assessment using `T2M_MIN` normals (tests **HW-01**).
5. **Thermal engine edge cases:** `calculateWBGT` with `{ windHeightM: 2 }` vs `10`, nighttime `solar = 0`, `RH = 100%` coastal monsoon air, `estimateMeanRadiantTemperature` with `solar > 1500`, high-RH NWS Heat Index adjustment (`R > 85, 80 <= T_F <= 87`), and extreme Indian dry/humid heat (`47°C, 30%`).
6. **`unitConverter.ts` full coverage:** `kelvinToCelsius`, `fahrenheitToCelsius`, `knotsToMs`, `mphToMs`, `paToHpa`, `kpaToHpa`, `inhgToHpa`, `mjPerM2HrToWm2`, `calculateHaversineDistanceKm` zero/antipodal, `calculateRhFromDewPoint` with `Td > T`.
7. **GHI vs DNI preference in `weatherService.ts`:** Existing test fixture (`heatwaveAndWeather.test.ts:258`) only supplies `direct_normal_irradiance`! Add a fixture containing **both** `shortwave_radiation` and `direct_normal_irradiance` to verify `shortwave_radiation` wins.
8. **`imdApiGateway.ts` parsers & station provenance:** `parseImdCurrentWxTimeUtc` (UTC hours `0/9/21`, future skew, 240/480 min boundaries), `parseImdNumeric` (`NIL`, `--`, `--:--`, `N/A`), `KNOWN_IMD_WMO_OBSERVATORY_COORDS` (`43063/43067/43069`) `coordSource` tagging, and `15/25/50/100 km` thresholds.
9. **`multiSourceFusionEngine.ts` & `spatialHeatmapService.ts`:** Multi-source divergence (`spread > 3.0°C`), moderate (`1.5–3.0°C`), `Open-Meteo` de-duplication when `ECMWF`/`GFS` are live, `DEGRADED` half-weighting, `spatialHeatmapService` `ghi >= 1500` rejection, `utci === null` propagation, and `Asia/Kolkata` timestamp check.
