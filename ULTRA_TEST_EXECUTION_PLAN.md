# ThermaShield 360 — Ultra Test Execution Plan

- **Branch:** `feat/thermashield-remediation` (`main` untouched @ `0c85196`)
- **Mode:** Safe read-only live probes (1 rate-limited owner: `imd-live`) + offline deterministic `TEST_FIXTURE` suites + static security/science/role audits + read-only browser QA on isolated preview.
- **No production mutation:** Render, Cloudflare Worker (`thermashield360.rootopsofficial.workers.dev`), and Supabase (`pdrcrtlihvscwzzmrbqn`) strictly untouched.

## Workstreams & Wave Order

| Wave | Workstream | Owner | Deliverable(s) |
|---|---|---|---|
| **0** | Baseline, git, scripts, `.env` duplicate detection | Coordinator | Execution declaration, `THERMASHIELD_IMPLEMENTATION_TRACKER.md` |
| **1–2** | Live IMD discovery (22 endpoints), auth/JWT, egress IP, data quality & 7 secondary providers | `imd-live` (Agents A, B, C) | `IMD_COMPLETE_ENDPOINT_CAPABILITY_MATRIX.md`, `IMD_AUTH_SECURITY_TEST_REPORT.md`, `IMD_REAL_DATA_QUALITY_REPORT.md` |
| **3–4** | Backend contracts, security/secret scan (199 files), resilience & offline mock tests | `backend-sec` (Agents E, I) | `SECURITY_AND_SECRET_LEAKAGE_REPORT.md`, `PERFORMANCE_AND_RESILIENCE_REPORT.md`, `src/tests/imdResilience.test.ts` |
| **5** | Meteorology, Tw/HI/WBGT/UTCI physics, IMD heatwave rules, cross-provider & GIS | `science-gis` (Agents D, G) | `IMD_SCIENTIFIC_AND_HEATWAVE_VALIDATION_REPORT.md`, `IMD_CROSS_PROVIDER_VALIDATION_REPORT.md` |
| **6** | All 5 role UIs (Citizen, Outdoor Worker, Healthcare, Municipal, Disaster) | `frontend-roles` (Agent F) | `IMD_ROLE_INTEGRATION_MATRIX.md` |
| **7** | Read-only live browser QA (`1280x800` & `390x844`, console, network, auth gating) | `browser` (`flash`) | `BROWSER_E2E_TEST_REPORT.md` |
| **8** | Remediation, regression tests & single-commit Vercel Hobby Node 22 CI | Coordinator | `BUGS_FOUND_AND_FIXED.md`, `REGRESSION_TEST_REPORT.md` |
| **9** | Gate review & acceptance status | Coordinator / `verifier` | `ULTRA_TEST_FINAL_ACCEPTANCE_REPORT.md` |
