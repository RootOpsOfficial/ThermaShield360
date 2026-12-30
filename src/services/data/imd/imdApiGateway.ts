/**
 * Official IMD API Management Platform (v1) — Server-Side Gateway Adapter
 * ========================================================================
 * Verified directly against the official IMD API Portal User Guide (9 pp.)
 * and https://api.imd.gov.in/public/api_reference.html (fetched HTTP 200).
 *
 * Authentication (BOTH headers mandatory on every request — User Guide §7):
 *   X-API-KEY: <IMD_API_KEY>               (bound to registered static public IPv4)
 *   Authorization: Bearer <JWT_TOKEN>      (expires_in: 3600s; same account as API key)
 *
 * Token generation endpoint (User Guide §8):
 *   POST https://api.imd.gov.in/api/oauth/token.php
 *   Content-Type: application/json
 *   Body: { "email": "<IMD_EMAIL>", "password": "<IMD_PASSWORD>" }
 *
 * Covered Official Endpoint Categories:
 *   A. AWS/ARG & Surface Obs: `aws_data`, `aws_data_mapping`, `current_wx`
 *   B. City Forecasts (7d): `cityforecast`, `cityforecastloc`, `cityforecast_mapping`
 *   C. District Products: `districtnowcast`, `districtrainfall`, `districtwarning`
 *   D. State & Station: `staterainfall`, `stationnowcast`, `state_district_rainfall_forecast`,
 *                       `subdivision_rainfall_forecast`, `subdivisionwarning`
 *   E. National / Marine / Hydro / Astro: `coastalbulletin`, `portwarning`, `basinqpf`,
 *                                          `seabulletin`, `sunmoon`
 *
 * Note: `cityforecastwarning` and `stationrainfall` are NOT listed in the public
 * api_reference.html; keep configurable via `pathOverride` only if your portal
 * subscription explicitly grants them.
 *
 * STRICT SECURITY & DATA INTEGRITY:
 * - Server-side ONLY. Never import in frontend/browser bundles.
 * - Reads credentials strictly from process.env (never hardcoded, never logged).
 * - Never fabricates weather observations, forecasts, warnings, or station mappings.
 * - Mandatory attribution: India Meteorological Department (IMD), Ministry of Earth Sciences.
 */

import { calculateDistanceKm } from '../../../lib/geoUtils.js';

export type ImdGatewayCategory =
  | 'AWS_OBSERVATION'
  | 'CITY_FORECAST'
  | 'DISTRICT_PRODUCT'
  | 'STATE_STATION_PRODUCT'
  | 'NATIONAL_BULLETIN'
  | 'ASTRONOMICAL';

export type ImdGatewayEndpointKey =
  | 'aws_data'
  | 'aws_data_mapping'
  | 'current_wx'
  | 'cityforecast'
  | 'cityforecastloc'
  | 'cityforecast_mapping'
  | 'district_nowcast'
  | 'district_rainfall'
  | 'district_warning'
  | 'state_rainfall'
  | 'station_nowcast'
  | 'state_district_rainfall_forecast'
  | 'subdivision_rainfall_forecast'
  | 'subdivision_warning'
  | 'coastal_bulletin'
  | 'port_warning'
  | 'basin_qpf'
  | 'sea_bulletin'
  | 'sunmoon';

export interface ImdEndpointSpec {
  key: ImdGatewayEndpointKey;
  category: ImdGatewayCategory;
  defaultPath: string;
  dataType: 'OBSERVED' | 'FORECAST' | 'OFFICIAL_BULLETIN' | 'METADATA';
  scopeNote: string;
  queryParams?: Array<'id' | 'sid' | 'lat' | 'lon'>;
}

/** Exact paths verified from https://api.imd.gov.in/public/api_reference.html */
export const IMD_GATEWAY_ENDPOINTS: Record<ImdGatewayEndpointKey, ImdEndpointSpec> = {
  // A. AWS/ARG & surface synoptic observations
  aws_data: {
    key: 'aws_data',
    category: 'AWS_OBSERVATION',
    defaultPath: '/api/v1/aws_data',
    dataType: 'OBSERVED',
    scopeNote: 'AWS/ARG station telemetry (?id=CALL_SIGN e.g. NDL, or ?sid=STATE_ID e.g. 21 for Maharashtra)',
    queryParams: ['id', 'sid'],
  },
  aws_data_mapping: {
    key: 'aws_data_mapping',
    category: 'AWS_OBSERVATION',
    defaultPath: '/api/v1/aws_data_mapping',
    dataType: 'METADATA',
    scopeNote: 'AWS/ARG station metadata (ID, call sign, district, state, lat/lng)',
  },
  current_wx: {
    key: 'current_wx',
    category: 'AWS_OBSERVATION',
    defaultPath: '/api/v1/current_wx',
    dataType: 'OBSERVED',
    scopeNote: 'Synoptic surface observatory (UTC obs time, Temp °C, RH %, MSLP hPa, Wind KMPH & dir, Nebulosity 0-8)',
    queryParams: ['id'],
  },
  // B. City forecasts (7 days)
  cityforecast: {
    key: 'cityforecast',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecast',
    dataType: 'FORECAST',
    scopeNote: '7-day city forecast incl. observed Today_Max_temp & official Today_Max_Departure_from_Normal (?id=42182)',
    queryParams: ['id'],
  },
  cityforecastloc: {
    key: 'cityforecastloc',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecastloc',
    dataType: 'FORECAST',
    scopeNote: '7-day city forecast including station Latitude & Longitude (?id=42182)',
    queryParams: ['id'],
  },
  cityforecast_mapping: {
    key: 'cityforecast_mapping',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecast_mapping',
    dataType: 'METADATA',
    scopeNote: 'WMO station code / city name mapping table',
  },
  // C. District products
  district_nowcast: {
    key: 'district_nowcast',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtnowcast',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'District nowcast (Cat1-Cat19, toi/Vupto HHmm, color 1-4 Green/Yellow/Orange/Red)',
    queryParams: ['id'],
  },
  district_rainfall: {
    key: 'district_rainfall',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtrainfall',
    dataType: 'OBSERVED',
    scopeNote: 'District-wise rainfall statistics (?id=DISTRICT_ID)',
    queryParams: ['id'],
  },
  district_warning: {
    key: 'district_warning',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtwarning',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: '5-day district warnings incl. Heat Wave & Warm Night codes, Day1..5_Color (?id=Obj_id)',
    queryParams: ['id'],
  },
  // D. State, station & subdivision products
  state_rainfall: {
    key: 'state_rainfall',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/staterainfall',
    dataType: 'OBSERVED',
    scopeNote: 'State-wise rainfall statistics (?id=state slug e.g. jammu)',
    queryParams: ['id'],
  },
  station_nowcast: {
    key: 'station_nowcast',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/stationnowcast',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'Station-wise nowcast warning (?id=StationName e.g. Adilabad)',
    queryParams: ['id'],
  },
  state_district_rainfall_forecast: {
    key: 'state_district_rainfall_forecast',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/state_district_rainfall_forecast',
    dataType: 'FORECAST',
    scopeNote: '5-day state/district rainfall forecast',
  },
  subdivision_rainfall_forecast: {
    key: 'subdivision_rainfall_forecast',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/subdivision_rainfall_forecast',
    dataType: 'FORECAST',
    scopeNote: '7-day meteorological subdivision rainfall forecast',
  },
  subdivision_warning: {
    key: 'subdivision_warning',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/subdivisionwarning',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'Subdivision-wise color-coded warnings',
  },
  // E. National / Marine / Hydrological bulletins
  coastal_bulletin: {
    key: 'coastal_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/coastalbulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National coastal area bulletin (ACWC/CWC)',
  },
  port_warning: {
    key: 'port_warning',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/portwarning',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National port warning bulletin (?id=PortId)',
    queryParams: ['id'],
  },
  basin_qpf: {
    key: 'basin_qpf',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/basinqpf',
    dataType: 'FORECAST',
    scopeNote: '5-day river basin Quantitative Precipitation Forecast (?id=Obj_Id)',
    queryParams: ['id'],
  },
  sea_bulletin: {
    key: 'sea_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/seabulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National sea area bulletin (?id=BulletinId)',
    queryParams: ['id'],
  },
  // F. Astronomical (IST)
  sunmoon: {
    key: 'sunmoon',
    category: 'ASTRONOMICAL',
    defaultPath: '/api/v1/sunmoon',
    dataType: 'METADATA',
    scopeNote: 'Sunrise/sunset/moonrise/moonset in IST (?lat=&lon=)',
    queryParams: ['lat', 'lon'],
  },
};

/** Official IMD AWS state ID map from api_reference.html */
export const IMD_AWS_STATE_IDS: Record<string, string> = {
  '1': 'TELANGANA', '2': 'ANDHRA_PRADESH', '3': 'HIMACHAL_PRADESH', '4': 'KERALA',
  '5': 'UTTAR_PRADESH', '6': 'MEGHALAYA', '7': 'DELHI', '8': 'RAJASTHAN',
  '9': 'GUJARAT', '10': 'ODISHA', '11': 'BIHAR', '12': 'CHHATTISGARH',
  '13': 'KARNATAKA', '14': 'MIZORAM', '15': 'JHARKHAND', '16': 'TRIPURA',
  '17': 'CHANDIGARH', '18': 'JAMMU_AND_KASHMIR', '19': 'GOA', '20': 'SIKKIM',
  '21': 'MAHARASHTRA', '22': 'HARYANA', '23': 'LADAKH', '24': 'ASSAM',
  '25': 'TAMIL_NADU', '26': 'WEST_BENGAL', '27': 'MADHYA_PRADESH',
  '28': 'ARUNACHAL_PRADESH', '29': 'LAKSHADWEEP', '30': 'MANIPUR',
  '31': 'UTTARAKHAND', '32': 'NAGALAND', '33': 'PUDUCHERRY', '34': 'PUNJAB',
  '35': 'ANDAMAN_AND_NICOBAR', '36': 'DAMAN_AND_DIU',
};

export const IMD_TOKEN_ENDPOINT_PATH = '/api/oauth/token.php';

export interface ImdGatewayConfigStatus {
  configured: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  hasStaticJwtToken: boolean;
  hasAutoRefreshCredentials: boolean;
  requiredEnvVars: string[];
  egressRequirement: string;
  availableEndpoints: ImdEndpointSpec[];
}

export interface ImdGatewayResult<T = unknown> {
  endpoint: ImdGatewayEndpointKey;
  category: ImdGatewayCategory;
  dataType: ImdEndpointSpec['dataType'];
  status: 'VERIFIED' | 'NOT_CONFIGURED' | 'MISSING_JWT' | 'FAILED' | 'BLOCKED' | 'STALE';
  httpStatus: number | null;
  source: 'India Meteorological Department (IMD)';
  sourceUrl: string;
  retrievedAt: string;
  fromCache: boolean;
  data: T | null;
  errorMessage: string | null;
}

export interface ImdStationCandidate {
  stationId: string;
  name?: string;
  lat: number;
  lng: number;
}

export interface ImdStationMatch {
  stationId: string;
  name?: string;
  lat: number;
  lng: number;
  distanceKm: number;
  /** True only when station is within maxHyperlocalKm (default 15 km). */
  isHyperlocal: boolean;
}

const DEFAULT_BASE_URL = 'https://api.imd.gov.in';
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_RETRIES = 1;
const JWT_REFRESH_BUFFER_MS = 5 * 60 * 1000; // Refresh 5 minutes before 3600s expiry

interface CacheEntry {
  expiresAt: number;
  payload: ImdGatewayResult<unknown>;
}

const gatewayCache = new Map<string, CacheEntry>();

let cachedJwt: { token: string; expiresAtMs: number } | null = null;
let inFlightJwtPromise: Promise<{ token: string | null; error: string | null }> | null = null;

function readBaseUrl(): string {
  const raw = (process.env.IMD_API_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(raw) ? raw : DEFAULT_BASE_URL;
}

function setCache(key: string, payload: ImdGatewayResult<unknown>, ttlMs: number): void {
  if (gatewayCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = gatewayCache.keys().next().value;
    if (oldest) gatewayCache.delete(oldest);
  }
  gatewayCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

/**
 * Obtains a valid IMD JWT Bearer token (User Guide §7–§8):
 * 1. If `IMD_EMAIL` + `IMD_PASSWORD` are set, calls POST /api/oauth/token.php and caches
 *    the token in memory, refreshing 5 min before expiry (`expires_in`, default 3600s).
 * 2. Otherwise falls back to static `IMD_JWT_TOKEN` (note: expires every 1 hour).
 * Never logs credentials or token values.
 */
async function resolveJwtToken(forceRefresh = false): Promise<{ token: string | null; error: string | null }> {
  const email = process.env.IMD_EMAIL?.trim();
  const password = process.env.IMD_PASSWORD?.trim();
  const staticJwt = process.env.IMD_JWT_TOKEN?.trim();

  if (email && password) {
    if (!forceRefresh && cachedJwt && cachedJwt.expiresAtMs - JWT_REFRESH_BUFFER_MS > Date.now()) {
      return { token: cachedJwt.token, error: null };
    }
    if (inFlightJwtPromise) {
      return inFlightJwtPromise;
    }
    inFlightJwtPromise = (async () => {
      try {
        const tokenUrl = `${readBaseUrl()}${IMD_TOKEN_ENDPOINT_PATH}`;
        const res = await fetch(tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          return { token: null, error: `IMD JWT token endpoint returned HTTP ${res.status}.` };
        }
        const json = (await res.json()) as { access_token?: string; expires_in?: number };
        if (!json?.access_token || typeof json.access_token !== 'string') {
          return { token: null, error: 'IMD JWT token response missing access_token.' };
        }
        const ttlSec = typeof json.expires_in === 'number' && json.expires_in > 60 ? json.expires_in : 3600;
        cachedJwt = {
          token: json.access_token,
          expiresAtMs: Date.now() + ttlSec * 1000,
        };
        return { token: cachedJwt.token, error: null };
      } catch (err) {
        return { token: null, error: err instanceof Error ? err.message : 'Failed to fetch IMD JWT token.' };
      } finally {
        inFlightJwtPromise = null;
      }
    })();
    return inFlightJwtPromise;
  }

  if (staticJwt) {
    return { token: staticJwt, error: null };
  }

  return {
    token: null,
    error: 'Missing IMD JWT authentication: set IMD_JWT_TOKEN (expires every 3600s) OR IMD_EMAIL + IMD_PASSWORD for automatic server-side refresh.',
  };
}

/**
 * Returns non-secret configuration status for diagnostics & readiness reporting.
 * Never returns API key, email, password, or JWT values.
 */
export function getImdGatewayConfigStatus(): ImdGatewayConfigStatus {
  const hasApiKey = Boolean(process.env.IMD_API_KEY?.trim());
  const hasStaticJwtToken = Boolean(process.env.IMD_JWT_TOKEN?.trim());
  const hasAutoRefreshCredentials = Boolean(process.env.IMD_EMAIL?.trim() && process.env.IMD_PASSWORD?.trim());
  return {
    configured: hasApiKey && (hasStaticJwtToken || hasAutoRefreshCredentials),
    baseUrl: readBaseUrl(),
    hasApiKey,
    hasStaticJwtToken,
    hasAutoRefreshCredentials,
    requiredEnvVars: [
      'IMD_API_KEY',
      'IMD_EMAIL + IMD_PASSWORD (recommended for auto-refreshing 3600s JWT) OR IMD_JWT_TOKEN',
      'IMD_API_BASE_URL (optional; defaults to https://api.imd.gov.in)',
    ],
    egressRequirement: 'Static public IPv4 registered with the API key on api.imd.gov.in (verify via https://api.imd.gov.in/public/ip.php).',
    availableEndpoints: Object.values(IMD_GATEWAY_ENDPOINTS),
  };
}

/**
 * Maps a target coordinate to the nearest IMD station with explicit distance
 * and hyperlocal flag so distant stations are never misrepresented as local.
 */
export function findNearestImdStation(
  targetLat: number,
  targetLng: number,
  stations: ImdStationCandidate[],
  maxHyperlocalKm = 15
): ImdStationMatch | null {
  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng) || stations.length === 0) {
    return null;
  }
  let best: ImdStationMatch | null = null;
  for (const s of stations) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    const distanceKm = Math.round(calculateDistanceKm(targetLat, targetLng, s.lat, s.lng) * 100) / 100;
    if (!best || distanceKm < best.distanceKm) {
      best = {
        stationId: s.stationId,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        distanceKm,
        isHyperlocal: distanceKm <= maxHyperlocalKm,
      };
    }
  }
  return best;
}

/**
 * Executes a single authenticated GET request against the official IMD API gateway.
 * Sends BOTH `X-API-KEY` and `Authorization: Bearer <JWT>` as mandated by User Guide §7.
 * Returns honest NOT_CONFIGURED / MISSING_JWT / BLOCKED / FAILED results without fabricating data.
 */
export async function fetchImdGatewayEndpoint<T = unknown>(
  endpointKey: ImdGatewayEndpointKey,
  options: {
    id?: string;
    sid?: string;
    lat?: number;
    lon?: number;
    pathOverride?: string;
    cacheTtlMs?: number;
    bypassCache?: boolean;
  } = {}
): Promise<ImdGatewayResult<T>> {
  const spec = IMD_GATEWAY_ENDPOINTS[endpointKey];
  const baseUrl = readBaseUrl();
  const safePath = options.pathOverride && options.pathOverride.startsWith('/api/')
    ? options.pathOverride
    : spec.defaultPath;

  const url = new URL(`${baseUrl}${safePath}`);
  if (options.id) {
    const cleanId = options.id.trim();
    if (!/^[a-zA-Z0-9_ -]{1,48}$/.test(cleanId)) {
      return {
        endpoint: endpointKey,
        category: spec.category,
        dataType: spec.dataType,
        status: 'FAILED',
        httpStatus: 400,
        source: 'India Meteorological Department (IMD)',
        sourceUrl: url.origin + url.pathname,
        retrievedAt: new Date().toISOString(),
        fromCache: false,
        data: null,
        errorMessage: 'Invalid IMD identifier format.',
      };
    }
    url.searchParams.set('id', cleanId);
  }
  if (options.sid) {
    const cleanSid = options.sid.trim();
    if (!/^\d{1,3}$/.test(cleanSid)) {
      return {
        endpoint: endpointKey,
        category: spec.category,
        dataType: spec.dataType,
        status: 'FAILED',
        httpStatus: 400,
        source: 'India Meteorological Department (IMD)',
        sourceUrl: url.origin + url.pathname,
        retrievedAt: new Date().toISOString(),
        fromCache: false,
        data: null,
        errorMessage: 'Invalid IMD state ID (expected 1-3 digits, e.g., 21 for Maharashtra).',
      };
    }
    url.searchParams.set('sid', cleanSid);
  }
  if (options.lat !== undefined && options.lon !== undefined) {
    if (!Number.isFinite(options.lat) || !Number.isFinite(options.lon) || Math.abs(options.lat) > 90 || Math.abs(options.lon) > 180) {
      return {
        endpoint: endpointKey,
        category: spec.category,
        dataType: spec.dataType,
        status: 'FAILED',
        httpStatus: 400,
        source: 'India Meteorological Department (IMD)',
        sourceUrl: url.origin + url.pathname,
        retrievedAt: new Date().toISOString(),
        fromCache: false,
        data: null,
        errorMessage: 'Invalid lat/lon coordinates.',
      };
    }
    url.searchParams.set('lat', String(options.lat));
    url.searchParams.set('lon', String(options.lon));
  }

  const sanitizedUrl = url.toString();
  const apiKey = process.env.IMD_API_KEY?.trim();

  if (!apiKey) {
    return {
      endpoint: endpointKey,
      category: spec.category,
      dataType: spec.dataType,
      status: 'NOT_CONFIGURED',
      httpStatus: null,
      source: 'India Meteorological Department (IMD)',
      sourceUrl: sanitizedUrl,
      retrievedAt: new Date().toISOString(),
      fromCache: false,
      data: null,
      errorMessage: 'IMD_API_KEY is not configured in backend environment. No data fabricated.',
    };
  }

  const cacheKey = sanitizedUrl;
  const cached = !options.bypassCache ? gatewayCache.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return { ...(cached.payload as ImdGatewayResult<T>), fromCache: true };
  }

  const jwtRes = await resolveJwtToken(false);
  if (!jwtRes.token) {
    return {
      endpoint: endpointKey,
      category: spec.category,
      dataType: spec.dataType,
      status: 'MISSING_JWT',
      httpStatus: null,
      source: 'India Meteorological Department (IMD)',
      sourceUrl: sanitizedUrl,
      retrievedAt: new Date().toISOString(),
      fromCache: false,
      data: null,
      errorMessage: jwtRes.error || 'IMD JWT token unavailable.',
    };
  }

  let currentToken = jwtRes.token;
  let lastStatus: number | null = null;
  let lastError = 'Request failed';
  let refreshedOn401 = false;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(sanitizedUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ThermaShield360/1.0 (IMD Authorized Integration)',
          'X-API-KEY': apiKey,
          Authorization: `Bearer ${currentToken}`,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      lastStatus = res.status;

      // Retry once with refreshed JWT if auto-refresh credentials are configured.
      if (res.status === 401 && !refreshedOn401 && process.env.IMD_EMAIL?.trim() && process.env.IMD_PASSWORD?.trim()) {
        refreshedOn401 = true;
        const fresh = await resolveJwtToken(true);
        if (fresh.token) {
          currentToken = fresh.token;
          attempt--;
          continue;
        }
      }

      if (res.status === 401 || res.status === 403) {
        return {
          endpoint: endpointKey,
          category: spec.category,
          dataType: spec.dataType,
          status: 'BLOCKED',
          httpStatus: res.status,
          source: 'India Meteorological Department (IMD)',
          sourceUrl: sanitizedUrl,
          retrievedAt: new Date().toISOString(),
          fromCache: false,
          data: null,
          errorMessage: `IMD API rejected request (HTTP ${res.status}). Check X-API-KEY IP binding, active JWT expiry (3600s), matching account user, and endpoint scope.`,
        };
      }

      if (res.status >= 500 && attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }

      if (!res.ok) {
        lastError = `IMD API returned HTTP ${res.status}.`;
        break;
      }

      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) {
        lastError = `Unexpected non-JSON content-type from IMD API: ${ct || 'unknown'}.`;
        break;
      }

      const data = (await res.json()) as T;
      const result: ImdGatewayResult<T> = {
        endpoint: endpointKey,
        category: spec.category,
        dataType: spec.dataType,
        status: 'VERIFIED',
        httpStatus: res.status,
        source: 'India Meteorological Department (IMD)',
        sourceUrl: sanitizedUrl,
        retrievedAt: new Date().toISOString(),
        fromCache: false,
        data,
        errorMessage: null,
      };
      setCache(cacheKey, result, options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS);
      return result;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling IMD API.';
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }

  if (cached && (cached.payload.status === 'VERIFIED' || cached.payload.status === 'STALE')) {
    return {
      ...(cached.payload as ImdGatewayResult<T>),
      status: 'STALE',
      httpStatus: lastStatus,
      fromCache: true,
      errorMessage: `${lastError} Serving previously retrieved cached snapshot.`,
    };
  }

  return {
    endpoint: endpointKey,
    category: spec.category,
    dataType: spec.dataType,
    status: 'FAILED',
    httpStatus: lastStatus,
    source: 'India Meteorological Department (IMD)',
    sourceUrl: sanitizedUrl,
    retrievedAt: new Date().toISOString(),
    fromCache: false,
    data: null,
    errorMessage: lastError,
  };
}
