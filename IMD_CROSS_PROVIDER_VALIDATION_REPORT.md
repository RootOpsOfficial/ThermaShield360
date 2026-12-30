# ThermaShield 360 — Cross-Provider Validation & Provenance Report

**Branch / Commit Audited:** `feat/thermashield-remediation` @ `d516a75` (`main` untouched @ `0c85196`)  
**Scope:** Multi-source fusion, Open-Meteo/ECMWF/GFS independence, station observation vs gridded forecast separation, ERA5/NASA POWER climatology integrity, confidence scoring, and IMD cross-provider comparison methodology  
**Audit Mode:** Read-only code inspection (zero live calls to `api.imd.gov.in`; no existing source files modified)

---

## Executive Summary

ThermaShield 360 already enforces several sound cross-provider controls:
- **Demo quarantine** (`src/services/fusion/multiSourceFusionEngine.ts:96-107`) blocks `DEMO`/`SIMULATED_REPLAY` records from entering fusion in `DATA_MODE=live`.
- **Aggregator de-duplication** (`multiSourceFusionEngine.ts:157-160`) excludes `Open-Meteo` whenever `ECMWF IFS` or `NOAA GFS` are live.
- **Observation vs Forecast quarantine** (`multiSourceFusionEngine.ts:146-175`) keeps IMD in-situ synoptic observations out of the NWP forecast weighted average.
- **Single-source honesty** (`multiSourceFusionEngine.ts:227-230`) sets `SINGLE_SOURCE` with `confidenceScorePct: null` instead of fabricating 80% agreement.
- **ERA5 single-day quarantine** (`multiSourceFusionEngine.ts:322-326`) prevents subtracting a single T-7d ERA5 daily mean from current-hour temperature as a fake climatological anomaly.

However, cross-provider auditing uncovered **3 P1-level defects** and **5 P2-level defects** affecting transport independence claims, stale IMD/ERA5 metadata in `longRangeEarlyWarning.ts`, unaligned bias/comparison calculations, and cache-key mismatch between `weatherService.ts` and `provenanceLedger.ts`.

---

## 1. Provider Transport & Independence Audit

| Source Name (in UI/Ledger) | Actual Upstream Host & Endpoint | Role | Transport Independence |
| --- | --- | --- | --- |
| **Open-Meteo** | `https://api.open-meteo.com/v1/forecast` (`openMeteoClient.ts:32`) | `OPERATIONAL_FORECAST` | Shared Open-Meteo IP rate-limit domain |
| **ECMWF IFS** | `https://api.open-meteo.com/v1/ecmwf` (`ecmwfClient.ts:33`) | `OPERATIONAL_FORECAST` | **NOT direct ECMWF S3/CDS.** Proxied via Open-Meteo |
| **NOAA GFS** | `https://api.open-meteo.com/v1/gfs` (`gfsClient.ts:33`) | `OPERATIONAL_FORECAST` | **NOT direct NOMADS.** Proxied via Open-Meteo |
| **NOAA GEFS** | `https://ensemble-api.open-meteo.com/v1/ensemble?models=gfs05` (`gefsClient.ts:32`) | `ENSEMBLE` | Open-Meteo domain (30-member GFS 0.5° ensemble) |
| **Copernicus ERA5** | `https://archive-api.open-meteo.com/v1/archive?models=era5` (`era5Client.ts:37`) | `REANALYSIS` (T-7d single day) | **NOT direct CDS API; NOT 1991–2020 baseline.** Proxied via Open-Meteo |
| **NASA POWER** | `https://power.larc.nasa.gov/api/temporal/...` (`nasaPowerClient.ts:27`, `climatologyBaseline.ts:154`) | `REANALYSIS` / `CLIMATOLOGY` | **Truly independent** (NASA LaRC) |
| **IMD (v1 Gateway)** | `https://api.imd.gov.in/api/v1/*` (`imdApiGateway.ts:83-260`) | `OBSERVATION` / `FORECAST` / `OFFICIAL_BULLETIN` | **Truly independent** (MoES / IMD, static IPv4 + JWT + X-API-KEY) |

### Key Independence Finding
- **Dynamical-core independence is real** between ECMWF IFS (`0.55` weight) and NOAA GFS (`0.45` weight), because they are separate global NWP models (`multiSourceFusionEngine.ts:85-89`).
- **Transport independence is FALSE** across all five `*.open-meteo.com` endpoints. A single Open-Meteo 429 cooldown (`openMeteoLimiter.ts`) or outage simultaneously degrades Open-Meteo, ECMWF IFS, NOAA GFS, NOAA GEFS, and ERA5.
- `multiSourceFusionEngine.ts:346-347` correctly appends `[transport: Open-Meteo proxy gateway]`, and `provenanceLedger.ts:204-207` labels them `"via Open-Meteo proxy"`. However, **`longRangeEarlyWarning.ts:206-214, 232-234, 543-544, 813-814, 852-853, 917`** omits the proxy caveat and refers to them as `"independent NWP cores"`.

---

## 2. Verified Cross-Provider & Provenance Defects

| ID | Sev | Location | Defect | Impact | Minimal Fix |
| --- | :---: | --- | --- | --- | --- |
| **XP-01** | **P1** | `src/server/longRangeEarlyWarning.ts:154,920` | Still labels ERA5 as `'Copernicus ERA5 reanalysis (WMO 1991–2020 baseline)'` in `fullNameForSource` and `modelsCompared`, contradicting `era5Client.ts:32-39` and `provenanceLedger.ts:207`. | Misleads authorities/users into believing a single T-7d daily mean is a 30-year WMO 1991–2020 climatological normal. | Change label to `'Copernicus ERA5 recent daily mean (T-7d via Open-Meteo archive proxy — NOT 1991–2020 baseline)'`. |
| **XP-02** | **P1** | `src/server/longRangeEarlyWarning.ts:16,525-530,842,852-853` | Hardcodes `"IMD official feed: NOT AVAILABLE (authorization required)"` in `methodology` and `imdSpecialLayer` narrative **even when `imdClient`/`imdApiGateway` is live-configured and returns `VERIFIED` data**. | Contradicts live IMD gateway status (`4/19` endpoints verified live on `api.imd.gov.in`) and suppresses real official departure context. | Condition wording on actual `imdRecord?.availability` / `getImdGatewayConfigStatus().configured`. |
| **XP-03** | **P1** | `src/services/fusion/multiSourceFusionEngine.ts:328-334` | `groundObservation.nwpBiasDegC = obs.temperatureC - fusedTemp` is computed **without checking temporal alignment (`|obs.observedAt - consensusValidTime|`) or spatial distance (`spatialDistanceKm`)**. | Comparing a 3-hour-old IMD synoptic observation 45 km away against the current-hour NWP model forecast produces a spurious "NWP bias" (e.g., diurnal cooling/warming mistaken for model error). | Compute `nwpBiasDegC` only when `obs.spatialDistanceKm <= 25` and `|Date.parse(obs.validTime) - Date.parse(activeValidTime)| <= 60 min`; otherwise set `null` with `biasNote`. |
| **XP-04** | **P2** | `src/services/fusion/multiSourceFusionEngine.ts:111-125` | `buildSourceComparison` populates `agreementWithFusedDegC` for **every** `LIVE`/`DEGRADED` source — including `ERA5` (T-7d) and `NASA POWER` (T-3d) — against *current-hour* `fusedTemp`. | Displays a meaningless multi-day-lagged delta alongside live NWP model spread. | Compute `agreementWithFusedDegC` only when `r.sourceRole === 'OPERATIONAL_FORECAST' || r.sourceRole === 'OBSERVATION'` and valid-time delta <= 60 min (otherwise `null`). |
| **XP-05** | **P2** | `src/services/fusion/multiSourceFusionEngine.ts:174-182` | `unquarantined.find(...)` selects the first `OBSERVATION` record regardless of `availability` (`LIVE` vs `DEGRADED`), `spatialDistanceKm`, or observation freshness. | If multiple station sources exist later, a stale/distant/degraded record could shadow a fresh local one. | Sort candidates by `LIVE > DEGRADED`, then ascending `spatialDistanceKm`, then newest `validTime`. |
| **XP-06** | **P2** | `src/server/weatherService.ts:258` vs `src/services/validation/provenanceLedger.ts:74,135` | **Spatial cache-key mismatch:** `weatherService.ts` caches by `lat.toFixed(2),lng.toFixed(2)` (~1.1 km bucket, 5-min TTL) while `provenanceLedger.ts` keys by `lat.toFixed(4):lng.toFixed(4)` (~11 m bucket, 60s TTL). | Minor GPS jitter (>11 m) causes `getCachedProvenanceLedger` cache misses in `weatherService.ts`, silently falling back from multi-model fusion to single-source Open-Meteo without surfacing why. | Align `getCachedProvenanceLedger` lookup rounding (e.g., `0.02°` tolerance / `toFixed(2)`) or document intentional exact-point matching. |
| **XP-07** | **P2** | `src/server/longRangeEarlyWarning.ts:51-53` vs `403` | Uses `HEATWAVE_THRESHOLD_C = 38.5` for seasonal warm-season banding (`climatology.heatProneMonthLabels`), while calling `fetchClimatologyBaseline(lat, lng, 40)` (so `climatologyBaseline.heatProneMonthKeys` uses `40°C`). | Internal disagreement between `climatologyBaseline.heatProneMonthKeys` (`>= 40°C`) and `report.climatology.heatProneMonthLabels` (`>= 38.5°C`) for the exact same location. | Unify or rename fields explicitly (`seasonalWarmMonthLabels38_5C` vs `imdPlainsFloorMonthKeys40C`). |
| **XP-08** | **P2** | `src/services/earlyWarning/multiHorizonLadder.ts:105-107,154` | Still states `"The GEFS client samples a single hour, which cannot support a medium-range exceedance probability"` (`line 154`) even though `gefsClient.ts:174-201` **now extracts 14-day `dailyTmax` per member**! Also `heatRisk` (`line 107`) collapses `'UNKNOWN'` into `'LOW'`! | Outdated unavailability reason hides existing 14-day GEFS capability; **when both `wbgt` and `utci` are null, `cat === 'UNKNOWN'` falls through the ternary to `'LOW'`** (safety bug!). | Fix ternary: `cat === 'UNKNOWN' ? 'NOT_AVAILABLE' : ...` and update `horizon_b` reason to explain actual status (ensemble daily Tmax available in `/api/early-warning/long-range`). |

---

## 3. Confidence Scoring Integrity

| Module | Behavior | Verdict |
| --- | --- | :---: |
| `multiSourceFusionEngine.ts:227-249` | `activeRecords.length === 0` → `NO_DATA` / `0%`; `=== 1` → `SINGLE_SOURCE` / `null`; `>= 2` → agreement score `[30, 95]%` decaying with `spreadTempDegC`. | **Sound** (correctly labelled inter-model agreement, not calibrated forecast skill). Minor note: `NO_DATA` uses `0` instead of `null`, slightly inconsistent with `SINGLE_SOURCE` (`null`). |
| `weatherService.ts:448` / `server.ts:1885` | `forecastConfidence: null` — explicitly notes no validated skill metric exists. | **Sound** |
| `longRangeEarlyWarning.ts:482-498,660` | Operational horizon uses fusion inter-model agreement only when `>= 2` cores respond; seasonal climatology horizons return `null`. | **Sound** |
| `server.ts:912` | Human-readable string states `"no forecast-skill metric is available"`. | **Sound** |

---

## 4. Recommended Cross-Provider Validation Methodology (IMD vs NWP / Reanalysis)

Because this agent is restricted from calling `api.imd.gov.in` directly, live side-by-side numeric comparison runs should be executed by `imd-live` or an automated CI verification script using the following protocol:

1. **Station Selection (stratified across Indian climate regimes):**
   - **Plains (Interior):** Pune-Shivajinagar (`43063`, `18.53, 73.85`, `WMO_STATION_REGISTRY`), Pune-Pashan (`43067`, `18.536, 73.805`, `WMO_STATION_REGISTRY`), Nagpur, New Delhi (Safdarjung), Baramati (`43069`, `18.15, 74.58`).
   - **Coastal:** Mumbai (Santacruz/Colaba), Chennai, Visakhapatnam, Kochi.
   - **Hilly (`>= 1000 m`):** Srinagar, Shimla / Dehradun uplands.
2. **Pairing Rules (strictly enforce before computing deltas):**
   - **Spatial match:** Report `distanceKm` and separate metrics by bucket: `<= 15 km` (hyperlocal), `15–25 km`, `25–50 km`, `50–100 km`. Reject comparisons `> 100 km`.
   - **Temporal match:** Align IMD `current_wx` UTC synoptic hour (`00/03/06/09/12/15/18/21 UTC`) to the **exact matching UTC hour** in Open-Meteo / ECMWF IFS / NOAA GFS (max `|Δt| <= 30 min`). Never compare lagged `current_wx` (>2h old) to current-hour NWP.
   - **Variable & Unit Parity:** `T2m` (°C), `RH2m` (%), `MSLP` (hPa — note Open-Meteo returns `surface_pressure`, **NOT** MSLP! Convert or fetch `pressure_msl` before comparing against IMD `Mean Sea Level Pressure`!), `Wind 10m` (`km/h / 3.6` → m/s, full precision).
3. **Heatwave Departure Cross-Check:**
   - Compare IMD `cityforecastloc.Today_Max_Departure_from_Normal` (IMD 1991–2020 station normals) against ThermaShield's NASA POWER 2001–2020 coarse-grid (`0.5°×0.625°`) `departureFromNormalDegC`.
   - Track classification agreement confusion matrix (`NONE / HEATWAVE / SEVERE_HEATWAVE / INDETERMINATE`), paying special attention to the `4.5°C` and `6.5°C` threshold boundaries and coastal `37°C` floor.
4. **Metrics to Record per Regime & Bucket:**
   - Sample size `N`, Mean Bias (`NWP - IMD`), MAE, RMSE, % within `±1.5°C` / `±3.0°C`, % within `±10% RH`, and missing-field rate.
5. **Known Structural Gaps Preventing Direct Parity Today:**
   - **No IMD solar irradiance (`GHI`):** IMD `current_wx` cannot independently validate outdoor WBGT/UTCI.
   - **Station vs grid elevation:** Mountain/plateau stations differ from `0.25°` NWP grid-cell elevation (requires standard `-6.5°C/km` lapse-rate check when `|Δelev| > 100 m`).
   - **Surface pressure vs MSLP:** Current Open-Meteo clients fetch `surface_pressure`, whereas IMD `current_wx` reports `Mean Sea Level Pressure` (`mslpHpa`). For Pune (~560 m elevation), that creates a **~62 hPa systematic offset** if compared directly!
   - **15/19 IMD gateway endpoints HTTP 404:** `districtwarning`, `aws_data`, `aws_data_mapping`, and `stationnowcast` are unavailable on `api.imd.gov.in`; only `current_wx`, `cityforecast`, `cityforecastloc`, and `districtnowcast` are live-verified.
   - **Static IPv4 gate:** Live cross-provider validation can only run from the registered egress host / `imd-live` runner.

---

## 5. Summary of Cross-Provider Comparison Coverage

| Check | Status | Notes |
| --- | :---: | --- |
| Demo quarantine in live mode | ✅ Verified | `multiSourceFusionEngine.ts:96-107` |
| Open-Meteo double-count prevention | ✅ Verified | `multiSourceFusionEngine.ts:157-160` |
| IMD observation excluded from NWP forecast average | ✅ Verified | `multiSourceFusionEngine.ts:146-175` |
| Single-source `null` confidence | ✅ Verified | `multiSourceFusionEngine.ts:227-230` |
| ERA5 single-day anomaly blocked | ✅ Verified | `multiSourceFusionEngine.ts:322-326` |
| `pressure_msl` vs `surface_pressure` parity | ⚠️ Gap | Open-Meteo clients fetch `surface_pressure`; IMD returns MSLP (~62 hPa diff at Pune) |
| Live IMD vs NWP numeric comparison table | ⏳ Deferred to `imd-live` | Zero live `api.imd.gov.in` calls made by `science-gis` per scope rule |
| `nwpBiasDegC` time/space gating | ❌ Defect (XP-03) | Computed without `Δt` / `distanceKm` gate |
| `longRangeEarlyWarning` ERA5 & IMD labels | ❌ Defect (XP-01, XP-02) | Outdated static labels contradict live code |
| `multiHorizonLadder` `UNKNOWN` → `LOW` bug | ❌ Defect (XP-08) | Fallthrough ternary turns `'UNKNOWN'` into `'LOW'` |
