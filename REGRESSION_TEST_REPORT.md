# Regression & CI Verification Report — Commit `37c9f75`

- **Branch:** `feat/thermashield-remediation` (`main` untouched @ `0c85196`)
- **Verified HEAD (code):** **`37c9f75`** (`37c9f7523eb9bcbea81e40eb359e7e3decf5b7e0`)
- **CI Environment:** Vercel Hobby `thermashield360-verify` (`dpl_BENf3hV8oAj117U1Q8oVtkpm2W4d`, **`READY` in `16.4s`**, region `iad1`; project `nodeVersion: 26.x`, `engines: ">=22.0.0"`)
- **Public Preview Alias:** `https://thermashield360-verify.vercel.app` (assigned to `dpl_BENf3hV8oAj117U1Q8oVtkpm2W4d`)

## Executed Checks on Single Commit `37c9f75`

| Command / Suite | Result | Details |
|---|---|---|
| `npm ci --include=dev` | **PASS** | Clean reproducible install |
| `npm run lint` (`tsc --noEmit`, frontend) | **PASS** | 0 errors |
| `npx tsc -p tsconfig.server.json --noEmit` (backend) | **PASS** | 0 errors (`lib: ["ES2022", "DOM"]`) |
| `heatwaveAndWeather.test.ts` | **PASS** | `45/45` |
| `deploymentReadiness.test.ts` | **PASS** | `4/4` |
| `scientificVectors.test.ts` | **PASS** | `15/15` |
| `imdIntegration.test.ts` | **PASS** | `11/11` |
| `imdResilience.test.ts` (`TEST_FIXTURE` offline mock) | **PASS** | `15/15` |
| `npm run build:client` (`vite build`) | **PASS** | Built in `1.02s` |
| Live Browser QA (`FE-BOOT-1`, `FE-HASH-1`) | **PASS** | `/citizen`, `/municipal`, `/healthcare`, `/disaster` all rewrite to `#login`, `0` `/api/*`, `0` console errors (`BROWSER_E2E_TEST_REPORT.md`) |

**Total Automated Unit/Regression Tests Executed:** **90 / 90 PASS** on **`37c9f75`**.

## Prior Commit `82235df` Node 22 Sandbox Check (Explicitly Separate SHA)
- Isolated Vercel Sandbox `sin1` (`node v22.24.0`, stopped cleanly): `npm run build` (`vite v8.3.1` 1,795 modules + **`esbuild server.ts` → `server.js` `694.5kb` in `56ms`**), `npm run test:unit`, and `NODE_ENV=production node server.js` smoke command completed with **`exitCode: 0`** (note: individual curl stdout bodies beyond the 16KB MCP cap were truncated and are not individually quoted).
- Independent `verifier` red-team review (`#67`) ran on **`82235df`** (`CONDITIONAL PASS`; P1 report-sync, `SCI-05`, `UNKNOWN` alert guard, 7 missing `Asia/Kolkata` calls, stale `multiHorizonLadder` IMD text, and `MunicipalAlertsPage` form defaults were subsequently fixed in **`37c9f75`**).
