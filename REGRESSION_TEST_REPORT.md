# Regression & CI Verification Report — Commit `6c12891`

- **Branch:** `feat/thermashield-remediation` (`main` untouched @ `0c85196`)
- **Verified Commit:** **`6c12891`** (`6c1289111c22c66532688dcbaf8c5e9b6a051f52`)
- **CI Environment:** Vercel Hobby `thermashield360-verify` (`dpl_EcXGi34RtMa5HNoMFv5JRYe7hXXn`, `READY` in `18.1s`, region `iad1`; note project `nodeVersion: 26.x`, `engines: ">=22.0.0"`)
- **Public Preview Alias:** `https://thermashield360-verify.vercel.app` (assigned to `dpl_EcXGi34RtMa5HNoMFv5JRYe7hXXn`)

## Executed Checks (All on Single Commit `6c12891`)

| Command / Suite | Result | Details |
|---|---|---|
| `npm ci --include=dev` | **PASS** | 196 packages audited |
| `npm run lint` (`tsc --noEmit`, frontend) | **PASS** | 0 errors |
| `npx tsc -p tsconfig.server.json --noEmit` (backend) | **PASS** | 0 errors (caught & fixed `healthcareWorkspaceService.ts` allowlist types between `2e3260a` → `6c12891`) |
| `heatwaveAndWeather.test.ts` | **PASS** | `45/45` |
| `deploymentReadiness.test.ts` | **PASS** | `4/4` |
| `scientificVectors.test.ts` | **PASS** | `15/15` |
| `imdIntegration.test.ts` | **PASS** | `11/11` (includes `99.9` sentinel, `cat1` filter, 22-endpoint matrix, `utci===null` risk score, `isDemoMode` mass-assignment block, `firmsClient` key redaction) |
| `imdResilience.test.ts` (`TEST_FIXTURE` offline mock) | **PASS** | `15/15` (JWT single-flight, 401 refresh + cap, 403/404/429/500/503, HTML-200 & malformed JSON rejection, timeout, stale fallback, secret redaction, invalid params) |
| `npm run build:client` (`vite build`) | **PASS** | Built in `1.05s` |

**Total Automated Unit/Regression Tests Executed:** **90 / 90 PASS** (note: `esbuild server.ts` and live `server.js` smoke test were previously run at `1c35e5c` and were **not** re-run on `6c12891` because Node is not installed in the local sandbox).

## Browser Check Status
- Unauthenticated read-only browser QA ran on **`d516a75`** (`https://thermashield360-verify.vercel.app`) — see `BROWSER_E2E_TEST_REPORT.md`. Not yet re-run post-`6c12891` or with authenticated backend.
