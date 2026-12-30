/**
 * Official IMD API Management Platform (v1) — Server-Side Gateway Adapter
 * ========================================================================
 * Covers ALL 5 IMD API categories documented for ThermaShield 360:
 *   A. AWS & weather station observations: `aws_data`, `aws_data_mapping`
 *   B. City forecasts: `cityforecast`, `cityforecastloc`, `cityforecastwarning`, `cityforecast_mapping`
 *   C. District products: district nowcast, district rainfall, district warning
 *   D. State & station products: state rainfall, station rainfall, station nowcast
 *   E. National & specialized bulletins: coastal area, port, river, sea bulletins
 *
 * STRICT DATA INTEGRITY & SECURITY RULES:
 * - Server-side ONLY. Never import this module in browser/frontend code.
 * - Reads credentials strictly from process.env (never hardcoded, never logged):
 *     IMD_API_BASE_URL   (default: https://api.imd.gov.in)
 *     IMD_API_KEY        (required for authenticated gateway requests)
 *     IMD_JWT_TOKEN      (optional Bearer token when gateway requires JWT)
 * - Direct `api.imd.gov.in` access typically requires static outbound IPv4 allowlisting.
 *   Render Free does NOT provide static outbound IPv4; verify hosting egress first.
 * - When credentials are missing, endpoints return status `'NOT_CONFIGURED'` (never
 *   fabricated observations, forecasts, warnings, or station mappings).
 * - Mandatory attribution: India Meteorological Department (IMD).
 */

import { calculateDistanceKm } from '../../../lib/geoUtils.js';

export type ImdGatewayCategory =
  | 'AWS_OBSERVATION'
  | 'CITY_FORECAST'
  | 'DISTRICT_PRODUCT'
  | 'STATE_STATION_PRODUCT'
  | 'NATIONAL_BULLETIN';

export type ImdGatewayEndpointKey =
  | 'aws_data'
  | 'aws_data_mapping'
  | 'cityforecast'
  | 'cityforecastloc'
  | 'cityforecastwarning'
  | 'cityforecast_mapping'
  | 'district_nowcast'
  | 'district_rainfall'
  | 'district_warning'
  | 'state_rainfall'
  | 'station_rainfall'
  | 'station_nowcast'
  | 'coastal_bulletin'
  | 'port_bulletin'
  | 'river_bulletin'
  | 'sea_bulletin';

export interface ImdEndpointSpec {
  key: ImdGatewayEndpointKey;
  category: ImdGatewayCategory;
  defaultPath: string;
  dataType: 'OBSERVED' | 'FORECAST' | 'OFFICIAL_BULLETIN' | 'METADATA';
  scopeNote: string;
  queryParamName?: string;
}

/**
 * Default IMD API gateway endpoint catalog.
 * Actual permitted paths/scopes depend on the account's granted IMD API permissions;
 * verify paths against your active `api.imd.gov.in` portal subscription before enabling.
 */
export const IMD_GATEWAY_ENDPOINTS: Record<ImdGatewayEndpointKey, ImdEndpointSpec> = {
  // A. AWS & weather station observations
  aws_data: {
    key: 'aws_data',
    category: 'AWS_OBSERVATION',
    defaultPath: '/api/v1/aws_data',
    dataType: 'OBSERVED',
    scopeNote: 'State/National permission dependent; automated surface station telemetry',
    queryParamName: 'id',
  },
  aws_data_mapping: {
    key: 'aws_data_mapping',
    category: 'AWS_OBSERVATION',
    defaultPath: '/api/v1/aws_data_mapping',
    dataType: 'METADATA',
    scopeNote: 'AWS station ID to lat/lng/state/district metadata lookup',
  },
  // B. City forecasts
  cityforecast: {
    key: 'cityforecast',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecast',
    dataType: 'FORECAST',
    scopeNote: '7-day city Tmax/Tmin/weather forecast (5-digit WMO station ID)',
    queryParamName: 'id',
  },
  cityforecastloc: {
    key: 'cityforecastloc',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecastloc',
    dataType: 'FORECAST',
    scopeNote: 'Location-scoped city forecast (verify active account path)',
    queryParamName: 'id',
  },
  cityforecastwarning: {
    key: 'cityforecastwarning',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecastwarning',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'City-level forecast warning / heat advisory',
    queryParamName: 'id',
  },
  cityforecast_mapping: {
    key: 'cityforecast_mapping',
    category: 'CITY_FORECAST',
    defaultPath: '/api/v1/cityforecast_mapping',
    dataType: 'METADATA',
    scopeNote: 'City name / WMO station ID / coordinates mapping',
  },
  // C. District-level products
  district_nowcast: {
    key: 'district_nowcast',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtnowcast',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'Short-range (~3h) district color-coded nowcast warning',
    queryParamName: 'id',
  },
  district_rainfall: {
    key: 'district_rainfall',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtrainfall',
    dataType: 'OBSERVED',
    scopeNote: 'District rainfall departure/accumulation',
    queryParamName: 'id',
  },
  district_warning: {
    key: 'district_warning',
    category: 'DISTRICT_PRODUCT',
    defaultPath: '/api/v1/districtwarning',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'District-wise multi-day warning incl. heatwave color codes',
    queryParamName: 'id',
  },
  // D. State and station products
  state_rainfall: {
    key: 'state_rainfall',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/staterainfall',
    dataType: 'OBSERVED',
    scopeNote: 'State-level rainfall statistics',
    queryParamName: 'id',
  },
  station_rainfall: {
    key: 'station_rainfall',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/stationrainfall',
    dataType: 'OBSERVED',
    scopeNote: 'Station-level rainfall observation',
    queryParamName: 'id',
  },
  station_nowcast: {
    key: 'station_nowcast',
    category: 'STATE_STATION_PRODUCT',
    defaultPath: '/api/v1/stationnowcast',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'Station-level short-range nowcast warning',
    queryParamName: 'id',
  },
  // E. National and specialized bulletins
  coastal_bulletin: {
    key: 'coastal_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/coastalbulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National-only coastal area bulletin',
  },
  port_bulletin: {
    key: 'port_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/portbulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National-only port warning bulletin',
  },
  river_bulletin: {
    key: 'river_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/riverbulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National-only river basin bulletin',
  },
  sea_bulletin: {
    key: 'sea_bulletin',
    category: 'NATIONAL_BULLETIN',
    defaultPath: '/api/v1/seabulletin',
    dataType: 'OFFICIAL_BULLETIN',
    scopeNote: 'National-only sea area bulletin',
  },
};

export interface ImdGatewayConfigStatus {
  configured: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  hasJwtToken: boolean;
  requiredEnvVars: string[];
  egressRequirement: string;
  availableEndpoints: ImdEndpointSpec[];
}

export interface ImdGatewayResult<T = unknown> {
  endpoint: ImdGatewayEndpointKey;
  category: ImdGatewayCategory;
  dataType: ImdEndpointSpec['dataType'];
  status: 'VERIFIED' | 'NOT_CONFIGURED' | 'FAILED' | 'BLOCKED' | 'STALE';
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

interface CacheEntry {
  expiresAt: number;
  payload: ImdGatewayResult<unknown>;
}

const gatewayCache = new Map<string, CacheEntry>();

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
 * Returns non-secret configuration status for diagnostics & readiness reporting.
 * Never returns API key or JWT values.
 */
export function getImdGatewayConfigStatus(): ImdGatewayConfigStatus {
  const hasApiKey = Boolean(process.env.IMD_API_KEY?.trim());
  const hasJwtToken = Boolean(process.env.IMD_JWT_TOKEN?.trim());
  return {
    configured: hasApiKey,
    baseUrl: readBaseUrl(),
    hasApiKey,
    hasJwtToken,
    requiredEnvVars: ['IMD_API_KEY', 'IMD_JWT_TOKEN (if portal requires JWT)', 'IMD_API_BASE_URL (optional)'],
    egressRequirement: 'Static outbound IPv4 allowlisted on api.imd.gov.in (Render Free lacks static outbound IPv4).',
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
 * Executes a single authenticated GET request against the IMD API gateway.
 * Returns honest NOT_CONFIGURED / BLOCKED / FAILED results without fabricating data.
 */
export async function fetchImdGatewayEndpoint<T = unknown>(
  endpointKey: ImdGatewayEndpointKey,
  options: { id?: string; pathOverride?: string; cacheTtlMs?: number; bypassCache?: boolean } = {}
): Promise<ImdGatewayResult<T>> {
  const spec = IMD_GATEWAY_ENDPOINTS[endpointKey];
  const baseUrl = readBaseUrl();
  const safePath = options.pathOverride && options.pathOverride.startsWith('/api/')
    ? options.pathOverride
    : spec.defaultPath;

  const url = new URL(`${baseUrl}${safePath}`);
  if (options.id && spec.queryParamName) {
    const cleanId = options.id.trim();
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(cleanId)) {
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
        errorMessage: 'Invalid IMD station/district identifier format.',
      };
    }
    url.searchParams.set(spec.queryParamName, cleanId);
  }

  const sanitizedUrl = url.toString();
  const apiKey = process.env.IMD_API_KEY?.trim();
  const jwtToken = process.env.IMD_JWT_TOKEN?.trim();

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

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'ThermaShield360/1.0 (IMD Authorized Integration)',
    'x-api-key': apiKey,
  };
  if (jwtToken) {
    headers.Authorization = `Bearer ${jwtToken}`;
  }

  let lastStatus: number | null = null;
  let lastError = 'Request failed';
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(sanitizedUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      lastStatus = res.status;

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
          errorMessage: `IMD API rejected request (HTTP ${res.status}). Verify API key, JWT token, endpoint scope, and static outbound IPv4 allowlisting.`,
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

  // If stale cached data exists from an earlier verified fetch, return STALE with original retrievedAt.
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
