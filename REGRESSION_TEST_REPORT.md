# Regression & CI Verification Report — Exact Code Commit `51aa0db`

- **Branch:** `feat/thermashield-remediation` (`main` untouched @ `0c85196`)
- **Verified HEAD (code):** **`51aa0db`** (`51aa0db5a7938b224db38d843fe1436369c0d66d`)
- **CI Environment:** Vercel Hobby `thermashield360-verify` (`dpl_CGRiTGi66bHUrHUbgi9HXiR3pQWG`, **`READY` in `18.8s`**, region `iad1`; project `nodeVersion: 26.x`, `engines: ">=22.0.0"`)
- **Public Preview Alias:** `https://thermashield360-verify.vercel.app` (assigned to `dpl_CGRiTGi66bHUrHUbgi9HXiR3pQWG`)
- **Isolated Runtime Verification:** Vercel Sandbox `sin1` (`node v22.24.0`, stopped cleanly after completion; untruncated stdout)

## Executed Checks on Single Commit `51aa0db`

| Command / Suite | Environment | Result | Exact Details |
|---|---|---|---|
| `npm run lint` (`tsc --noEmit`, frontend) | Node `v22.24.0` Sandbox | **PASS** | `FE_TSC=PASS` (0 errors) |
| `npx tsc -p tsconfig.server.json --noEmit` (backend) | Node `v22.24.0` Sandbox | **PASS** | `BE_TSC=PASS` (0 errors; `lib: ["ES2022", "DOM"]`) |
| `npm run build` (`vite build` + `esbuild server.ts`) | Node `v22.24.0` Sandbox | **PASS** | `FULL_BUILD=PASS server_js=696K` |
| `npm run build:client` (`vite build`) | Vercel CI `dpl_CGRiTGi66bHUrHUbgi9HXiR3pQWG` | **PASS** | Built in `928ms`; lazy chunk `WorkerDashboardPage-F6X6RJdA.js` `23.48 kB` (`gzip: 6.47 kB`) |
| `heatwaveAndWeather.test.ts` | Node `v22.24.0` Sandbox | **PASS** | `45 passed, 0 failed` |
| `deploymentReadiness.test.ts` | Node `v22.24.0` Sandbox | **PASS** | `4 passed, 0 failed` |
| `scientificVectors.test.ts` | Node `v22.24.0` Sandbox & CI | **PASS** | `15 passed, 0 failed` |
| `imdIntegration.test.ts` | Node `v22.24.0` Sandbox & CI | **PASS** | `11 passed, 0 failed` |
| `imdResilience.test.ts` (`TEST_FIXTURE` offline mock) | Node `v22.24.0` Sandbox & CI | **PASS** | `15 passed, 0 failed` |
| `NODE_ENV=production node server.js` smoke | Node `v22.24.0` Sandbox | **PASS** | `SMOKE_COMPLETE=OK` (see exact output below) |
| Independent Red-Team Audit (`verifier`, board `#77`) | Static + CI/Sandbox evidence | **PASS** | All 4 Wave 3 checks passed (`SCI-06`, `OfficialImdSachetCard`/`src/lib/api.ts`, Outdoor Worker workspace, secret/regression scan) |
| Unauthenticated Browser E2E (`1280x800`) | `https://thermashield360-verify.vercel.app` | **PASS** (1 transient-flash P2 warning) | All 5 deep links (`/citizen`, `/worker`, `/municipal`, `/healthcare`, `/disaster`) + `/` → HTTP `200`, `#login`, `0` `/api/*`, `0` console errors (`BROWSER_E2E_TEST_REPORT.md`) |

**Total Automated Unit/Regression Tests Executed:** **90 / 90 PASS** on **`51aa0db`**.

## Verbatim Untruncated Node `v22.24.0` Sandbox Output (`51aa0db`)

```text
NODE=v22.24.0 HEAD=51aa0db
FE_TSC=PASS
BE_TSC=PASS
FULL_BUILD=PASS server_js=696K
  PASS  HTTP 500 => FAILED; errors are not cached as data
  PASS  network failure with no cache => FAILED (no fallback weather)
Result: 45 passed, 0 failed
Result: 4 passed, 0 failed
Result: 15 passed, 0 failed
=== IMD Integration & Secret Redaction Tests ===
Result: 11 passed, 0 failed
=== IMD Resilience & Security Tests (TEST_FIXTURE offline mock) ===
  PASS  HTTP 404 returns FAILED with httpStatus 404
  PASS  HTTP 429 returns FAILED with httpStatus 429 and no fabricated data
  PASS  HTML error page with HTTP 200 is rejected as FAILED and not cached
  PASS  malformed JSON with HTTP 200 is rejected as FAILED and not cached
  PASS  request timeout / AbortError returns FAILED cleanly
Result: 15 passed, 0 failed
HEALTH=200
CSP=1
XPOW=0
API404={"error":"API route not found"}:404
CORS_EVIL=0
CORS_OK=1
UNAUTH_POST=401
IMD_STATUS=false 4/22
IMD_CURR_UNCFG=503
IMD_BAD_LAT=400
SACHET=200
WEATHER_PUNE=temp=19.9 feels=19.9 src=LIVE
HEATWAVE_WARMNIGHT=hasWarmNight=true code=GREEN
SMOKE_COMPLETE=OK
```

## Prior Verified Checkpoints (Retained Separately — Not Mixed)
- **`37c9f75`**: Vercel Hobby CI `dpl_BENf3hV8oAj117U1Q8oVtkpm2W4d` (`READY` in `16.4s`), `90/90` unit tests, `vite build` `1.02s`, 4-route unauthenticated browser QA (`FE-BOOT-1` & `FE-HASH-1` PASS).
- **`82235df`**: Isolated Node `v22.24.0` sandbox (`esbuild server.ts` → `server.js` `694.5kb` in `56ms`, `exitCode: 0`); `verifier` Gate 9 `CONDITIONAL PASS` (`#67`), followed by fixes in `37c9f75` and Wave 3 features in `51aa0db`.
