import { RawProviderPayload } from '../types.js';
import { GoogleMapsGisData, GoogleServiceTelemetryEntry } from './googleTypes.js';
import { PROVIDER_REQUEST_TIMEOUT_MS } from '../clientUtils.js';

export type GoogleApiServiceName = 'geocoding' | 'places' | 'routes';

const makeEmptyTelemetry = (): GoogleServiceTelemetryEntry => ({
  status: 'UNKNOWN',
  lastCheckedAt: null,
  lastSuccessAt: null,
  lastHttpStatus: null,
  lastError: null,
});

const googleTelemetry: Record<GoogleApiServiceName, GoogleServiceTelemetryEntry> = {
  geocoding: makeEmptyTelemetry(),
  places: makeEmptyTelemetry(),
  routes: makeEmptyTelemetry(),
};

/**
 * Records real request outcome telemetry for Google Geocoding, Places, or Routes.
 * Health checks must NEVER infer API enablement solely from the presence of an API key.
 */
export function recordGoogleApiTelemetry(
  service: GoogleApiServiceName,
  ok: boolean,
  httpStatus: number | null,
  errorMessage?: string | null
): void {
  const now = new Date().toISOString();
  const prev = googleTelemetry[service];
  googleTelemetry[service] = {
    status: ok ? 'AVAILABLE' : 'UNAVAILABLE',
    lastCheckedAt: now,
    lastSuccessAt: ok ? now : prev.lastSuccessAt,
    lastHttpStatus: httpStatus,
    lastError: ok ? null : (errorMessage || null),
  };
}

export function getGoogleApiTelemetry(): Record<GoogleApiServiceName, GoogleServiceTelemetryEntry> {
  return {
    geocoding: { ...googleTelemetry.geocoding },
    places: { ...googleTelemetry.places },
    routes: { ...googleTelemetry.routes },
  };
}

export async function fetchGoogleMapsGisStatus(
  lat: number,
  lng: number
): Promise<RawProviderPayload<GoogleMapsGisData>> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  const startTime = Date.now();
  let cartoStatus: 'AVAILABLE' | 'OFFLINE' = 'AVAILABLE';

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROVIDER_REQUEST_TIMEOUT_MS);
    // CARTO Positron tile probe
    const tileRes = await fetch('https://basemaps.cartocdn.com/light_all/12/2887/1792.png', {
      method: 'HEAD',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!tileRes.ok) cartoStatus = 'OFFLINE';
  } catch {
    cartoStatus = 'OFFLINE';
  }

  const responseTimeMs = Date.now() - startTime;
  const hasKey = Boolean(apiKey);
  const telemetry = getGoogleApiTelemetry();

  // Report true ONLY when real runtime request telemetry verified each service —
  // never infer Geocoding/Places/Routes availability from "key present + CARTO responds".
  const geocodingAvailable = hasKey && telemetry.geocoding.status === 'AVAILABLE';
  const placesAvailable = hasKey && telemetry.places.status === 'AVAILABLE';
  const routesAvailable = hasKey && telemetry.routes.status === 'AVAILABLE';
  const anyGoogleVerified = geocodingAvailable || placesAvailable || routesAvailable;

  const rawData: GoogleMapsGisData = {
    serviceStatus: anyGoogleVerified && cartoStatus === 'AVAILABLE' ? 'OK' : 'FALLBACK',
    apiKeyConfigured: hasKey,
    geocodingAvailable,
    placesAvailable,
    routesAvailable,
    cartoBasemapStatus: cartoStatus,
    // Ward GeoJSON availability is not probed by this health check
    puneWardGeoJsonAvailable: false,
    serviceTelemetry: telemetry,
  };

  const availability =
    anyGoogleVerified && cartoStatus === 'AVAILABLE'
      ? 'LIVE'
      : hasKey || cartoStatus === 'AVAILABLE'
      ? 'DEGRADED'
      : 'NOT_AVAILABLE';
  const httpStatus = hasKey || cartoStatus === 'AVAILABLE' ? 200 : 503;
  const errorMessage = !hasKey
    ? 'GOOGLE_MAPS_API_KEY not configured (Google Geocoding/Places/Routes unavailable; CARTO basemap status reported separately)'
    : cartoStatus === 'OFFLINE'
    ? 'CARTO basemap tile probe unreachable'
    : !anyGoogleVerified
    ? 'GOOGLE_MAPS_API_KEY configured; Geocoding/Places/Routes status is UNKNOWN until real API calls succeed'
    : null;

  return {
    provider: 'Google Maps & GIS Platform',
    providerId: 'google',
    sourceUrl: 'https://maps.googleapis.com/ (CARTO probe: https://basemaps.cartocdn.com/)',
    model: 'Vector Map Tiles, Geocoding & Municipal Wards',
    run: new Date().toISOString(),
    issuedAt: new Date().toISOString(),
    validTime: new Date().toISOString(),
    forecastLeadHours: 0,
    resolution: 'Sub-meter / Polygon Ward Mesh',
    latitude: lat,
    longitude: lng,
    sourceLatitude: lat,
    sourceLongitude: lng,
    spatialMethod: 'BILINEAR',
    spatialDistanceKm: 0,
    retrievedAt: new Date().toISOString(),
    httpStatus,
    responseTimeMs,
    dataType: anyGoogleVerified ? 'LIVE' : 'NOT_AVAILABLE',
    sourceRole: 'GIS_INFRASTRUCTURE',
    availability,
    isFallback: !anyGoogleVerified,
    errorMessage,
    errorCode: !hasKey
      ? 'KEY_UNCONFIGURED'
      : cartoStatus === 'OFFLINE'
      ? 'CARTO_OFFLINE'
      : !anyGoogleVerified
      ? 'UNVERIFIED_TELEMETRY'
      : null,
    rawData,
  };
}
