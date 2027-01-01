# ThermaShield 360 — IMD, Official Alert & Provenance Role Integration Matrix

**Audit branch:** `feat/thermashield-remediation` @ HEAD `d516a75` (`main` untouched @ `0c85196`)  
**Scope:** Read-only frontend audit across **all 5 roles** (Citizen, Outdoor Worker, Healthcare, Municipal Corporation, Disaster Management Authority) + shared components, contexts, auth, and API client.  
**Live IMD API calls made:** None (strictly prohibited for this audit).  
**Source files edited:** None (audit + report only).

---

## Executive Summary

1. **Zero UI wiring to Phase 6 IMD & SACHET endpoints:**
   - `/api/imd/status`, `/api/imd/current`, `/api/imd/forecast`, `/api/imd/nowcast` — **0 frontend callers** across `src/`.
   - `/api/alerts/official-sachet` (NDMA SACHET CAP v1.2 official warnings) — **0 frontend callers** across `src/`.
   - `/api/weather/current` (`imdObservation` payload, `server.ts:1562-1573`) — **0 frontend consumers**.
   - `/api/heatwave/status` (`imdOfficialDeparture` payload, `server.ts:1829-1878`) — **0 frontend consumers**.
2. **Stale & misleading "not connected" / "LIVE" / "VERIFIED" copy:** Multiple Settings, Heat Situation, Sidebar, Header, and Validation UI components either falsely claim IMD is unintegrated or mislabel Open-Meteo model proxies as `"LIVE"` / `"CONNECTED"` / `"Sources Verified"` / `"LIVE SYNC"`.
3. **Outdoor Worker is NOT a dedicated role workspace:** Although marketed as a 5th role in `UserSelectionPage.tsx:58-67`, `LoginPage.tsx:405,806-814`, and `OnboardingPage.tsx:180-185,433-434`, there is **no `WorkerSidebar`, `WorkerContext`, `src/pages/worker/`, or `#worker/*` route**. `App.tsx:148-151` routes `user.role === 'worker'` straight into the **Citizen** workspace on the `thermal` page.
4. **Timezone integrity gap:** Only **1** frontend file formats timestamps in `Asia/Kolkata` (`DataValidationCenter.tsx:342`). Every other date/time display across Citizen, Healthcare, Municipal, Disaster, and `RealtimeThermalHeatmap` omits `timeZone: 'Asia/Kolkata'`, causing silent timezone drift for non-IST browsers/CI.
5. **Blank-screen & state bugs:** 6 of 10 Healthcare pages return `null` when `summary` is missing/loading/errored; `CitizenHomePage.tsx:104` fabricates `currentTemp + 2.8`; `CitizenSidebar.tsx` omits the `heatwave` route (`HeatwaveForecastPage.tsx` has **0** incoming links); `MunicipalAlertsPage.tsx:94-127` displays hardcoded green channel statuses (`LIVE SYNC` / `CONNECTED` / `STANDBY`); `DataValidationCenter.tsx:249,267,354-365` hardcodes "11 Providers" and 8 statically green audit checkmarks.
6. **External browser fetches:** **0 direct `fetch('https://...')` calls** to weather/IMD/Open-Meteo/SACHET providers in browser code (all weather APIs go through `/api/*`). Map tiles load from OSM/CARTO/Esri and login hero loads from Unsplash (`LoginPage.tsx:354`).

---

## Backend Endpoints Available vs Frontend Consumption

| Backend Endpoint / Field | Backend Source | Frontend Callers | Gap |
|---|---|---|---|
| `GET /api/imd/status` | `server.ts:2491-2500` | **0** | Not surfaced in `DataValidationCenter`, Settings, or status pills |
| `GET /api/imd/current?lat&lng` | `server.ts:2502-2512` | **0** | Official synoptic station observation invisible in all roles |
| `GET /api/imd/forecast?lat&lng` | `server.ts:2514-2524` | **0** | Official IMD city forecast (`cityforecastloc`) invisible |
| `GET /api/imd/nowcast?district&activeOnly` | `server.ts:2526-2536` | **0** | Official IMD district nowcast warnings invisible |
| `GET /api/alerts/official-sachet` | `server.ts:2539` | **0** | Official NDMA SACHET CAP v1.2 warnings invisible |
| `imdObservation` in `GET /api/weather/current` | `server.ts:1562-1573` | **0** | Dropped silently on the client |
| `imdOfficialDeparture` in `GET /api/heatwave/status` | `server.ts:1829-1878` | **0** | Dropped silently on the client |
| `GET /api/data/health` | `server.ts:3389` | `DataValidationCenter.tsx:130` | Sequential fetch, swallows errors, mislabels `DEGRADED`→`AVAILABLE` & `AUTHENTICATED`→`CONNECTED` |
| `GET /api/data/provenance` | `server.ts:3403` | `SimpleSourceTable.tsx:14`, `SourceDataTable.tsx:112` | `SimpleSourceTable` returns `null` silently on failure |
| `GET /api/data/fusion` | `server.ts:3433` | `DataValidationCenter.tsx:139` | Sequential fetch, swallows errors |
| `GET /api/data/ladder` | `server.ts:3417` | `DataValidationCenter.tsx:148` | Sequential fetch, swallows errors |

> **Backend check note:** `src/services/data/providerHealthService.ts:167-318` registers **11** provider entries (`openMeteo`, `ecmwf`, `noaaGfs`, `noaaGefs`, `copernicusEra5`, `imd`, `nasaPower`, `noaaNcei`, `nasaFirms`, `openaq`, `google`). Note SACHET is **not** in that list yet, so `DataValidationCenter` hardcoding `"11"` will become stale as soon as SACHET is added.

---

## Honest Assessment: Outdoor Worker Role (5th Role)

| Aspect | Reality (Exact Evidence) |
|---|---|
| Marketing & Selection UI | Listed as a full standalone 5th role (`id: 'worker'`, `'OUTDOOR WORKER'`, `'OCCUPATIONAL SAFETY'`) with promises of *"Shift WBGT, cool-down pauses and field hydration"* & *"mandatory rest alarms & electrolyte stations"* (`src/pages/UserSelectionPage.tsx:58-67`, `src/pages/LoginPage.tsx:405,806-814,1155-1158`). |
| Auth & Profile Role | Exists as `UserRole = 'citizen' \| 'worker' \| 'municipal' \| 'healthcare' \| 'disaster_management'` (`src/context/AuthContext.tsx:9,183,578,770`). |
| Onboarding Flow | Has dedicated worker questions: `work_hours`, `water_access`, `rest_area_access`, `physical_demand`, `peak_sun_exposure` (`src/pages/OnboardingPage.tsx:49,92,137,180-185,433-434`). |
| Dedicated Workspace / Routes / Sidebar / Context | **DOES NOT EXIST.** There is no `src/pages/worker/`, no `WorkerSidebar`, no `WorkerContext`, and no `#worker/*` hash route in `src/App.tsx`. |
| Actual Runtime Landing Page | `src/App.tsx:148-151`: `else if (user.role === 'worker') { setWorkspace('citizen'); setActivePage('thermal'); }` — routes workers into the **Citizen** workspace with the `"Citizen Workspace"` sidebar label (`CitizenSidebar.tsx:66`). |
| Profile Flag vs Full Role | **Status: Profile/onboarding flag redirecting into Citizen.** Worker-specific onboarding fields are not surfaced in any dedicated shift-WBGT / rest-cycle UI. (Only `SettingsPage.tsx:132` offers an `outdoor` option, and `CitizenContext.tsx:216` renders the label `'Outdoor Worker'` if `profile.isOutdoorWorker` is set.) |

**Recommendation:** Either (a) transparently relabel the role card as `"Citizen & Outdoor Worker (Shared Thermal View)"` until a dedicated shift-WBGT view is built, or (b) add a minimal read-only Shift Safety card inside `ThermalStressPage` gated on `user?.role === 'worker' || profile.isOutdoorWorker`. Do **not** imply mandatory rest alarms / electrolyte dispatch exist if they don't.

---

## Complete Role-by-Role Integration Matrix

### 1. Citizen Workspace (`#citizen/*`)

| Screen / Component | File | Current IMD / Alert / Provenance State | Bugs / Misleading Copy / Missing States | Minimal Apple-Inspired UI Integration |
|---|---|---|---|---|
| Home | `src/pages/CitizenHomePage.tsx` | Consumes `/api/weather/current` & `/api/heatwave/status` via `CitizenContext`, ignores `imdObservation` & `imdOfficialDeparture`. | **P0/P1:** `L104` fabricates `peakTemp = currentTemp + 2.8` when forecast missing! `L105` hardcodes `'12:30 PM – 04:30 PM'` peak window. `L95,300,310` `Intl.DateTimeFormat('en-IN', ...)` missing `timeZone: 'Asia/Kolkata'`. `L188,221,776,915` label Open-Meteo model fetch as `"live weather observation"` / `"verified"`. | Add a subtle single-line secondary chip below the primary temperature: `"IMD Station · XX.X°C (X km)"` or `"IMD station unavailable"` when `imdObservation` is null. Display `tempMax: Not available` instead of `+2.8°C`. |
| My Heat Risk | `src/pages/MyHeatRiskPage.tsx` | Uses model-derived risk; ignores `imdObservation`. | `L696` displays `"Model Confidence: {confidence}"` without clarifying lack of validated skill metric. | Pair with a small provenance footnote distinguishing **Model Risk** vs **Nearest IMD Station**. |
| Early Warning & Heatwave Forecast | `src/pages/EarlyWarningHeatwavePage.tsx` | Correctly disclaims model-derived IMD criteria (`L245,722,944`). | **P2:** `L30-39` hardcodes `defaultUhi: '+3.2°C'` metadata for Pune localities. `L1089,1121,1142-1144,1254,1373-1374` heavily highlight `"Unified Confidence %"` / `availability === 'LIVE' \|\| 'VERIFIED'` which blurs inter-model agreement with forecast skill. | Insert a compact **Official IMD Departure** comparison pill (`imdOfficialDeparture.todayMaxDepartureC`, station code, distance km) above the model-derived 5-day horizon. Rename `"Confidence"` → `"Inter-Model Agreement"` where it reflects ensemble spread. |
| Heatwave Forecast (Detail) | `src/pages/HeatwaveForecastPage.tsx` | Honestly states `"Not an official IMD warning"` (`L48`) and `"Confidence: Not available"` (`L54`). | **P2 (Orphan route):** **0 incoming links** in `CitizenSidebar.tsx` or any page (`#citizen/heatwave` only reachable via manual URL edit). Ignores `imdOfficialDeparture`. | Either link it from `EarlyWarningHeatwavePage` (e.g., `"View 5-day episode detail"`) or remove duplicate route. Add a 2-column official `imdOfficialDeparture` card (`Today Max / Departure / Previous Day Max`, source `cityforecastloc`). |
| Thermal Stress | `src/pages/ThermalStressPage.tsx` + `src/components/ThermalStressBlock.tsx` | Mounts `ProvenanceTable` & `DataValidationCenter` (`ThermalStressPage.tsx:40-44`). | `ThermalStressBlock.tsx:376` says `"live weather data"` for model data. Does not note that IMD `current_wx` lacks solar radiation/2m wind (so WBGT/UTCI remain model-derived). | Add a muted info note beneath `ThermalStressBlock`: `"WBGT/UTCI require solar radiation & wind speed (Open-Meteo model); IMD station obs shown separately in provenance."` |
| Heat Risk Map | `src/pages/HeatRiskMapPage.tsx` | Uses map layers without IMD station pins or distance badges. | `L160` `toLocaleString()` without locale/null guard note. No IMD observatory distance indicator. | Add optional subtle station marker (only when `imdObservation?.station` has valid coordinates from backend) with distance km & observation time in IST. |
| Protection | `src/pages/ProtectionPage.tsx` | Linked only from `AlertDrawer` & `HeatwaveForecastPage` (not in `CitizenSidebar`). | `L98,108,118,132` raw `toLocaleString()`. Check whether demand/capacity numbers come from unvalidated estimates (compare with `Municipal/ProtectionGapPage.tsx` which already removed them!). | Align disclaimer copy with `ProtectionGapPage`: clearly mark registered vs estimated capacity, or show `"Not available"` if unvalidated. |
| Safe Route | `src/pages/SafeRoutePage.tsx` | No IMD alert/nowcast overlay. | `L56` hardcodes Pune `'Kasba Peth (Wada)'`. `L168` `"real-time road geometries"`. | Add optional thin amber strip when `/api/imd/nowcast` has an active heat/weather warning for the user's district. |
| Adaptive Response | `src/pages/AdaptiveResponsePage.tsx` | Linked only from `ThermalStressBlock.tsx` (not in `CitizenSidebar`). | Uses model data only; does not surface official SACHET/IMD warning escalation. | Add compact banner if active SACHET/IMD alert exists, linking to `Alerts`. |
| Alerts | `src/pages/AlertsPage.tsx` | Shows calculated ThermaShield alerts only (`CitizenContext.alerts`). | **P1:** **Zero official SACHET or IMD nowcast integration.** `L83` hardcodes fallback `'12:30 PM – 4:30 PM'` when alert lacks peak window. `L150` hardcodes `'12:30 PM – 4:30 PM'`. `L116` says `"live thermal alert data"` for model-derived alerts. | Split cleanly into two frosted sections: (1) **Official Warnings** (NDMA SACHET CAP v1.2 + IMD District Nowcast, showing `"No active official warnings"` or `"Feed unavailable"` honestly) and (2) **Calculated Heat-Risk Advisories** (ThermaShield model-derived). |
| Settings | `src/pages/SettingsPage.tsx` | Hardcoded stale text (`L242-245`): `"IMD data is not currently integrated."` & `"• IMD station feed: not connected"`, plus hardcoded `"GIS: Pune Municipal Corporation (PMC) Wards"` (`L247`) regardless of selected city! | **P1 (Contradicts backend!):** Outdated claim that IMD isn't integrated. `L239` `"Connected Systems & Data Grounding"` header. | Fetch `/api/imd/status` and show live gateway state (`Configured / Not configured / X of Y endpoints live-verified`) without exposing any secret. Make GIS line dynamic to `location.city`. |
| Personal Heat Impact Card | `src/components/PersonalHeatImpactCard.tsx` | Shows calculated personal impact. | `L223,343,365` say `"validated live weather"` / `"live heat-impact evaluation"` for model data. | Update wording to `"model-derived heat-impact evaluation"`. |
| Citizen Sidebar | `src/components/CitizenSidebar.tsx` | Displays `liveSources` count & `unavailableSources`. | `L110,116` show pulsing green dot & `"${liveSources.length} Sources Verified"` even when **zero** official IMD/SACHET feeds are active! Omits `heatwave`, `protection`, `adaptive` routes. | Distinguish `"X Model Sources Active"` vs `"IMD / SACHET"` status pill inside the bottom card. |

---

### 2. Outdoor Worker Role

- **No dedicated workspace pages exist.** All screens above (`Citizen` workspace) are reused when `user.role === 'worker'` (`src/App.tsx:148-151`).
- **Required fix:** Update `UserSelectionPage.tsx:58-67` to avoid implying a separate live shift-management workspace exists, OR build a compact `OutdoorWorkerShiftCard` on `ThermalStressPage` that consumes the saved `OnboardingPage` fields (`work_hours`, `water_access`, `rest_area_access`, `physical_demand`) + `imdObservation` station temperature.

---

### 3. Healthcare Workspace (`#healthcare/*`)

| Screen / Component | File | Current IMD / Alert / Provenance State | Bugs / Misleading Copy / Missing States | Minimal Apple-Inspired UI Integration |
|---|---|---|---|---|
| Healthcare Context | `src/context/HealthcareContext.tsx` | Calls `/api/healthcare/workspace/{summary,profile,settings}`. **0 IMD/SACHET calls.** | **P1:** `L148` hardcodes **Nashik** (`20.0082, 73.7691, 'Gangapur Road, Canada Corner, Nashik'`) on mount, ignoring authenticated user city! `L92-95` omits `Authorization` header on GETs. `L127` says `"Live healthcare telemetry"` for model-derived demand. | Seed initial location from `user?.city` (fallback only if unset). Add optional `imdObservation` & `sachetAlerts` fetch with independent degraded state so IMD errors never block healthcare summary. |
| Health Command Center | `src/pages/healthcare/HealthCommandCenterPage.tsx` | No IMD station/nowcast/SACHET display. | **P1:** `L511,518,525,532` use `\|\| 0` masking missing vulnerability counts as literal `0`! `L559` says `"Modelled from real-time heat"`! `L104` `"Refresh Live Data"`. | Use `fmtInt(...)` (`src/lib/fmt.ts`) so missing values show `"Not available"`. Add compact `"Official Status"` chip (`IMD Station Temp · SACHET Warnings`). |
| High Risk Areas | `src/pages/healthcare/HighRiskAreasPage.tsx` | No IMD/SACHET integration. | `L392,404,417,430` use `\|\| 0` masking missing vulnerability counts as `0`! `L348,469,584` raw `toLocaleString()`. | Replace `\|\| 0` with `fmtInt(...)`. |
| Risk Trend | `src/pages/healthcare/RiskTrendPage.tsx` | No IMD departure trend comparison. | **P1:** `L16` `if (!summary) return null;` — blank screen on load/error! | Add loading skeleton + error/retry card (reusing `NoValidatedFeed` style). Optionally show `imdOfficialDeparture` (`prevDay` vs `today` max) alongside trend header. |
| Facility Profile | `src/pages/healthcare/FacilityProfilePage.tsx` | Facility-entered data properly separated from model data. | **P2:** `L57` hardcodes default editor name `'Dr. A. Deshmukh (Medical Superintendent)'` instead of authenticated `user?.name`. | Default `editorName` to `user?.name \|\| ''`. |
| Facility Readiness | `src/pages/healthcare/FacilityReadinessPage.tsx` | Uses facility readiness checklist API. | **P1:** `L22` `if (!summary) return null;` — blank screen on load/error! | Add loading skeleton + error/retry card. |
| Demand vs Capacity | `src/pages/healthcare/DemandCapacityPage.tsx` | Properly warns `"CAPACITY NOT YET PROVIDED"` when beds unentered (`L103-120`). | **P1:** `L27` `if (!summary) return null;` — blank screen on load/error! `L64` says `"Real-time balance"`. | Add loading skeleton + error/retry card. Add `"Official Alert Trigger"` badge if SACHET/IMD nowcast is active. |
| Health Forecast | `src/pages/healthcare/HealthForecastPage.tsx` | No IMD official forecast comparison. | **P1:** `L20` `if (!summary) return null;` — blank screen on load/error! | Add loading skeleton + error/retry card + subtle `imdOfficialDeparture` reference row. |
| Vulnerable Population | `src/pages/healthcare/VulnerablePopulationPage.tsx` | Shows totals (`L65,80,95,110`). | **P1:** `L17` `if (!summary) return null;` — blank screen on load/error! | Add loading skeleton + error/retry card. Use `fmtInt` for null safety. |
| Health Alerts | `src/pages/healthcare/HealthAlertsPage.tsx` | Shows `summary.activeAlert` only; **0 SACHET / IMD nowcast integration.** | **P1:** `L16` `if (!summary) return null;` — blank screen! `L30-32` hardcodes badge **`"1 ACTIVE ALERT"`** even when `summary.activeAlert` is null! `L21` `alertHistory = []` renders an empty section with **no empty-state message**. | Compute badge count dynamically. Render empty state (`"No archived incident logs available"`). Add collapsible **Official Warnings (SACHET + IMD Nowcast)** panel above/beside clinical directives. |
| Healthcare Settings | `src/pages/healthcare/HealthcareSettingsPage.tsx` | Threshold config (`L22`: `38.0`). No IMD status indicator. | No `/api/imd/status` readout. | Add read-only `"Official Feed Status"` card driven by `/api/imd/status`. |

---

### 4. Municipal Corporation Workspace (`#municipality/*`)

| Screen / Component | File | Current IMD / Alert / Provenance State | Bugs / Misleading Copy / Missing States | Minimal Apple-Inspired UI Integration |
|---|---|---|---|---|
| Municipal Context | `src/context/MunicipalContext.tsx` | Fetches 5 endpoints via `Promise.all` (`L66-72`). **0 IMD/SACHET calls.** | **P1:** Single endpoint failure collapses all 5 widgets (`Promise.all` instead of `Promise.allSettled`). No `AbortController` on workspace switch/unmount. | Switch to `Promise.allSettled` so partial data still renders with an inline warning banner. |
| Municipal Command Center | `src/pages/municipal/MunicipalCommandCenterPage.tsx` | No IMD station / SACHET / departure display. | **P0/P1:** `L525` hardcodes **`"Ward 21 (Kasba Peth) — Mandai & Transit Hubs"`** and `L583` hardcodes **`"WARD 21 (KASBA PETH) — HIGH HUMAN HEAT RISK"`** even when another municipal corporation/ward is selected! `L96` fallback `'Live Session'`. `L371` `'Live Map'`. | Bind card content dynamically to `selectedWard` / `alerts[0]` / `actions[0]` or render explicit empty state when none exist. Add compact IMD official departure pill in header. |
| Ward Risk Map | `src/pages/municipal/WardRiskMapPage.tsx` | Uses `MunicipalWardRealMap`. | `L101` `'Live Map'`. `L168` raw `toLocaleString()`. No IMD observatory distance note. | Add subtle footnote showing nearest IMD station distance km (station-to-ward extrapolation caveat). |
| Protection Gap | `src/pages/municipal/ProtectionGapPage.tsx` | **Good model citizen!** Honest `NoValidatedFeed` cards for demand & gap (`L18,33,39`), `fmtInt` null safety. | Good reference pattern for other roles (`ProtectionPage.tsx` should match this!). | Keep as-is; optionally add IST timestamp of ward WBGT calculation. |
| Recommended Actions | `src/pages/municipal/RecommendedActionsPage.tsx` | Mentions NDMA & IMD guidelines (`L233`). | Static guideline text; not tied to live official alert state. | Highlight stage automatically when active SACHET/IMD warning exists, clearly labeled `"Advisory reference"`. |
| Municipal Alerts | `src/pages/municipal/MunicipalAlertsPage.tsx` | Shows municipal alerts + broadcast modal. **0 SACHET / IMD nowcast integration.** | **P0/P1:** `L94-127` **hardcoded fake green channel statuses**: `"Citizen App Channel: LIVE SYNC"`, `"Field Squad Dispatches: CONNECTED"`, `"Emergency Services (108): STANDBY"`. `L22,25` hardcode Pune `'Ward 21 (Kasba Peth)'` & `L26` `'12:00 PM – 4:30 PM'`. `L31` `handleBroadcast` has **no try/catch or error UI** when POST fails (403/500). | Replace fake green badges with honest `"Not connected"` / `"In-app only"` states. Add inline error alert in broadcast modal. Add **Official Warnings (SACHET + IMD Nowcast)** tab/section separate from municipal broadcasts. |
| Municipal Settings | `src/pages/municipal/MunicipalSettingsPage.tsx` | Hardcoded stale text (`L174-177`): **`"IMD Doppler / AWS feed (not connected)"`** & *"official IMD API authorization and static IPv4 required"*, checkbox permanently `disabled`. | **P1 (Contradicts backend!):** Should reflect real `/api/imd/status` state (configured vs not configured, endpoint readiness counts). | Replace static text with live `/api/imd/status` fetch (read-only status badge + endpoint counts; no secret exposure). |

---

### 5. Disaster Management Authority Workspace (`#disaster/*`)

| Screen / Component | File | Current IMD / Alert / Provenance State | Bugs / Misleading Copy / Missing States | Minimal Apple-Inspired UI Integration |
|---|---|---|---|---|
| Disaster Context | `src/context/DisasterContext.tsx` | Calls `/api/disaster/area-weather`. **0 IMD/SACHET calls.** | **P1:** `L367,372` label `dataStatus = 'LIVE'` whenever `live.length > 0` (even 1/16 points of **Open-Meteo model analysis**!). `L371,373,428` missing `timeZone: 'Asia/Kolkata'`. `L339` silently truncates `selectedRegion.areas.slice(0, 16)`. `L410-436` `acknowledgeAlert` / `handleAlertAction` / `updateTaskStatus` are **local-only state mutations (no backend persistence)**. | Use `'MODELLED'` for Open-Meteo model analysis (reserve `'LIVE'` for direct station obs). Add `timeZone: 'Asia/Kolkata'` + `'IST'` suffix. Note persistence status explicitly when mutating alerts/tasks. |
| Emergency Command | `src/pages/disaster/EmergencyCommandPage.tsx` | Shows `DATA PROVENANCE: {dataStatus}` (`L79`), honest static note on confidence (`L474`), guards `responseStatusCompact` (`L715`). | `L748` dead label `"Hydration Kiosks Live"` (when `responseStatusCompact` is non-null, sanitized to `null` by `disasterSanitizer.ts:61`). `L79` shows `'LIVE'` for model analysis. | Add a compact **Official Feeds Strip** (`IMD Gateway: status`, `SACHET Active Warnings: count`, `IMD District Nowcasts: count`). |
| Heat Situation | `src/pages/disaster/HeatSituationPage.tsx` | Honest `NoValidatedFeed` for diurnal outlook. | **P1 (Stale text):** `L120` hardcodes **`"Official warning: not connected (no IMD feed)"`**. `L117` says `"No live data"`. | Wire `L120` to live `/api/imd/nowcast` + `/api/alerts/official-sachet` count (with honest `"Unavailable"` on error/503). |
| Alerts & Escalation | `src/pages/disaster/AlertsEscalationPage.tsx` | Honest `(Simulation Mode)` notice on action (`L62`). | **P1:** Zero official SACHET / IMD district nowcast feed! Only internal/sanitized alerts. | Add top **Official Agency Advisories** panel consuming `/api/alerts/official-sachet` and `/api/imd/nowcast` separately from internal escalation queue. |
| Response Tracking | `src/pages/disaster/ResponseTrackingPage.tsx` | Task tracker UI. | `L25,47,88` status `'Verified'` / `'Done/Verified'` has no backend audit persistence (local React state only). | Add subtle `"Session-only (not persisted)"` badge until backend task endpoint exists. |
| Disaster Settings | `src/pages/disaster/DisasterSettingsPage.tsx` | Read-only data status pills (`L79-101`). | `L95` describes `LIVE` as `"Live model data fetched"` (blurs model vs station observation). | Clarify `LIVE` = direct station/agency feed vs `MODELLED` = gridded numerical weather model. Add `/api/imd/status` endpoint readiness table. |
| Area Detail Drawer & Regional Map | `src/components/disaster/AreaDetailDrawer.tsx`, `src/components/disaster/RealGoogleRegionalMap.tsx` | Correctly shows `'MODEL — NOT OFFICIAL IMD'` (`RealGoogleRegionalMap.tsx:434`), honest alert on escalation button (`AreaDetailDrawer.tsx:255`). | `AreaDetailDrawer.tsx:106` mentions forecast confidence label even when unavailable. | Keep clear distinction; optionally show nearest IMD station observation in drawer when coords within 100 km. |

---

### 6. Shared Components, Auth, Boot & API Layer

| Component / File | Finding & Exact Line | Severity | Recommended Minimal Fix |
|---|---|---|---|
| `src/components/data/DataValidationCenter.tsx` | `L249,267` hardcodes `"11 Providers"` / `"Re-Probe All 11 Providers"`. `L176-188` maps `AUTHENTICATED` → **`CONNECTED`** and `DEGRADED` → **`AVAILABLE`** (masks degraded state!). `L354-365` `"7-Point Quality Audit Protocol"` actually renders **8 statically green checked cards** regardless of real health results. `L130-156` runs 3 fetches sequentially instead of `Promise.all` and swallows errors silently (no error banner). `L214` renders `p.latencyMs` without null guard. *(Positive: `L342` is the ONLY file using `timeZone: 'Asia/Kolkata'` + `'IST'`!)* | **P1** | Use `providers.length` dynamically; render `DEGRADED` as `"DEGRADED"` (amber) and `AUTHENTICATED` as `"CONFIGURED"`; use `Promise.allSettled`; add error banner on failure; integrate `/api/imd/status` endpoint list inside the IMD card. |
| `src/components/data/SimpleSourceTable.tsx` | `L54` returns `null` silently on error/empty response! `L72-92` shows `Live` / `Verified` without observation timestamp or `IST`. | **P2** | Show compact muted `"Provenance temporarily unavailable"` on fetch failure; append IST timestamp. |
| `src/components/TopHeader.tsx` | `L407,409,411` fall back to literal **`'Live'`** when summary timestamp is missing/loading. `L420` `title="Refresh Live Data"`. | **P2** | Fall back to `'—'` / `'Updating…'` instead of `'Live'`; rename tooltip to `"Refresh data"`. |
| `src/components/IntelligenceBootScreen.tsx` | `L157,170` treat `weather === 'verified'` / `forecast === 'verified'` as ready without showing IMD/SACHET gateway state (`configured` vs `unavailable`). | **P3** | Leave fast boot flow untouched; optionally show muted `"IMD optional"` subtitle if degraded. |
| `src/pages/WorkspacePortalPage.tsx` | **Dead/unimported file** (`grep` shows 0 imports outside itself) containing stale `"LIVE"` (`L51`) and `"Real-time emergency & ICU heat bed inventory"` (`L218`). | **P3** | Delete unused file or update copy so it can't be accidentally re-exported with false claims. |
| `src/lib/api.ts` | Clean fetch interceptor enforcing `VITE_API_BASE_URL` and rejecting HTML SPA fallback on `/api/*` (`L45-53`). Default 60s timeout (`L101`) is good for Render free cold starts. | **OK** | Add typed helper functions for `/api/imd/{status,current,forecast,nowcast}` & `/api/alerts/official-sachet` so roles share one contract. |
| `src/lib/supabase.ts` | Uses only `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (PKCE flow, no `service_role`). | **OK** | No changes needed. |
| `src/context/AuthContext.tsx` | Cleanly gates `demoLogin` to `DEV && VITE_ENABLE_DEMO_LOGIN === 'true'` (`L4-7`). Never assigns institutional roles by email substring (`L181-183`). | **OK** | No changes needed (note `worker` role routes to `citizen` in `App.tsx:148-151`). |
| Direct External Calls | **0** direct `fetch('https://...')` calls to weather/IMD/Open-Meteo/SACHET providers. Non-API external assets: Google/CARTO/OSM map tiles (`RealtimeThermalHeatmap.tsx:149,155,157`, `MunicipalWardRealMap.tsx:39`, `LocalHeatRiskMap.tsx:190,195`, `NearbyHealthcarePage.tsx:166`, `SafeRoutePage.tsx:231`) and Unsplash photo (`LoginPage.tsx:354`). | **Info** | Confirm `cartoApiKey` / map tile keys are public-restricted (covered by security audit). |

---

## IST (`Asia/Kolkata`) Timezone Audit

- **Compliant (1 file):** `src/components/data/DataValidationCenter.tsx:342` (`timeZone: 'Asia/Kolkata'` + `IST` suffix).
- **Missing `timeZone: 'Asia/Kolkata'` (non-exhaustive high-impact sites):**
  - `src/pages/CitizenHomePage.tsx:95,300,310` (`Intl.DateTimeFormat('en-IN', ...)`)
  - `src/context/CitizenContext.tsx:376` (`now.toLocaleTimeString([], ...)`)
  - `src/context/DisasterContext.tsx:371,373,428` (`toLocaleString('en-IN', ...)` / `toLocaleTimeString('en-IN', ...)`)
  - `src/components/RealtimeThermalHeatmap.tsx:456` (`toLocaleTimeString('en-IN', ...)`)
  - `src/data/allIndiaDisasterService.ts:184,191` & `src/data/disasterData.ts:308,313`
  - `src/pages/LoginPage.tsx:331` (`new Date().toLocaleDateString()`)
- **Minimal fix:** Add `fmtDateIST` / `fmtTimeIST` helpers to `src/lib/fmt.ts` using `{ timeZone: 'Asia/Kolkata' }` and suffix `' IST'`, then adopt in the 6 sites above.

---

## Prioritized Minimal Fix Plan (P0 → P3)

| Priority | Issue | Exact File(s) | Minimal Fix |
|---|---|---|---|
| **P0** | Hardcoded **Pune Ward 21 (Kasba Peth)** alert & action cards shown regardless of selected municipal corp/ward | `src/pages/municipal/MunicipalCommandCenterPage.tsx:525,583` | Bind to `selectedWard`/`alerts[0]`/`actions[0]` or explicit empty state |
| **P0** | Hardcoded fake green dissemination channel statuses (`LIVE SYNC`, `CONNECTED`, `STANDBY`) | `src/pages/municipal/MunicipalAlertsPage.tsx:94-127` | Replace with honest `"In-app only"` / `"Not connected"` states |
| **P0** | Fabricated peak temperature offset `currentTemp + 2.8` & hardcoded `'12:30 PM – 04:30 PM'` | `src/pages/CitizenHomePage.tsx:104-105`, `src/pages/AlertsPage.tsx:83,150` | Show `Not available` when forecast/peakPeriod is missing |
| **P1** | Zero frontend wiring to `/api/imd/{status,current,forecast,nowcast}`, `/api/alerts/official-sachet`, `imdObservation`, `imdOfficialDeparture` | All 5 roles + `src/lib/api.ts` | Add thin typed helpers in `api.ts`; wire compact Apple-inspired official chips/cards in Citizen Home/Alerts/Settings, Early Warning, Healthcare Command/Alerts, Municipal Settings/Alerts, Disaster Command/Heat Situation/Alerts |
| **P1** | Contradictory stale `"IMD not connected"` / `"not integrated"` claims | `src/pages/SettingsPage.tsx:242-245`, `src/pages/municipal/MunicipalSettingsPage.tsx:174-177`, `src/pages/disaster/HeatSituationPage.tsx:120` | Drive dynamically from `/api/imd/status` & `/api/imd/nowcast` + `/api/alerts/official-sachet` |
| **P1** | 6 of 10 Healthcare pages return `null` on missing/loading/error `summary` | `DemandCapacityPage.tsx:27`, `FacilityReadinessPage.tsx:22`, `HealthAlertsPage.tsx:16`, `HealthForecastPage.tsx:20`, `RiskTrendPage.tsx:16`, `VulnerablePopulationPage.tsx:17` | Add shared loading skeleton + error/retry state |
| **P1** | Hardcoded `"1 ACTIVE ALERT"` badge + empty `alertHistory` with no empty state | `src/pages/healthcare/HealthAlertsPage.tsx:21,30-32` | Compute count dynamically; render explicit empty state |
| **P1** | `\|\| 0` masks missing vulnerability counts as literal `0` | `src/pages/healthcare/HealthCommandCenterPage.tsx:511-532`, `src/pages/healthcare/HighRiskAreasPage.tsx:392-430` | Replace with `fmtInt(...)` (`src/lib/fmt.ts`) |
| **P1** | `MunicipalContext` uses `Promise.all` (1 failed endpoint collapses whole workspace) & `handleBroadcast` swallows errors | `src/context/MunicipalContext.tsx:66-72`, `src/pages/municipal/MunicipalAlertsPage.tsx:31` | Use `Promise.allSettled`; add try/catch error toast in broadcast modal |
| **P1** | `HealthcareContext` hardcodes Nashik on mount & omits `Authorization` header on GETs | `src/context/HealthcareContext.tsx:92-95,148` | Seed from `user?.city` and attach auth header |
| **P1** | `DisasterContext` labels Open-Meteo model analysis as `'LIVE'`, omits `Asia/Kolkata`, silently slices `.slice(0, 16)`, and doesn't persist alert/task mutations | `src/context/DisasterContext.tsx:339,367,371-373,410-436` | Use `'MODELLED'`, format IST, show count note if >16 areas, mark workflow actions as session-only |
| **P1** | `DataValidationCenter` mislabels `DEGRADED`→`AVAILABLE` & `AUTHENTICATED`→`CONNECTED`, hardcodes `"11"` & 8 green checks, fetches sequentially, swallows errors | `src/components/data/DataValidationCenter.tsx:130-156,176-188,249,267,354-365` | Dynamic count, honest status labels, `Promise.allSettled`, error banner, live validation states |
| **P1** | Outdoor Worker marketed as standalone 5th role with no workspace/routes/sidebar | `src/pages/UserSelectionPage.tsx:58-67`, `src/App.tsx:148-151` | Relabel honestly or add dedicated shift-safety card reusing worker onboarding profile |
| **P1** | Missing `timeZone: 'Asia/Kolkata'` on timestamps across 6+ files | `CitizenHomePage`, `CitizenContext`, `DisasterContext`, `RealtimeThermalHeatmap`, `disasterData`, `allIndiaDisasterService` | Centralize `fmtDateIST` / `fmtTimeIST` in `src/lib/fmt.ts` |
| **P2** | Orphan route `heatwave` (`HeatwaveForecastPage.tsx`) has 0 incoming links | `src/components/CitizenSidebar.tsx`, `src/pages/EarlyWarningHeatwavePage.tsx` | Link from `EarlyWarningHeatwavePage` or consolidate |
| **P2** | `TopHeader` falls back to `'Live'`; `SimpleSourceTable` returns `null` on error; `FacilityProfilePage` defaults editor to `'Dr. A. Deshmukh'` | `TopHeader.tsx:407-411`, `SimpleSourceTable.tsx:54`, `FacilityProfilePage.tsx:57` | Use `'—'`, show error state, default editor to `user?.name` |
| **P2** | `CitizenSidebar` shows `"X Sources Verified"` for Open-Meteo model proxies; `SettingsPage` hardcodes PMC GIS line | `CitizenSidebar.tsx:110,116`, `SettingsPage.tsx:247` | Clarify model vs official sources; make GIS label dynamic |
| **P3** | Dead/unused `WorkspacePortalPage.tsx` with stale `"LIVE"` & ICU bed inventory copy | `src/pages/WorkspacePortalPage.tsx:51,218` | Delete or update copy |
