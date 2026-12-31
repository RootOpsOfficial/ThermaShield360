/**
 * ThermaShield 360 Centralized API Configuration & Fetch Client
 *
 * Designed for Cloudflare Pages (Frontend) + Render Free Web Service (Backend).
 * Supports automatic relative /api/* redirection to VITE_API_BASE_URL.
 */

export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
  ''
).replace(/\/$/, '');

/**
 * Resolves an API path to the canonical URL.
 * In same-origin deployment, '/api/weather/current' -> '/api/weather/current'
 * In Cloudflare Pages deployment, '/api/weather/current' -> 'https://thermashield360.onrender.com/api/weather/current'
 */
export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!API_BASE_URL) {
    return cleanPath;
  }
  return `${API_BASE_URL}${cleanPath}`;
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

function isApiPath(path: string): boolean {
  return path.startsWith('/api/') || path === '/api' || path.startsWith('/health');
}

function isApiRoute(urlOrPath: string): boolean {
  if (urlOrPath.startsWith('/api/') || urlOrPath === '/api') {
    return true;
  }
  try {
    const parsed = new URL(urlOrPath, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return parsed.pathname.startsWith('/api/') || parsed.pathname === '/api';
  } catch {
    return false;
  }
}

function assertNotHtmlApiFallback(response: Response, requestTarget: string): Response {
  const contentType = response.headers.get('content-type') || '';
  if (response.ok && isApiRoute(requestTarget) && contentType.toLowerCase().includes('text/html')) {
    throw new Error(
      `API request to "${requestTarget}" received HTML instead of JSON. Configure VITE_API_BASE_URL to point to the backend server for split Cloudflare Pages + Render deployments.`
    );
  }
  return response;
}

function rewriteFetchTarget(input: RequestInfo | URL): { input: RequestInfo | URL; target: string } {
  if (typeof input === 'string') {
    if (API_BASE_URL && isApiPath(input)) {
      const rewritten = `${API_BASE_URL}${input}`;
      return { input: rewritten, target: rewritten };
    }
    return { input, target: input };
  }

  if (typeof URL !== 'undefined' && input instanceof URL) {
    if (
      API_BASE_URL &&
      typeof window !== 'undefined' &&
      input.origin === window.location.origin &&
      isApiPath(input.pathname)
    ) {
      const rewritten = new URL(`${API_BASE_URL}${input.pathname}${input.search}${input.hash}`);
      return { input: rewritten, target: rewritten.toString() };
    }
    return { input, target: input.toString() };
  }

  if (typeof Request !== 'undefined' && input instanceof Request) {
    try {
      const parsed = new URL(input.url);
      if (
        API_BASE_URL &&
        typeof window !== 'undefined' &&
        parsed.origin === window.location.origin &&
        isApiPath(parsed.pathname)
      ) {
        const rewrittenUrl = `${API_BASE_URL}${parsed.pathname}${parsed.search}${parsed.hash}`;
        return { input: new Request(rewrittenUrl, input), target: rewrittenUrl };
      }
      return { input, target: input.url };
    } catch {
      return { input, target: input.url };
    }
  }

  return { input, target: '' };
}

/**
 * Resilient API fetch wrapper with configurable timeout (default 60s for Render free cold starts)
 */
export async function apiFetch(path: string, options: ApiFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 60000, ...fetchOptions } = options;
  const url = getApiUrl(path);

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: fetchOptions.signal || controller.signal,
    });
    return assertNotHtmlApiFallback(response, url);
  } finally {
    clearTimeout(id);
  }
}

// Global browser fetch interceptor:
// Ensures any relative '/api/*' or '/health' call (string, URL, or Request) automatically
// routes to VITE_API_BASE_URL when deployed to Cloudflare Pages, and fails loudly if an
// '/api/*' call returns HTML (SPA fallback) instead of JSON.
if (typeof window !== 'undefined' && window.fetch) {
  const nativeFetch = window.fetch;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const { input: rewrittenInput, target } = rewriteFetchTarget(input);
    const response = await nativeFetch.call(this, rewrittenInput, init);
    return assertNotHtmlApiFallback(response, target);
  };
}

// ============================================================================
// Official IMD API v1 & NDMA SACHET CAP v1.2 Read-Only Browser Helpers
// All calls strictly route through backend `/api/*` proxies (never api.imd.gov.in).
// ============================================================================

export type ImdGatewayStatusCode =
  | 'VERIFIED'
  | 'NOT_CONFIGURED'
  | 'MISSING_JWT'
  | 'FAILED'
  | 'BLOCKED'
  | 'STALE'
  | 'UNAVAILABLE';

export type ImdObservationFreshness = 'FRESH' | 'AGING' | 'STALE' | 'UNKNOWN';

export interface ImdStatusResponse {
  configured: boolean;
  liveVerifiedEndpointCount: number;
  totalDocumentedEndpoints: number;
  egressRequirement?: string;
  attribution?: string;
  errorMessage?: string | null;
}

export interface ImdCurrentObservation {
  stationId: string;
  stationName: string | null;
  observationDate: string | null;
  observationHourUtc: string | null;
  observedAtUtc: string | null;
  obsAgeMinutes: number | null;
  freshness: ImdObservationFreshness;
  temperatureC: number | null;
  feelLikeC: number | null;
  relativeHumidityPct: number | null;
  mslpHpa: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  nebulosityOktas: number | null;
  weatherCode: number | null;
  weatherMessage: string | null;
  rainfallPast24hMm: number | null;
  sunrise: string | null;
  sunset: string | null;
  lat: number | null;
  lng: number | null;
  coordSource: 'IMD_CITYFORECASTLOC' | 'WMO_STATION_REGISTRY' | null;
}

export interface ImdCurrentResponse {
  status: ImdGatewayStatusCode;
  httpStatus: number | null;
  source: string;
  retrievedAt: string;
  fromCache: boolean;
  totalStationsScanned: number;
  geolocatedStationCount: number;
  station: ImdCurrentObservation | null;
  distanceKm: number | null;
  isHyperlocal: boolean;
  errorMessage: string | null;
}

export interface ImdForecastDay {
  dayOffset: number;
  maxTempC: number | null;
  minTempC: number | null;
  forecastText: string | null;
}

export interface ImdCityForecast {
  stationCode: string;
  stationName: string;
  date: string | null;
  lat: number | null;
  lng: number | null;
  todayMaxTempC: number | null;
  todayMaxDepartureC: number | null;
  previousDayMaxTempC: number | null;
  previousDayMaxDepartureC: number | null;
  todayMinTempC: number | null;
  todayMinDepartureC: number | null;
  rainfallPast24hMm: number | null;
  rh0830Pct: number | null;
  rh1730Pct: number | null;
  sunrise: string | null;
  sunset: string | null;
  days: ImdForecastDay[];
}

export interface ImdForecastResponse {
  status: ImdGatewayStatusCode;
  httpStatus: number | null;
  source: string;
  retrievedAt: string;
  fromCache: boolean;
  totalCitiesScanned: number;
  forecast: ImdCityForecast | null;
  distanceKm: number | null;
  isHyperlocal: boolean;
  errorMessage: string | null;
}

export interface ImdDistrictNowcast {
  objId: string;
  district: string;
  date: string | null;
  toi: string | null;
  vupto: string | null;
  colorCode: 1 | 2 | 3 | 4;
  alertColor: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
  message: string | null;
  activeCategories: Array<{ key: string; value: number | string }>;
}

export interface ImdNowcastResponse {
  status: ImdGatewayStatusCode;
  httpStatus: number | null;
  source: string;
  retrievedAt: string;
  fromCache: boolean;
  totalDistricts: number;
  activeWarningCount: number;
  districts: ImdDistrictNowcast[];
  errorMessage: string | null;
}

export type SachetStatusCode =
  | 'LIVE'
  | 'NOT_MODIFIED_CACHED'
  | 'BLOCKED'
  | 'UNAVAILABLE'
  | 'ERROR';

export interface OfficialSachetAlert {
  identifier: string;
  issuingAuthorityType: 'IMD' | 'SDMA' | 'OTHER';
  senderName: string | null;
  event: string | null;
  severity: string | null;
  urgency: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  areaDesc: string | null;
  effective: string | null;
  expires: string | null;
  sent: string | null;
  isHeatRelated: boolean;
}

export interface OfficialSachetResponse {
  source: string;
  warningType: string;
  isOfficialWarning: boolean;
  distinctFromCalculatedRisk: boolean;
  status: SachetStatusCode;
  httpStatus: number | null;
  fromCache: boolean;
  retrievedAt: string;
  feedEntryCount: number;
  alertCount: number;
  alerts: OfficialSachetAlert[];
  attribution: string;
  errorMessage: string | null;
}

async function safeJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchImdStatus(signal?: AbortSignal): Promise<ImdStatusResponse> {
  try {
    const res = await apiFetch('/api/imd/status', { signal, timeoutMs: 15000 });
    const body = await safeJson<ImdStatusResponse>(res);
    if (body && typeof body.configured === 'boolean') return body;
    return {
      configured: false,
      liveVerifiedEndpointCount: 0,
      totalDocumentedEndpoints: 0,
      errorMessage: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      configured: false,
      liveVerifiedEndpointCount: 0,
      totalDocumentedEndpoints: 0,
      errorMessage: err?.name === 'AbortError' ? 'Request cancelled' : err?.message || 'IMD status unavailable',
    };
  }
}

export async function fetchImdCurrent(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ImdCurrentResponse> {
  const nowIso = new Date().toISOString();
  try {
    const res = await apiFetch(`/api/imd/current?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`, {
      signal,
      timeoutMs: 20000,
    });
    const body = await safeJson<ImdCurrentResponse>(res);
    if (body && body.status) return body;
    return {
      status: 'UNAVAILABLE',
      httpStatus: res.status,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalStationsScanned: 0,
      geolocatedStationCount: 0,
      station: null,
      distanceKm: null,
      isHyperlocal: false,
      errorMessage: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      status: 'UNAVAILABLE',
      httpStatus: null,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalStationsScanned: 0,
      geolocatedStationCount: 0,
      station: null,
      distanceKm: null,
      isHyperlocal: false,
      errorMessage: err?.name === 'AbortError' ? 'Request cancelled' : err?.message || 'IMD observation unavailable',
    };
  }
}

export async function fetchImdForecast(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ImdForecastResponse> {
  const nowIso = new Date().toISOString();
  try {
    const res = await apiFetch(`/api/imd/forecast?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`, {
      signal,
      timeoutMs: 20000,
    });
    const body = await safeJson<ImdForecastResponse>(res);
    if (body && body.status) return body;
    return {
      status: 'UNAVAILABLE',
      httpStatus: res.status,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalCitiesScanned: 0,
      forecast: null,
      distanceKm: null,
      isHyperlocal: false,
      errorMessage: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      status: 'UNAVAILABLE',
      httpStatus: null,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalCitiesScanned: 0,
      forecast: null,
      distanceKm: null,
      isHyperlocal: false,
      errorMessage: err?.name === 'AbortError' ? 'Request cancelled' : err?.message || 'IMD forecast unavailable',
    };
  }
}

export async function fetchImdNowcast(
  opts: { district?: string; activeOnly?: boolean } = {},
  signal?: AbortSignal
): Promise<ImdNowcastResponse> {
  const nowIso = new Date().toISOString();
  const params = new URLSearchParams();
  if (opts.district) params.set('district', opts.district);
  if (opts.activeOnly) params.set('activeOnly', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  try {
    const res = await apiFetch(`/api/imd/nowcast${qs}`, { signal, timeoutMs: 20000 });
    const body = await safeJson<ImdNowcastResponse>(res);
    if (body && body.status) return body;
    return {
      status: 'UNAVAILABLE',
      httpStatus: res.status,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalDistricts: 0,
      activeWarningCount: 0,
      districts: [],
      errorMessage: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      status: 'UNAVAILABLE',
      httpStatus: null,
      source: 'India Meteorological Department (IMD)',
      retrievedAt: nowIso,
      fromCache: false,
      totalDistricts: 0,
      activeWarningCount: 0,
      districts: [],
      errorMessage: err?.name === 'AbortError' ? 'Request cancelled' : err?.message || 'IMD nowcast unavailable',
    };
  }
}

export async function fetchOfficialSachetAlerts(
  opts: { lat?: number; lng?: number; heatOnly?: boolean } = {},
  signal?: AbortSignal
): Promise<OfficialSachetResponse> {
  const nowIso = new Date().toISOString();
  const params = new URLSearchParams();
  if (typeof opts.lat === 'number' && Number.isFinite(opts.lat)) params.set('lat', String(opts.lat));
  if (typeof opts.lng === 'number' && Number.isFinite(opts.lng)) params.set('lng', String(opts.lng));
  if (opts.heatOnly === false) params.set('heatOnly', 'false');
  const qs = params.toString() ? `?${params.toString()}` : '';
  try {
    const res = await apiFetch(`/api/alerts/official-sachet${qs}`, { signal, timeoutMs: 20000 });
    const body = await safeJson<OfficialSachetResponse>(res);
    if (body && body.status) return body;
    return {
      source: 'NDMA SACHET CAP v1.2',
      warningType: 'OFFICIAL_BULLETIN',
      isOfficialWarning: true,
      distinctFromCalculatedRisk: true,
      status: 'UNAVAILABLE',
      httpStatus: res.status,
      fromCache: false,
      retrievedAt: nowIso,
      feedEntryCount: 0,
      alertCount: 0,
      alerts: [],
      attribution: 'National Disaster Management Authority (NDMA) SACHET',
      errorMessage: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      source: 'NDMA SACHET CAP v1.2',
      warningType: 'OFFICIAL_BULLETIN',
      isOfficialWarning: true,
      distinctFromCalculatedRisk: true,
      status: 'UNAVAILABLE',
      httpStatus: null,
      fromCache: false,
      retrievedAt: nowIso,
      feedEntryCount: 0,
      alertCount: 0,
      alerts: [],
      attribution: 'National Disaster Management Authority (NDMA) SACHET',
      errorMessage: err?.name === 'AbortError' ? 'Request cancelled' : err?.message || 'SACHET feed unavailable',
    };
  }
}
