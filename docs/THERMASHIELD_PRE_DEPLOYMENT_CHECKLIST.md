# ThermaShield 360 — Pre-Deployment Checklist

Branch: `fix/real-data-integrity` (local only, nothing pushed). Backend: `https://thermashield360.onrender.com`.
Pushing to the deployment branch may auto-deploy to Cloudflare Pages and Render.

## Steps (in order)
1. **Review local changes**: `git log --oneline d9ee6ed..fix/real-data-integrity` and `git diff d9ee6ed --stat`. Read `docs/THERMASHIELD_TECHNICAL_AUDIT.md`.
2. **Push the branch**: `git push -u origin fix/real-data-integrity`. Open a PR and review it.
3. **Merge to the deployment branch** once satisfied.
4. **Observe Cloudflare Pages**: build `npm run build:client` (or `npm run build`), output `dist`. SPA fallback comes from `public/_redirects`. Routing is hash-based.
5. **Observe Render**: build `npm install && npm run build`, start `npm start`. The server binds `0.0.0.0:$PORT`. `render.yaml` says region `oregon`; you said Singapore. Check which is real in the dashboard. Nothing was changed here.
6. **Add IMD variables later**: the IMD client is disabled and reads no variables. Names will be defined when the integration is enabled, after IMD authorisation and a static IPv4. Never use a `VITE_` prefix for it.
7. **Verify Supabase**: project active; `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set on Render only; schema applied. Without them the server still starts and DB features report unavailable.
8. **Check backend health**: `GET /health` and `/api/health` should return `status: ok`. `/api/health/diagnostics` shows DB state and which provider keys are configured (booleans only). `/api/db/status` shows DB connectivity.
9. **Open the deployed frontend** and confirm there are no CORS errors in the browser console.
10. **Test the full app**: all five dashboards (Citizen, Outdoor Worker, Healthcare, Municipal, Disaster), safe routes, early warning, and a hard refresh on a deep link. Wake-from-sleep on Render free can take about 50 s on the first request.

## Environment variables
| Variable | Service | Required | Secret | Feature | Redeploy |
|---|---|---|---|---|---|
| `SUPABASE_URL` | Render | Yes | No | Database | Restart |
| `SUPABASE_SERVICE_ROLE_KEY` | Render | Yes | **Yes** | Database (server only) | Restart |
| `GOOGLE_MAPS_API_KEY` | Render | Optional | Yes | Safe routes, Places, geocoding | Restart |
| `GOOGLE_PLACES_API_KEY` | Render | Optional | Yes | Places (falls back to the maps key) | Restart |
| `ALLOWED_ORIGINS` | Render | Recommended | No | CORS, comma separated. Set to your Cloudflare Pages URL | Restart |
| `FRONTEND_URL` | Render | Optional | No | CORS, single origin | Restart |
| `NASA_FIRMS_MAP_KEY` | Render | Optional | Yes | Fire hotspots | Restart |
| `OPENAQ_API_KEY` | Render | Optional | Yes | Air quality | Restart |
| `COPERNICUS_CDS_API_KEY` | Render | Optional | Yes | ERA5 | Restart |
| `NOAA_NCEI_TOKEN` | Render | Optional | Yes | NOAA NCEI | Restart |
| `PROVIDER_REQUEST_TIMEOUT_MS` | Render | Optional | No | Provider timeout | Restart |
| `ALLOW_DEMO_DATA` | Render | Keep unset | No | Test-only | Restart |
| `PORT`, `NODE_ENV` | Render | Injected / `production` | No | Runtime | Restart |
| `VITE_GOOGLE_MAPS_API_KEY` | Cloudflare Pages (build time) | Optional | Public by nature. Restrict by HTTP referrer in Google Cloud | Map display | **Rebuild** |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Cloudflare (build) | Only if the frontend uses Supabase directly | Anon key is public; RLS protects data | Auth | **Rebuild** |

`VITE_*` values are baked into the public bundle. Never put the service-role key or any IMD key there.

## Legacy demo seed rows in Supabase (optional, manual, destructive)
`supabase-schema.sql` once inserted invented rows (`DEMO_IMPORT` demographics, alerts `al-1..3`, actions `act-1..4`, assets `cw-01..08`). The app filters them out on every read, so nothing is shown. Nothing was deleted. To remove them yourself, back up first, then review before running:
```sql
DELETE FROM municipal_alerts WHERE id IN ('al-1','al-2','al-3');
DELETE FROM municipal_action_queue WHERE id IN ('act-1','act-2','act-3','act-4');
DELETE FROM civic_protection_assets WHERE legacy_id IN ('cw-01','cw-02','cw-03','cw-04','cw-05','cw-06','cw-07','cw-08');
DELETE FROM ward_demographics WHERE source_type = 'DEMO_IMPORT';
```

## Known limitations
- No live provider verification was possible. GEFS member column naming (`temperature_2m_max_member01…`) is unverified live.
- `npm run lint` is only `tsc --noEmit`. There is no ESLint config.
- Ward and healthcare ward datasets in code are unverified project estimates and are labelled so.
- CORS allows all origins if neither `ALLOWED_ORIGINS` nor `FRONTEND_URL` is set, and any `https://*.pages.dev`. Set `ALLOWED_ORIGINS` to tighten.
- Most API routes have no authentication, and `/api/health/diagnostics` is public (booleans only). No rate limiting was added.
- Mortality, hospitalization and demand models are not validated and are reported as NOT AVAILABLE.
