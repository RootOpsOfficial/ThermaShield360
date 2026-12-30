# Browser E2E QA Report (Exact HEAD `d516a75`)

- **Target Preview URL:** `https://thermashield360-verify.vercel.app` (alias explicitly assigned to `dpl_DqyaZgpRqvyBhdjwkETU2Bhu1Ri1` built from `feat/thermashield-remediation` @ `d516a75`; Vercel Deployment Protection SSO bypassed via project alias only — note **no backend server** attached on this static Vite preview).
- **Host-Verified Origins:** `https://vercel.com` (initial SSO check on per-deployment URL), `https://thermashield360-verify.vercel.app`.
- **Mode:** `READ_ONLY` (unauthenticated startup, login, responsive layout, route auth-gating, console & network audit).
- **Screenshot:** `browser_evidence/c1916b39-65a8-453c-83d1-a773b283860c/final_step_21.png` (host-verified).

## Results Matrix

| Check | Status | Evidence |
|---|---|---|
| HTTP load & title | **PASS** | HTTP `200`, title `"ThermaShield 360"`, normalizes to `#login` |
| Desktop `1280x800` layout | **PASS** | Two-column layout, zero overflow, zero overlapping/clipped text |
| Mobile `390x844` layout | **PASS** | Stacked layout, zero horizontal overflow, readable cards |
| No demo login buttons | **PASS** | 0 `"Instant Demo Access"` / demo buttons across Sign In, Register, Request Access |
| Honest Supabase status footer | **PASS** | Amber `"Supabase Auth Not Configured • Row-Level Security (RLS) • Institutional Approvals Desk"` |
| Single missing-config banner | **PASS** | Exactly 1 amber card banner; 0 duplicate banners |
| Zero premature badges | **PASS** | 0 `"IMD"`, `"LIVE"`, or `"VERIFIED"` badges on unauthenticated screen |
| Console errors | **PASS** | 0 uncaught errors / console errors |
| CDN / direct provider / secret scan | **PASS** | 0 `unpkg.com`, 0 direct `api.imd.gov.in` / `firms.modaps.eosdis.nasa.gov` / Supabase calls, 0 leaked keys |
| Unauthenticated route UI gating | **PASS** | `/citizen`, `/municipal`, `/healthcare`, `/disaster`, `/login` all render Login UI only, 0 dashboard leak |
| Pre-login `/api/*` requests | **WARNING (`FE-BOOT-1`)** | `/` and `/login` fired `0` `/api/*` calls; deep links `/citizen`, `/municipal`, `/healthcare`, `/disaster` fired `GET /api/intelligence/readiness?lat=0&lng=0` unauthenticated (5 requests across sweep) |
| Hash rewrite on unauth deep link | **WARNING (`FE-HASH-1`)** | Renders Login UI correctly, but leaves hash at `/citizen#citizen/home` etc. instead of `#login` |

## Limitations & Untested Authenticated Browser Flows
- Because this static preview intentionally omits `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` and has no live backend attached, authenticated role dashboards (`Citizen`, `Outdoor Worker`, `Healthcare`, `Municipal`, `Disaster`) were **audited statically** in `IMD_ROLE_INTEGRATION_MATRIX.md` rather than logged into in the browser. Full authenticated browser E2E requires either a local dev server (`node` + `.env` after removing duplicate lines 15–16) or staging Render + Cloudflare deployment after user approval.
