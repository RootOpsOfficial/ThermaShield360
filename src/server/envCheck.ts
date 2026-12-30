/**
 * Environment validation. Reports which variables are present; NEVER returns or logs values.
 * Missing optional variables degrade the corresponding feature to NOT AVAILABLE; they never crash the server.
 */
export interface EnvVarSpec {
  name: string;
  required: boolean;
  secret: boolean;
  feature: string;
}

export const SERVER_ENV_SPECS: EnvVarSpec[] = [
  { name: 'SUPABASE_URL', required: true, secret: false, feature: 'Database (wards, alerts, assets, actions)' },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', required: true, secret: true, feature: 'Database access (server only)' },
  { name: 'GOOGLE_MAPS_API_KEY', required: false, secret: true, feature: 'Safe routes, Places, geocoding' },
  { name: 'GOOGLE_PLACES_API_KEY', required: false, secret: true, feature: 'Places lookup (falls back to GOOGLE_MAPS_API_KEY)' },
  { name: 'ALLOWED_ORIGINS', required: false, secret: false, feature: 'CORS allow-list (comma separated)' },
  { name: 'FRONTEND_URL', required: false, secret: false, feature: 'CORS allow-list (single origin)' },
  { name: 'NASA_FIRMS_MAP_KEY', required: false, secret: true, feature: 'Fire/hotspot data' },
  { name: 'OPENAQ_API_KEY', required: false, secret: true, feature: 'Air quality' },
  { name: 'COPERNICUS_CDS_API_KEY', required: false, secret: true, feature: 'ERA5 reanalysis (diagnostics flag only; not currently wired)' },
  { name: 'NOAA_NCEI_TOKEN', required: false, secret: true, feature: 'NOAA NCEI climate data' },
  { name: 'IMD_API_KEY', required: false, secret: true, feature: 'Official IMD API v1 gateway (static IPv4 bound)' },
  { name: 'IMD_EMAIL', required: false, secret: true, feature: 'IMD API JWT auto-refresh account' },
  { name: 'IMD_PASSWORD', required: false, secret: true, feature: 'IMD API JWT auto-refresh credential' },
  { name: 'IMD_JWT_TOKEN', required: false, secret: true, feature: 'Optional static IMD Bearer JWT (3600s TTL)' },
  { name: 'IMD_API_BASE_URL', required: false, secret: false, feature: 'IMD API base URL override (default https://api.imd.gov.in)' },
  { name: 'IMD_TIMEOUT_MS', required: false, secret: false, feature: 'IMD gateway timeout override (ms)' },
  { name: 'ALLOWED_ORIGIN_PATTERNS', required: false, secret: false, feature: 'Optional explicit HTTPS CORS hostnames' },
  { name: 'PROVIDER_REQUEST_TIMEOUT_MS', required: false, secret: false, feature: 'Provider request timeout override (ms)' },
  { name: 'ALLOW_DEMO_DATA', required: false, secret: false, feature: 'Test-only demo data switch; keep unset in production' },
  { name: 'DATA_MODE', required: false, secret: false, feature: 'Diagnostics label' },
  { name: 'PORT', required: false, secret: false, feature: 'Listen port (Render injects it)' },
  { name: 'NODE_ENV', required: false, secret: false, feature: 'production serves built assets' },
];

export interface EnvReport {
  ok: boolean;
  missingRequired: string[];
  missingOptional: string[];
  warnings: string[];
}

export function checkServerEnv(env: Record<string, string | undefined> = process.env): EnvReport {
  const has = (n: string) => typeof env[n] === 'string' && env[n]!.trim() !== '';
  const missingRequired = SERVER_ENV_SPECS.filter((s) => s.required && !has(s.name)).map((s) => s.name);
  const missingOptional = SERVER_ENV_SPECS.filter((s) => !s.required && !has(s.name)).map((s) => s.name);
  const warnings: string[] = [];
  if (env.NODE_ENV === 'production' && env.ALLOW_DEMO_DATA === 'true') warnings.push('ALLOW_DEMO_DATA=true in production');
  if (!has('ALLOWED_ORIGINS') && !has('FRONTEND_URL')) {
    warnings.push('No CORS origins configured (ALLOWED_ORIGINS / FRONTEND_URL): cross-origin browser requests are blocked in production');
  }
  for (const k of Object.keys(env)) {
    if (/^VITE_.*(SERVICE_ROLE|IMD|SECRET|PRIVATE_KEY|PASSWORD|TOKEN|MAP_KEY|NCEI|OPENAQ|FIRMS|JWT|CDS_API_KEY)/i.test(k)) {
      warnings.push(`${k}: secret-like names must not use the VITE_ prefix`);
    }
  }
  return { ok: missingRequired.length === 0, missingOptional, missingRequired, warnings };
}
