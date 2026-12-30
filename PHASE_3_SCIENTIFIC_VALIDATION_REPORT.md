# Phase 3 — Scientific & Meteorological Validation Report

**Branch:** `feat/thermashield-remediation` (Wave 1 commit `e2f3352`, Wave 2 test vectors in working tree)  
**Scope:** Biometeorological indices, meteorological physics, unit conversions, IMD heatwave & warm-night classification, timezone alignment, ERA5 reanalysis semantics, and multi-source fusion agreement.

> **Verification environment caveat:** This sandbox has **no `node`, `npm`, or `tsc`**. All numerical reference vectors below were verified by porting and running the exact updated equations in **Python 3.14**. The TypeScript test suites (`src/tests/scientificVectors.test.ts`, `src/tests/heatwaveAndWeather.test.ts`, `src/tests/deploymentReadiness.test.ts`, `src/tests/providerAvailabilityAndRecovery.test.ts`) have **NOT yet been executed** under Node.js 22 / `tsx` and must be run in CI before merge.

---

## 1. Formula, Constants, Units & Validity Domain Matrix

| Metric / Helper | Source File | Standard / Basis | Inputs & Units | Enforced Validity Bounds | Missing / OOB Output | Known Limitations |
|---|---|---|---|---|---|---|
| **Wet-Bulb Temperature (`Tw`)** | `src/server/thermalEngine.ts` (`calculateWetBulbTemp`) | Stull (2011) empirical fit (`0.151977`, `8.313659`, `1.676331`, `0.00391838`, `0.023101`, `4.686035`) | `tempC` (°C), `rhPct` (%) | `T ∈ [-20, 50]°C`, `RH ∈ [5, 99]%`, physical clamp `Tw ≤ Ta` | `null` (`OUT_OF_BOUNDS` in traceable wrapper) | Assumes `1013.25 hPa`; accuracy degrades at high altitude; MAE `< 0.3°C` inside valid domain |
| **Wind Profile (`10m → 2m`)** | `src/server/thermalEngine.ts` (`wind10mTo2m`) | Neutral logarithmic boundary layer: `u2 = u10 · ln(2/z0) / ln(10/z0)` | `u10Ms` (m/s), `z0` (m, default `0.1`) | `z0 ∈ (0.0001, 1.5] m`; non-positive/non-finite `u10 → 0` | `0` | Neutral stability only; urban street canyons vary with morphology & atmospheric stability |
| **Black Globe Temp (`Tg`)** | `src/server/thermalEngine.ts` (`estimateGlobeTemp`) | Empirical shortwave-wind heuristic: `ΔTg = (S · 0.015) / (1 + 0.08 · max(0.5, u2m))` | `tempC` (°C), `GHI` (W/m²), `wind2m` (m/s) | `GHI ∈ [0, 1500] W/m²`, `wind2m ≥ 0` | `null` | **NOT Liljegren et al. (2008)** radiative-convective energy balance; weaker wind sensitivity than physical 150 mm globe |
| **WBGT (outdoor)** | `src/server/thermalEngine.ts` (`calculateWBGT`) | ISO 7243 weights: `0.7·Tw + 0.2·Tg + 0.1·Ta` | `Ta` (°C), `RH` (%), `GHI` (W/m²), `u10` (m/s → converted to `u2m`) | Inherits `Tw` + `Tg` bounds; `{ windHeightM: 2 \| 10 }` option | `null` (`OUT_OF_BOUNDS` in traceable wrapper) | Derived approximation (not measured); uses Open-Meteo `shortwave_radiation` (GHI) as of `e2f3352` |
| **Heat Index (`HI`)** | `src/server/thermalEngine.ts` (`calculateHeatIndex`) | NOAA/NWS two-step Steadman-average (`simpleAvg = 0.5·(simple + T)`) + Rothfusz 9-term polynomial + low/high RH adjustments | `tempC` (°C → °F), `rhPct` (%) | `RH ∈ [0, 100]%`, `T ∈ [-40, 60]°C`; low-RH adj `RH<13, T∈[80,112]°F`; high-RH adj `RH>85, T∈[80,87]°F` | `null` (`OUT_OF_BOUNDS` in traceable wrapper) | Assumes shady/light-wind reference exposure (no direct solar load term) |
| **Sat. Vapour Pressure (`es`)** | `src/server/thermalEngine.ts` (`calculateSaturationVapourPressureHpa`) | Hardy (1998) ITS-90 formulation over liquid water (`g0..g7`, `T^(i-2)`) | `tempC` (°C → K), output `hPa` | Smooth across liquid range | N/A | Over liquid water (not ice below 0°C) |
| **Mean Radiant Temp (`Tmrt`)** | `src/server/thermalEngine.ts` (`estimateMeanRadiantTemperature`) | Empirical GHI-and-wind heuristic: `ΔTmrt = (S · 0.02) / (1 + 0.08 · max(0.5, v))`; nighttime `Tmrt = Ta` | `tempC` (°C), `GHI` (W/m²), `windSpeedMs` (m/s) | Non-negative `GHI` | Returns `Ta` if `GHI ≤ 0` | Ignores solar zenith angle, albedo, and longwave radiative trapping (not RayMan/SOLWEIG) |
| **UTCI** | `src/server/thermalEngine.ts` (`calculateUTCIPolynomial`, `evaluateUTCIWithStatus`, `calculateUTCI`) | Bröde et al. (2012) / COST Action 730 / ECMWF `thermofeel` 210-term 6th-order polynomial | `t2m` (°C), `Tmrt` (°C), `va` (**10m** m/s), `wvp` (kPa) | `t2m ∈ [-50, 50]°C`, `Tmrt−Ta ∈ [-30, 70]°C`, `va ∈ [0.5, 17] m/s`, `wvp ∈ [0, 5.0] kPa`, `RH ∈ [0, 100]%` | `null` + `'OUT_OF_BOUNDS'` (never emits runaway extrapolation) | Extreme humid heat (`wvp > 5 kPa`, e.g. `42°C/80% RH`) lies outside the polynomial domain; `categorizeThermalStress` falls back to valid WBGT |
| **Stress Category** | `src/server/thermalEngine.ts` (`categorizeThermalStress`) | WBGT (`26/29/32°C`) + COST Action 730 UTCI (`32/38/46°C`) with optional `tempC` gates (`24/28/32°C`) | `wbgt`, `utci`, `tempC?` | Finite check on both indices | `'UNKNOWN'` if **both** indices null/non-finite | Uses available index if only one is valid (e.g. WBGT during `wvp > 5 kPa`) |
| **Dew Point / RH** | `src/services/normalization/unitConverter.ts` (`calculateDewPoint`, `calculateRhFromDewPoint`) | Alduchov-Eskridge (1996) (`c=6.1094`, `a=17.625`, `b=243.04`) | `T` (°C), `RH` (%) / `Td` (°C) | `T ∈ [-45, 60]°C`, `RH ∈ (0, 100]%`, `Td ∈ [-80, 60]°C` | `null` (`RH=0` undefined) | Shared across fusion engine (duplicate removed in `e2f3352`) |
| **IMD Heatwave** | `src/server/heatwaveClassifier.ts` (`classifyHeatwaveDay`, `heatwaveAlertCode`, `heatwaveAlertStage`) | IMD numeric criteria: Plains `≥40°C`, Coastal `≥37°C`, Hilly `≥30°C`; dep `≥4.5°C` HW, `≥6.5°C` Severe; abs Plains `≥45/47°C`; 2-consecutive-day persistence | `tmaxC`, `normalTmaxC`, `region` | Unrounded `tmaxC - normalTmaxC` compared; rounded only for display | `INDETERMINATE` when `Tmax` or normal missing | Single-point model criteria, **NOT** an official IMD declaration (IMD uses 2+ stations and `1991–2020` normals; app uses NASA POWER `2001–2020` coarse `0.5°×0.625°` normals) |
| **IMD Warm Night** | `src/server/heatwaveClassifier.ts` (`classifyWarmNight`) | IMD Warm Night: gated on daytime `Tmax ≥` regional floor; `Tmin` dep `4.5–6.4°C` Warm Night, `≥6.5°C` Severe | `tminC`, `normalTminC`, `tmaxC`, `region` | Finite checks + daytime floor gate | `INDETERMINATE` if `Tmax` meets floor and `Tmin`/normal missing | Requires daily `Tmin` climatological normal (not yet wired into live endpoints) |

---

## 2. Key Scientific Bugs Fixed in Wave 1 (`e2f3352`)

1. **ERA5 "climatological anomaly" bug (Critical, `SCI-1`)**: `era5Client.ts` fetched a single day 7 days ago and averaged 24 hours; `multiSourceFusionEngine.ts` subtracted it from current afternoon forecast temperature. Fixed: `climatologicalAnomalyDegC` is now strictly `null` when only a single-day archive exists; honest labelling applied.
2. **Server-UTC vs location-local timezone shift (Critical, `SCI-2`)**: `ecmwfClient.ts` and `gfsClient.ts` indexed `timezone=auto` arrays with `new Date().getHours()` (UTC on Render = 5.5 h phase shift for India). Fixed via shared `parseLocalWallTimeToUtcIso` and `findCurrentLocalHourIndex` helpers in `openMeteoLimiter.ts`.
3. **UTCI polynomial extrapolation blow-up (High, `SCI-3`)**: Missing Bröde et al. (2012) bounds previously produced `-1391.47°C` at `va=40 m/s` and `72.88°C` at `42°C/80% RH` (`wvp=6.57 kPa`). Fixed with strict domain checking, `OUT_OF_BOUNDS` status, wind clamping `[0.5, 17]`, and removal of the `solarOrMrt === tempC` dusk shortcut.
4. **Mislabelled Liljegren WBGT, DNI vs GHI, missing 10m→2m wind conversion (High, `SCI-4`)**: Switched Open-Meteo `weatherService.ts` and `spatialHeatmapService.ts` to `shortwave_radiation` (GHI), added `wind10mTo2m` (used for WBGT only), and removed false `"Liljegren"` claims.
5. **Long-range `"HEATWAVE IS COMING"` from climatology & `"null%"` bug (High, `SCI-5`)**: Separated operational 2-day heatwave verdicts from seasonal 20-year normals (`SEASONAL_WARM_CLIMATOLOGY`, type widened in `src/types.ts`), eliminated `"null%"` text, separated raw vs UHI-adjusted peaks, and reported `null` inter-model confidence for `< 2` models (`SINGLE_SOURCE` in `multiSourceFusionEngine.ts`).
6. **Hardcoded wind, COST 730 Extreme threshold, `null→'Low'` (Medium, `SCI-6`)**: `categorizeThermalStress` now returns `'UNKNOWN'` when both indices are null and uses `UTCI > 46°C` for Extreme.
7. **NWS Heat Index `<80°F` gate (Medium, `SCI-7`)**: Fixed `-1.9°C` discrepancy at `26.6°C / 90% RH` and `-1.4°C` at `27.0°C / 0% RH`.
8. **IMD coastal floor, rounding before compare, 1-day persistence & Warm Night (Medium, `SCI-8`)**: Added 27 real coastal station lookup + explicit `isCoastal`/`regionOverride`, unrounded departure comparison, `heatwaveAlertStage()` `'WATCH'` / `'YELLOW'` 1-day rule, and `classifyWarmNight()`.
9. **Climatology negative-cache TTL & unit validation (Medium, `SCI-9`)**: Transient NASA POWER failures cached 2 min instead of 12 h; bounded LRU caches across `weatherService` (500), `spatialHeatmapService` (200), `climatologyBaseline` (500); `calculateDewPoint` validates bounds and `kmhToMs` retains full precision.

---

## 3. Verified Python 3.14 Reference Vectors

```text
wind10mTo2m(5.0 m/s):
  z0=0.03: 3.615 m/s (ratio=0.723)
  z0=0.1 : 3.253 m/s (ratio=0.651)
  z0=0.5 : 2.314 m/s (ratio=0.463)
  z0=1.0 : 1.505 m/s (ratio=0.301)

Stull Tw:
  (20°C, 50%) = 13.7°C | (35°C, 50%) = 26.6°C
  (45°C, 100%) = null  | (45°C, 2%) = null | (55°C, 50%) = null | (-25°C, 50%) = null

ITS-90 es(hPa):
  0°C = 6.112 | 30°C = 42.470 | 40°C = 73.853 | 100°C = 1014.18

NOAA/NWS Heat Index (two-step):
  (26.6°C, 90%) = 29.6°C | (27.0°C, 0%) = 26.4°C | (32.2°C, 70%) = 41.0°C | (40.0°C, 10%) = 36.7°C
  (35°C, 105%) = null    | (35°C, -5%) = null

UTCI (Bröde 2012):
  (20, 20, 0.5, 50%) = 19.85°C | (30, 30, 1.0, 50%) = 30.31°C
  (30, 60, 1.0, 50%) = 37.92°C | (40, 60, 2.0, 50%) = 47.69°C
  OOB va=40, va=0, wvp=6.57 kPa (42°C/80%), Ta=55 => (null, 'OUT_OF_BOUNDS')
  Dusk (Ta=35°C, GHI=35 W/m²) => 36.18°C (VALID; shortcut removed)

WBGT (10m -> 2m log-wind):
  (35°C, 50%, 800 W/m², u10=2.5 m/s) = 31.2°C | shade = 29.1°C | RH=100% = null

Dew Point (Alduchov-Eskridge 1996):
  (30°C, 50%) = 18.4°C | RH=0 / -10 / 105 = null

IMD Heatwave & Warm Night:
  (40.0 vs 33.55, PLAINS) => HEATWAVE (raw 6.45 < 6.5)
  (40.0 vs 33.5,  PLAINS) => SEVERE_HEATWAVE (6.5)
  (37.5 vs 32.5, COASTAL) => HEATWAVE
  WarmNight (29/24/41, PLAINS) => WARM_NIGHT | (31/24/41) => SEVERE_WARM_NIGHT | (29/24/38) => NONE
```

---

## 4. Remaining Scientific Limitations & CI Verification Commands

- **Approximation disclosure**: WBGT and UTCI remain **model-derived approximations** (not direct black-globe / natural wet-bulb sensor measurements). A full Liljegren (2008) iterative energy-balance solver and 6-direction `Tmrt` radiation model remain future upgrades.
- **Climatology resolution**: Departure normals come from NASA POWER MERRA-2 (`0.5° × 0.625°`, `2001–2020`), not IMD station-level `1991–2020` daily normals.
- **Remaining hardcoded wind**: Verify `server.ts` `/api/adaptive-response` and `healthcareWorkspaceService.ts` `fiveDayOutlook` pass live wind / `d.windAtPeakMs` (tracked outside Wave 1/2 scientific file scope).
- **CI commands (Node.js 22+ required — NOT executed in this sandbox)**:
  ```bash
  npx tsx src/tests/scientificVectors.test.ts
  npx tsx src/tests/heatwaveAndWeather.test.ts
  npx tsx src/tests/deploymentReadiness.test.ts
  npx tsx src/tests/providerAvailabilityAndRecovery.test.ts
  ```
