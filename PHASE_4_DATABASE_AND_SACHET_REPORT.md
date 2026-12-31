# Phase 4 — Database Hardening & NDMA SACHET Integration Report

> **Branch:** `feat/thermashield-remediation` (Wave 1 committed at `502a1cd`)  
> **Date:** 2026-12-30  
> **Safety Status:** Zero destructive DB operations executed. Live Supabase DB remains untouched and unverified read-only. Zero secret values printed.  
> **Toolchain Note:** `node`, `npm`, `npx`, `tsc`, `vite`, `docker`, and `supabase` CLI are unavailable in this sandbox (`Python 3.14.11` and `psql 18.7` only). TS edits have been statically checked only and **must be compiled/tested on Node 22.x before merging**.

---

## 1. Summary of Wave 1 + Wave 2 Database Fixes

### Wave 1 (Committed at `502a1cd` / Wave 1 Batch)
- **`src/server/authProfileService.ts`**:
  - `DB-3` / `BE-3`: Extracted fail-closed `isAuthUserEmailConfirmed(userId)` helper and enforced `email_confirmed_at` in `upsertProfile()` before promoting institutional roles or copying org/dept/city from `approvedReq`. Reused in `getProfile()` and `reviewInstitutionalRequest()`.
  - `BE-2`: Added 25-column explicit allowlist (`sanitizeOnboardingPayload()`) matching `public.user_onboarding` (`supabase-profiles-migration.sql`); checks `profiles.update` error instead of ignoring half-saves.
  - `BE-8`: Switched `submitInstitutionalRequest()` ID generation to `crypto.randomUUID()` (`'req_' + randomUUID().replace(/-/g, '')`).
  - `DB-8`: Added early `status !== 'pending'` check + `.eq('status', 'pending')` optimistic guard in `reviewInstitutionalRequest()`.
  - `DB-9`: Changed `getInstitutionalRequests()` to throw on DB error instead of silently returning `[]`.
- **`src/server/demoSeed.ts`** (by `backend-render`): Extended checkers to inspect `provenance_type` AND `source_type`, broadened asset legacy ID regex to `/^(cw|demo)-\d+$/i`, and added `isDemoWardRow`.
- **`src/server/authMiddleware.ts` & `server.ts`** (by `backend-render`): Added `requireApprovedRole()` gating `POST /api/municipal/*` and `POST /api/healthcare/workspace/*` (`DB-1`/`BE-2`); fixed `/api/db/status` to use `isSupabaseConfigured` (`DB-9`).
- **`src/lib/supabase.ts` & `src/context/AuthContext.tsx`** (by `frontend-build`): Removed hardcoded project URL fallback, guarded unconfigured `createClient()`, removed RLS-blocked direct `profiles.onboarding_completed` update fallback, and made `completeOnboarding()` fail closed (`DB-9`/`FE-1`/`FE-6`).

### Wave 2 (Current Batch)
1. **`supabase/migrations/20261230000001_phase4_additive_hardening.sql` [NEW]** — Strictly additive, non-destructive, idempotent migration (NOT applied anywhere):
   - Hardens `public.update_updated_at_column()` with `SET search_path = public` (`DB-8`).
   - Tightens RLS on `municipal_action_queue` and `ward_risk_snapshots` (`DB-5`) to approved institutional roles (`'municipal'`, `'healthcare'`, `'disaster_management'`) verified against `public.profiles`.
   - Checks for mixed-case duplicate pending rows before creating case-insensitive unique partial index `idx_single_pending_request_ci` on `(LOWER(email), requested_role) WHERE status = 'pending'` (`DB-8`).
   - Patches `handle_new_user()` and `handle_user_email_confirmed()` with `ORDER BY reviewed_at DESC NULLS LAST` (`DB-8`).
   - Documents `ON CONFLICT (role) DO NOTHING` governance for `institutional_approval_configs` so live approver lists are never overwritten.
   - Includes **commented-out** optional `DB-10` columns (`station_id`, `model_run_at`, `is_modelled`, `basis_source`) and a **commented-out** safe transactional archive-then-delete runbook for legacy `DEMO_IMPORT` rows (defaults to `ROLLBACK`).
   - Declares `supabase-schema.sql` **frozen/legacy** and `thermashield_360_final.sql` **canonical baseline**.
2. **`src/server/databaseService.ts`**:
   - `DB-7`: `getWards()` now filters `DEMO_IMPORT`/unverified rows via `isDemoWardRow()`.
   - `DB-7`: `getProtectionPointsForCitizen()` stops fabricating `'ward-21'`, `'Central Zone'`, `capacity: 100`, `currentOccupancy: 0`, and `'09:00 AM - 06:00 PM'` when DB values are `null`; returns `null` honestly.
   - `DB-4`: `saveWeatherObservations()` removes `as any` casts and validates canonical `thermashield_360_final.sql` field names (`provenance_type !== 'DEMO_IMPORT'`, finite core inputs `lat`, `lng`, `temp_c`, `humidity_pct`, nullable finite `calculated_wbgt_c` / `calculated_utci_c` / `calculated_heat_index_c`). *(Note: `saveWeatherObservations`, `saveWeatherForecasts`, and `saveWardRiskSnapshots` still have no runtime callers yet.)*
3. **`src/server/municipalData.ts`**:
   - `DB-6`: Moved imports to top of file; replaced always-truthy `if (supabase)` with explicit `if (!isSupabaseConfigured)` throwing `DataUnavailableError('supabase', 'NOT_AVAILABLE', ...)`.
   - `DB-6`: Removed volatile in-memory `actionsStore` and `alertsStore`. `getMunicipalActions()`, `updateMunicipalActionStatus()`, `getMunicipalAlertsList()`, and `addMunicipalAlert()` now check Supabase `{ error }` and throw `DataUnavailableError('supabase', 'FAILED', ...)` (mapped to HTTP `503` by `server.ts`). `addMunicipalAlert()` now writes `ward_id`, `valid_from`, `is_imd_official_declaration: false`, and honest `issuing_authority`.
   - `GIS-9`: `getMunicipalWards()` returns `[]` instead of silently returning all wards when `cityFilter` matches zero wards.
4. **`src/server/healthcareWorkspaceService.ts`**:
   - `IMD-3`: Replaced default `preferredWeatherSource: 'IMD Synoptic & Open-Meteo'` with `'Open-Meteo (model analysis; IMD v1 not connected)'`.
   - `SCI-6`: Replaced hardcoded `2.5 m/s` wind in daily 5-day forecast WBGT/UTCI with `(d as { windAtPeakMs?: number | null }).windAtPeakMs ?? null` (already emitted by `weatherService.ts:384`), falling back to `d.wbgtMax`/`d.utciMax` or `null` when missing.
   - `SCI-6`: Handled `categorizeThermalStress() === 'UNKNOWN'` cleanly as `'Unknown'` (never silently mapping unknown to `'Low'`), and null-guarded `wbgt`/`utci`/`wWbgt` `.toFixed(1)` calls.
   - *Follow-up type note (outside Wave 2 ownership):* `src/types/healthcare.ts` should widen `HealthcareDayForecast.wbgt`/`utci` to `number | null` and `healthRisk` union to include `'Unknown'`; `src/server/types.ts` should declare optional `windAtPeakMs?: number` on `WeatherDailyForecast`.

---

## 2. Table-by-Table Status Matrix

| Table | Canonical SQL | RLS Policy Status | App Filtering / Hardening | Live DB Verified? |
|---|---|---|---|---|
| `wards` | `thermashield_360_final.sql` | Public `SELECT (true)` | `getWards()` filters `isDemoWardRow` | **No** |
| `ward_demographics` | `thermashield_360_final.sql` | Public `SELECT (true)` | Filters `isDemoDemographicsRow` (`source_type` + `provenance_type`) | **No** |
| `civic_protection_assets` | `thermashield_360_final.sql` | Public `SELECT (is_active=true)` | Filters `isDemoAssetRow`; preserves `null` capacity/hours | **No** |
| `municipal_action_queue` | `thermashield_360_final.sql` | Migration tightens to approved institutional roles (`DB-5`) | `POST` gated by `requireApprovedRole`; no in-memory fallback | **No** |
| `municipal_alerts` | `thermashield_360_final.sql` | Public `SELECT (Active/Resolved)` | `POST` gated; sets `is_imd_official_declaration=false` | **No** |
| `healthcare_facilities` | `thermashield_360_final.sql` | Public `SELECT (true)` | No seeded demo rows in SQL | **No** |
| `weather_observations` | `thermashield_360_final.sql` | Public `SELECT (true)` | `saveWeatherObservations()` fixed to TF names | **No** |
| `weather_forecasts` | `thermashield_360_final.sql` | Public `SELECT (true)` | Matches TF 3-col unique key; currently unused | **No** |
| `ward_risk_snapshots` | `thermashield_360_final.sql` | Migration tightens to approved institutional roles (`DB-5`) | Currently no writer wired | **No** |
| `profiles` | `supabase-profiles-migration.sql` | Self `SELECT`, restricted `UPDATE`, no client `INSERT` | `upsertProfile` checks `email_confirmed_at` (`DB-3`) | **No** |
| `user_onboarding` | `supabase-profiles-migration.sql` | Owner CRUD | 25-column allowlist in `saveOnboarding()` (`BE-2`) | **No** |
| `institutional_access_requests` | `supabase-profiles-migration.sql` | Email-match `SELECT`; no client `INSERT` | UUID IDs, optimistic pending guard, CI unique index in migration | **No** |
| `institutional_approval_configs` | `supabase-profiles-migration.sql` | `service_role` only | `DO NOTHING` guidance (do not overwrite live approvers) | **No** |

---

## 3. Why Live Supabase State Remains Unverified & Approval Checklist

From this read-only/sandbox environment we **cannot** verify:
- Whether live project `pdrcrtlihvscwzzmrbqn` was initialized with `supabase-schema.sql`, `thermashield_360_final.sql`, or both.
- Actual live columns, enums, unique constraints, triggers on `auth.users`, and active RLS policies.
- Whether legacy `DEMO_IMPORT` rows remain in production tables or have foreign-key dependents.
- Live `institutional_approval_configs` contents and PITR/backup configuration.

### Mandatory Checklist Before Applying `20261230000001_phase4_additive_hardening.sql`
- [ ] Run the 9 read-only introspection queries in `PHASE_0_READINESS_REPORT.md` Section 5.
- [ ] Confirm `pg_dump` backup and/or Supabase PITR snapshot exists.
- [ ] Confirm whether `institutional_access_requests` has any mixed-case duplicate pending rows (migration safely emits a `NOTICE` if found).
- [ ] Dry-run migration on a staging project / database branch and verify citizen vs approved municipal PostgREST reads.
- [ ] Obtain explicit user approval before running in production.
- [ ] **Separate approval required** for any optional legacy `DEMO_IMPORT` archive-then-delete step (commented out in Section 7 of the migration).

---

## 4. NDMA SACHET CAP v1.2 Live Probe & Client Integration

*(Summarized from `PHASE_6_IMD_INTEGRATION_REPORT.md` and `src/services/data/sachet/sachetCapClient.ts` committed in `502a1cd`.)*

- **Live read-only probe (2026-12-30T15:17:44Z):**
  - `GET https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml` (honest `User-Agent`, no bypass) returned **`HTTP/1.1 200`** (`Content-Type: text/html;charset=UTF-8`, chunked, **no `ETag`** header on index HTML).
  - Body was an **HTML-rendered feed** (`<dd><a href="...FetchXMLFile?identifier=...">...</a></dd><dt><br><span class="comments">...</span></dt>`), not raw RSS XML.
  - A prior `HEAD` probe returned `403`, indicating method sensitivity; `sachetCapClient.ts` strictly uses `GET` and reports `'BLOCKED'` honestly on `401`/`403`.
- **Client design (`src/services/data/sachet/sachetCapClient.ts`):**
  - Zero dependencies; supports **both** RSS 2.0 `<item>` XML and observed HTML `<dd>/<dt>` index format.
  - Respects `ETag` / `If-None-Match` (`304 Not Modified`), bounded TTL cache (default 20 min, max 64 entries), `AbortSignal.timeout(8000)`, DTD/ENTITY rejection, size ceilings, single-pass XML entity decoder, strict identifier/state validation.
  - Word-boundary heat-hazard filter (`\bloo\b`), deduplication by CAP identifier, preserves `sender`/`issuingAuthorityType` (`IMD`|`SDMA`|`OTHER`), `sent`/`effective`/`expires`, LGD geocodes, and validated `[lat, lng]` polygons with ray-casting point-in-polygon matching.
  - Honest statuses (`LIVE`, `NOT_MODIFIED_CACHED`, `BLOCKED`, `UNAVAILABLE`, `ERROR`) — never fabricates alerts.
- **Verification executed:** Python 3.14 parser test suite covering regexes, single-pass entity decoding, DTD guard, keyword filter, RSS 2.0 + HTML `<dd>/<dt>` parsing, CAP 1.2 XML + LGD geocodes + CDATA, polygon validation, ray-casting, and identifier validation — **7/7 groups PASSED**.
- **Remaining:** `tsc --noEmit` + live `FetchXMLFile` wiring verification on Node 22.x (endpoint wiring in `server.ts` owned by `backend-render` in Wave 2).

---

## Live Supabase & Cloudflare Discovery Update (Read-Only MCP Verification)

### Live Supabase Project: `ThermaShield360-Studio` (`pdrcrtlihvscwzzmrbqn`, `ap-southeast-1`, Postgres `17.6.1.166`, `ACTIVE_HEALTHY`)
*(Note: unrelated project `dgjtakkpnwtuupptyxfq` in `ap-northeast-2` was NOT touched.)*

- **Confirmed live schema:** `thermashield_360_final.sql` + `supabase-profiles-migration.sql` are applied (all 13 app tables + PostGIS system views/table).
- **Live row counts & freshness:**
  | Table | Total Rows | Demo / Unverified / Status |
  |---|---:|---|
  | `wards` | 7 | **7** `DEMO_IMPORT` / unverified |
  | `ward_demographics` | 7 | **7** `DEMO_IMPORT` / unverified |
  | `civic_protection_assets` | 8 | **8** `DEMO_IMPORT` / unverified |
  | `municipal_action_queue` | 4 | **4** legacy demo (`act-1..4`) |
  | `municipal_alerts` | 3 | **3** legacy demo (`al-1..3`) |
  | `healthcare_facilities` | 0 | Empty |
  | `ward_risk_snapshots` | 0 | Empty |
  | `weather_observations` | 223 | 222 Open-Meteo + 1 `ThermaShield Diurnal Model`; **all from `2026-09-27` (94 days stale)** |
  | `weather_forecasts` | 1,957 | 1,941 Open-Meteo + 16 `ThermaShield Diurnal Model`; **all runs from `2026-09-27`, max date `2026-10-12` (expired)** |
  | `profiles` | 5 | Live user profiles |
  | `user_onboarding` | 3 | Live onboarding rows |
  | `institutional_access_requests` | 1 | 1 pending |
  | `institutional_approval_configs` | 3 | `disaster_management`, `healthcare`, `municipal` (1 approver each) |
- **Live security & performance advisor findings added to `20261230000001_phase4_additive_hardening.sql` (NOT yet applied):**
  - `DB-5` **CONFIRMED LIVE:** `municipal_action_queue` and `ward_risk_snapshots` allow `TO authenticated SELECT USING (true)`.
  - `DB-8` **CONFIRMED LIVE:** `handle_new_user` & `handle_user_email_confirmed` lack `NULLS LAST`; `idx_single_pending_request` is case-sensitive.
  - **NEW (lint 0028/0029):** 7 `SECURITY DEFINER` functions (`handle_new_user`, `handle_user_email_confirmed`, `prevent_profile_role_escalation`, `rls_auto_enable`, `st_estimatedextent` x3) are callable via `/rest/v1/rpc/*` by `anon` and `authenticated` — added `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` for the 4 app trigger functions.
  - **NEW (lint 0013/0014):** `public.spatial_ref_sys` has RLS disabled (`ERROR`) and `postgis` extension lives in `public` (`WARN`) — standard Supabase PostGIS defaults; handle carefully only during dedicated maintenance.
  - **NEW (Auth warning):** Leaked Password Protection (HaveIBeenPwned) is currently **disabled** in Supabase Auth Dashboard.
  - **NEW (perf lint 0003):** 6 RLS policies re-evaluate `auth.uid()`/`auth.jwt()` per row — wrapped in `(select ...)` in Section 4c of the migration SQL.

### Applied Additive Migration Update (`2026-12-31`, Live Verified)
- **Migration Applied:** **`20261231013043` `phase4_additive_hardening`** on `ThermaShield360-Studio` (`pdrcrtlihvscwzzmrbqn`, `ap-southeast-1`, Postgres `17.6.1.166`).
- **Pre-migration Checks:** Exact `pg_policies`, 3 `pg_get_functiondef` definitions, and all 14 table row counts captured; `institutional_access_requests` duplicates verified `= 0`; SQL confirmed strictly additive (zero `DROP`, `DELETE`, `TRUNCATE`, or `institutional_approval_configs` overwrites).
- **Post-migration Row Counts (14/14 Identical — Zero Data Loss):** `civic_protection_assets: 8`, `healthcare_facilities: 0`, `institutional_access_requests: 1`, `institutional_approval_configs: 3`, `municipal_action_queue: 4`, `municipal_alerts: 3`, `profiles: 5`, `spatial_ref_sys: 8500`, `user_onboarding: 3`, `ward_demographics: 7`, `ward_risk_snapshots: 0`, `wards: 7`, `weather_forecasts: 1957`, `weather_observations: 223`.
- **Post-migration Advisor Verification (`get_advisors`):**
  - Performance: **`auth_rls_initplan` cleared (`6 → 0`)**; only `unused_index` (`INFO`, 25) remains.
  - Security: **all 4 custom `SECURITY DEFINER` RPC exposures revoked (`7 → 3`)** (`anon_security_definer_function_executable: 3`, `authenticated_security_definer_function_executable: 3` — solely built-in PostGIS `st_estimatedextent`).
  - Remaining manual/PostGIS items (unchanged by design): `auth_leaked_password_protection` (`WARN`, count=1 — manual Supabase Auth Dashboard toggle not exposed in MCP), `public.spatial_ref_sys` `rls_disabled_in_public` (`ERROR`, count=1), `postgis` `extension_in_public` (`WARN`, count=1).

### Live Cloudflare Account Discovery (`cd75b70a088666f004adaefbe7b85557`)
- **Cloudflare Pages projects:** **`0`** (`pages_projects: []`)
- **Cloudflare Workers scripts:** **`1`** — `thermashield360` (`https://thermashield360.rootopsofficial.workers.dev`, created `2026-10-01`, last deployed `2026-10-03T19:38:38Z` via `wrangler`, `bindings: []`, `compatibility_date: 2026-10-01`, `observability.enabled: true`, no custom domain attached, no zones).
- **Railway & Vercel connected accounts:** Both authenticated and currently have `0` projects (free-tier staging/preview deployment targets available if approved).
- **Environment variables check:** Local sandbox shell `env` contains **0** `IMD_*`, `OPENAQ_*`, `GOOGLE_*`, `SUPABASE_*`, `CARTO_*`, or `VITE_*` variables; Cloudflare Worker `thermashield360` has `bindings: []`.
