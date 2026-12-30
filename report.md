# ThermaShield 360 — Architecture & Capabilities Overview

> **Note:** This document summarizes the repository's current architecture and known data limitations. For the authoritative audit and remediation status, see [`PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md`](./PHASE_5_QUALITY_AND_PERFORMANCE_REPORT.md), [`THERMASHIELD_IMPLEMENTATION_TRACKER.md`](./THERMASHIELD_IMPLEMENTATION_TRACKER.md), and [`docs/THERMASHIELD_TECHNICAL_AUDIT.md`](./docs/THERMASHIELD_TECHNICAL_AUDIT.md).

**System:** ThermaShield 360 — Heat-Risk Intelligence & Early Warning Platform  
**Primary Region:** India (curated approximate ward profiles for Pune & selected metro clusters; global/all-India model weather lookup)

---

## 1. Executive Summary

ThermaShield 360 provides five operational workspaces built on a unified Express + React/TypeScript codebase:
1. **Citizen & Outdoor Worker:** Model-based heat-stress indicators (empirical WBGT, Bröde UTCI, NOAA/NWS Heat Index), hourly/multi-day forecasts, walking-route comparisons (Google Routes + nearby Google Places when configured), and nearby healthcare lookup.
2. **Municipal Corporation:** Approximate ward heat-stress display (curated unverified ward profiles + live model weather), registered civic asset capacity (only when entered in Supabase), action queue, and alert publishing (role-gated).
3. **Healthcare & Facility Readiness:** Forecast heat-stress category, manually entered facility capacity/readiness checklist, and healthcare lookup. Hospitalization surge, mortality risk, and patient-demand models are **not implemented** and reported as `NOT AVAILABLE`.
4. **Disaster Management (EOC):** Regional thermal monitoring hydrated from live model weather, alongside official **NDMA SACHET CAP v1.2** bulletin ingestion (`GET /api/alerts/official-sachet`). Legacy static scenario metrics are stripped to `null` at runtime by `src/data/disasterSanitizer.ts`.

---

## 2. Core Modules & Actual File Paths

- **Thermal & Heatwave Engines:**
  - `src/server/thermalEngine.ts` — NOAA/NWS two-step Rothfusz Heat Index, Stull (2011) wet-bulb approximation (1013.25 hPa assumption, domain-checked), empirical solar-wind globe/MRT/WBGT approximation (**not** Liljegren 2008), logarithmic `wind10mTo2m()` helper for WBGT, and Bröde et al. (2012) UTCI polynomial with strict domain validation (`OUT_OF_BOUNDS` returned outside valid ranges).
  - `src/server/heatwaveClassifier.ts` — IMD plains/coastal/hilly thresholds with unrounded departure comparison, 1-day watch vs 2-consecutive-day heatwave staging, and `classifyWarmNight()`. Notes that departure normals come from NASA POWER `2001–2020` coarse reanalysis rather than official IMD `1991–2020` station normals.
  - `src/server/spatialHeatmapService.ts` — Batch Open-Meteo model-analysis grid (`shortwave_radiation` GHI) with bounded LRU caching and even stride sampling across the requested bounding box.
- **Data Providers & Validation:**
  - `src/server/weatherService.ts` — Open-Meteo current/hourly/daily model analysis (`shortwave_radiation` GHI) with bounded caching and `STALE` / `NOT AVAILABLE` semantics (no synthetic weather fallback).
  - `src/services/data/sachet/sachetCapClient.ts` — Zero-dependency NDMA SACHET CAP v1.2 client (RSS 2.0 XML + HTML-rendered feed, `ETag`, ray-casting polygon matcher).
  - `src/services/data/imd/imdClient.ts` — Honestly marked `NOT_AVAILABLE` (requires IMD API key, JWT, and static IPv4 whitelist).
  - `src/services/fusion/multiSourceFusionEngine.ts` & `src/services/validation/provenanceLedger.ts` — Multi-model comparison (explicitly noting Open-Meteo proxy transport for ECMWF/GFS and `T-7d` ERA5 daily mean limitations).
- **Routing, Places & Healthcare:**
  - `src/server/routingEngine.ts` & `src/server/googleRoutesService.ts` — Google Routes API v2 + true point-to-segment distance to Google Places within 300 m. Canopy percentage, shade benefit, and route-specific heat exposure are **not available**.
  - `src/server/placesService.ts` & `src/server/googlePlacesService.ts` — Throw `DataUnavailableError` when unconfigured/failing (no synthetic fallback centers or Pune default phone numbers).
  - `src/server/healthcareService.ts` — Queries Google Places or OpenStreetMap Overpass API across all regions (bed counts are `undefined` unless supplied by facility records); road routing uses OSRM and throws `DataUnavailableError` on failure.
- **Curated Geographic Datasets (Unverified):**
  - `src/server/geoData.ts` — Approximate 4-vertex ward footprints, centroid coordinates, and unverified project-estimate ward profiles (not official municipal GIS boundaries).
  - `src/data/allLocations.ts` — 191 curated Indian locality coordinates for quick switching.
- **Mapping Components (UI):**
  - `src/components/RealtimeThermalHeatmap.tsx` — Leaflet canvas heatmap calling `/api/weather/spatial-heatmap` with OSM fallback.
  - `src/components/GoogleThermalGisMap.tsx` — Optional Google Maps view (graceful fallback when `VITE_GOOGLE_MAPS_API_KEY` is unset; synthetic heat polygons removed).
  - `src/components/municipal/MunicipalWardRealMap.tsx` — Leaflet map rendering approximate ward footprints / centroid circles.
  - `src/components/disaster/RealGoogleRegionalMap.tsx` — Google Maps regional marker view with null-safe model temperatures.
  - `src/components/LocalHeatRiskMap.tsx` & `src/components/healthcare/LocationHeatRiskMap.tsx` — Leaflet single-area risk views.

---

## 3. Data Sources & Status Summary

| Source / Engine | Implementation | Status | Limitations |
| :--- | :--- | :--- | :--- |
| **Open-Meteo Weather API** | `src/server/weatherService.ts` | Live model analysis | Not a direct weather-station observation |
| **Spatial Heatmap API** | `/api/weather/spatial-heatmap` via `src/server/spatialHeatmapService.ts` | Live model grid | Visual Gaussian canvas smoothing, not physical kriging/IDW |
| **OpenStreetMap Overpass API** | `src/server/healthcareService.ts` | Live external | No bed counts, ICU availability, or real-time ER status |
| **Google Places / Routes / Geocoding** | `src/server/google*Service.ts`, `src/server/placesService.ts` | Optional (key required) | Returns `NOT AVAILABLE` (HTTP 503) when unconfigured |
| **NDMA SACHET CAP v1.2** | `src/services/data/sachet/sachetCapClient.ts` (`GET /api/alerts/official-sachet`) | Live bulletin feed | Public feed omits `ETag`; HTML-rendered feed observed |
| **IMD API v1** | `src/services/data/imd/imdClient.ts` | **NOT CONNECTED** | Requires API key, JWT, and static outbound IPv4 |
| **ERA5 (via Open-Meteo Archive)** | `src/services/data/copernicus/era5Client.ts` | Proxy (T-7d daily mean) | Not a 1991–2020 WMO climatological normal; CDS key unused |
| **Biometeorology Engine** | `src/server/thermalEngine.ts` | Model-derived | Empirical WBGT approximation (not Liljegren 2008); UTCI enforces Bröde bounds |
| **Ward Profiles** | `src/server/geoData.ts` | Curated / Unverified | Approximate 4-vertex footprints & project-estimate attributes |
| **Hospitalization / Mortality / Demand** | `healthcareWorkspaceService.ts`, `municipalData.ts` | **NOT AVAILABLE** | No validated epidemiological or facility-demand model |

---

## 4. Known Limitations & Pending Verification

- **No direct station observations:** All displayed weather metrics are numerical model analyses unless official IMD station feeds are authorized and wired.
- **No external SMS / WhatsApp dispatch:** Alert broadcasts are stored in Supabase (when configured) and displayed in-app only; no telephony gateway is wired.
- **No hospital EHR/ABDM sync:** Facility bed counts, ambulances, and readiness checklists require manual entry by approved healthcare staff.
- **Sandbox verification limit:** Node.js / npm / `tsc` are unavailable in the audit sandbox; TypeScript builds, unit tests, and live browser/network checks must be executed on Node `22.x` before production merge.
