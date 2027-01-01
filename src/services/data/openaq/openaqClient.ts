import { RawProviderPayload } from '../types.js';
import { OpenAqRawData, OpenAqMeasurement } from './openaqTypes.js';
import { calculateHaversineDistanceKm } from '../../normalization/unitConverter.js';
import { DataAvailabilityStatus } from '../../normalization/thermaShieldRecord.js';
import {
  categorizeHttpStatus,
  safeParseJson,
  createUnavailablePayload,
  getProviderFetchInterceptor,
  PROVIDER_REQUEST_TIMEOUT_MS,
} from '../clientUtils.js';

const OPENAQ_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OPENAQ_NEGATIVE_CACHE_TTL_MS = 15_000; // 15s max for transient errors
const OPENAQ_STALE_MAX_AGE_MS = 48 * 60 * 60 * 1000; // 48 hours: older station readings are not LIVE
const OPENAQ_MAX_CACHE_ENTRIES = 200;

interface OpenAqCacheEntry {
  payload: RawProviderPayload<OpenAqRawData>;
  expiresAt: number;
}

const openAqCache = new Map<string, OpenAqCacheEntry>();

function setOpenAqCache(key: string, payload: RawProviderPayload<OpenAqRawData>): void {
  const isOperational = payload.availability === 'LIVE' || payload.availability === 'DEGRADED';
  const ttl = isOperational ? OPENAQ_CACHE_TTL_MS : OPENAQ_NEGATIVE_CACHE_TTL_MS;
  openAqCache.delete(key);
  openAqCache.set(key, { payload, expiresAt: Date.now() + ttl });
  while (openAqCache.size > OPENAQ_MAX_CACHE_ENTRIES) {
    const oldest = openAqCache.keys().next().value;
    if (oldest === undefined) break;
    openAqCache.delete(oldest);
  }
}

/**
 * India CPCB PM2.5 24-hour sub-index breakpoints applied to instantaneous PM2.5 (µg/m³).
 * NOTE: DERIVED estimate (`CPCB_DERIVED_FROM_PM25`), NOT an official 24h CPCB-published AQI.
 */
function estimateCpcbAqiFromPm25(pm25: number | null): number | null {
  if (pm25 === null || !Number.isFinite(pm25) || pm25 < 0) return null;
  const bands: Array<[number, number, number, number]> = [
    [0, 30, 0, 50],
    [30, 60, 51, 100],
    [60, 90, 101, 200],
    [90, 120, 201, 300],
    [120, 250, 301, 400],
    [250, 380, 401, 500],
  ];
  for (const [cLo, cHi, iLo, iHi] of bands) {
    if (pm25 <= cHi) {
      return Math.round(iLo + ((pm25 - cLo) / (cHi - cLo)) * (iHi - iLo));
    }
  }
  return 500;
}

function parseUtcEpochMs(ts: unknown): number | null {
  if (typeof ts !== 'string' || !ts.trim()) return null;
  const s = ts.trim();
  // Only accept timestamps with explicit UTC/offset or parse ISO cleanly
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

export async function fetchOpenAqRaw(
  lat: number,
  lng: number,
  force = false
): Promise<RawProviderPayload<OpenAqRawData>> {
  const interceptor = getProviderFetchInterceptor();
  if (interceptor) {
    const intercepted = await interceptor('openaq', lat, lng);
    if (intercepted) return intercepted as RawProviderPayload<OpenAqRawData>;
  }

  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  if (!force) {
    const cached = openAqCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      openAqCache.delete(cacheKey);
      openAqCache.set(cacheKey, cached);
      return cached.payload;
    }
  }

  const apiKey = process.env.OPENAQ_API_KEY;
  // OpenAQ v3 API endpoint
  const endpoint = `https://api.openaq.org/v3/locations?coordinates=${lat},${lng}&radius=25000`;
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROVIDER_REQUEST_TIMEOUT_MS);

    const headers: Record<string, string> = {};
    if (apiKey) headers['X-API-Key'] = apiKey;

    const response = await fetch(endpoint, {
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const responseTimeMs = Date.now() - startTime;

    if (!response.ok) {
      const avail = categorizeHttpStatus(response.status);
      const errPayload = createUnavailablePayload<OpenAqRawData>({
        provider: 'OpenAQ',
        providerId: 'openaq',
        sourceUrl: endpoint,
        model: 'CPCB / SAFAR In-Situ Stations (OpenAQ v3)',
        availability: avail,
        httpStatus: response.status,
        responseTimeMs,
        dataType: 'NOT_AVAILABLE',
        sourceRole: 'DERIVED_ENVIRONMENTAL',
        errorMessage: `OpenAQ returned HTTP ${response.status} (API key required)`,
        latitude: lat,
        longitude: lng,
        resolution: 'Point sensor observation',
      });
      setOpenAqCache(cacheKey, errPayload);
      return errPayload;
    }

    const parseResult = await safeParseJson<any>(response);
    if (!parseResult.ok) {
      const errPayload = createUnavailablePayload<OpenAqRawData>({
        provider: 'OpenAQ',
        providerId: 'openaq',
        sourceUrl: endpoint,
        model: 'CPCB / SAFAR In-Situ Stations (OpenAQ v3)',
        availability: 'INVALID_RESPONSE',
        httpStatus: 200,
        responseTimeMs,
        dataType: 'NOT_AVAILABLE',
        sourceRole: 'DERIVED_ENVIRONMENTAL',
        errorMessage: parseResult.error,
        latitude: lat,
        longitude: lng,
        resolution: 'Point sensor observation',
      });
      setOpenAqCache(cacheKey, errPayload);
      return errPayload;
    }

    const json = parseResult.data;
    const results: any[] = Array.isArray(json?.results) ? json.results : [];

    // Sort candidate stations: prefer ones with sensors, then fresh (<=48h), then closest distance, then freshest UTC timestamp
    const nowMs = Date.now();
    const ranked = results
      .map((r) => {
        const sLat = typeof r?.coordinates?.latitude === 'number' ? r.coordinates.latitude : null;
        const sLng = typeof r?.coordinates?.longitude === 'number' ? r.coordinates.longitude : null;
        const dist =
          typeof r?.distance === 'number' && Number.isFinite(r.distance)
            ? r.distance / 1000
            : sLat !== null && sLng !== null
            ? calculateHaversineDistanceKm(lat, lng, sLat, sLng)
            : Number.POSITIVE_INFINITY;
        const hasSensors = Array.isArray(r?.sensors) && r.sensors.length > 0;
        const lastUtcMs = parseUtcEpochMs(r?.datetimeLast?.utc);
        const isFresh =
          lastUtcMs !== null &&
          nowMs - lastUtcMs >= -60 * 60 * 1000 &&
          nowMs - lastUtcMs <= OPENAQ_STALE_MAX_AGE_MS;
        return { station: r, distKm: dist, hasSensors, lastUtcMs: lastUtcMs ?? 0, isFresh };
      })
      .sort((a, b) => {
        if (a.hasSensors !== b.hasSensors) return a.hasSensors ? -1 : 1;
        if (a.isFresh !== b.isFresh) return a.isFresh ? -1 : 1;
        if (Math.abs(a.distKm - b.distKm) > 0.5) return a.distKm - b.distKm;
        return b.lastUtcMs - a.lastUtcMs;
      });

    const chosen = ranked[0];
    const firstResult = chosen?.station;

    if (!firstResult) {
      const errPayload = createUnavailablePayload<OpenAqRawData>({
        provider: 'OpenAQ',
        providerId: 'openaq',
        sourceUrl: endpoint,
        model: 'CPCB / SAFAR In-Situ Stations (OpenAQ v3)',
        availability: 'NOT_AVAILABLE',
        httpStatus: 200,
        responseTimeMs,
        dataType: 'NOT_AVAILABLE',
        sourceRole: 'DERIVED_ENVIRONMENTAL',
        errorMessage: 'No active monitoring stations within search radius',
        latitude: lat,
        longitude: lng,
        resolution: 'Point sensor observation',
      });
      setOpenAqCache(cacheKey, errPayload);
      return errPayload;
    }

    const sensorLat = typeof firstResult.coordinates?.latitude === 'number' ? firstResult.coordinates.latitude : lat;
    const sensorLng = typeof firstResult.coordinates?.longitude === 'number' ? firstResult.coordinates.longitude : lng;
    const distKm = calculateHaversineDistanceKm(lat, lng, sensorLat, sensorLng);
    const locationId = firstResult.id;

    // Build sensorId -> parameter metadata map from the location record
    const sensorParamMap = new Map<number, { name: string; units: string }>();
    for (const s of firstResult.sensors || []) {
      if (s?.id !== undefined && s?.parameter?.name) {
        sensorParamMap.set(Number(s.id), {
          name: String(s.parameter.name).toLowerCase(),
          units: String(s.parameter.units || ''),
        });
      }
    }

    // SECOND CALL: fetch the actual latest measurements for this location
    let measurements: OpenAqMeasurement[] = [];
    let observedAtMs: number | null = parseUtcEpochMs(firstResult.datetimeLast?.utc);
    let observedAt: string | null = observedAtMs !== null ? new Date(observedAtMs).toISOString() : null;
    let latestFetchWarning: string | null = null;

    if (locationId !== undefined) {
      try {
        const latestRes = await fetch(`https://api.openaq.org/v3/locations/${locationId}/latest?limit=100`, {
          headers: apiKey ? { 'X-API-Key': apiKey } : {},
          signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
        });
        if (latestRes.ok) {
          const latestJson: any = await latestRes.json();
          const latestRows: any[] = Array.isArray(latestJson?.results) ? latestJson.results : [];
          for (const row of latestRows) {
            const meta = sensorParamMap.get(Number(row?.sensorsId));
            if (!meta) continue;
            const v = typeof row?.value === 'number' ? row.value : parseFloat(row?.value);
            if (v === null || v === undefined || isNaN(v)) continue;
            // Strictly prefer UTC timestamp and compare via epoch ms (never mix utc/local strings)
            const utcMs = parseUtcEpochMs(row?.datetime?.utc);
            const normalizedTs = utcMs !== null ? new Date(utcMs).toISOString() : '';
            measurements.push({
              parameter: meta.name,
              value: v,
              unit: meta.units,
              lastUpdated: normalizedTs,
            });
            if (utcMs !== null && (observedAtMs === null || utcMs > observedAtMs)) {
              observedAtMs = utcMs;
              observedAt = normalizedTs;
            }
          }
        } else {
          latestFetchWarning = `OpenAQ /latest returned HTTP ${latestRes.status}`;
          console.warn(`[OpenAQ] ${latestFetchWarning} for location ${locationId}`);
        }
      } catch (err: any) {
        latestFetchWarning = `OpenAQ /latest request failed: ${err?.message || 'unknown error'}`;
        console.warn(`[OpenAQ] ${latestFetchWarning} for location ${locationId}`);
      }
    }

    const obsAgeMs = observedAtMs !== null ? Date.now() - observedAtMs : null;
    const isFreshObs =
      obsAgeMs !== null &&
      obsAgeMs >= -60 * 60 * 1000 &&
      obsAgeMs <= OPENAQ_STALE_MAX_AGE_MS;

    // Never surface stale (>48h) or undated readings as LIVE current air quality
    const activeMeasurements = isFreshObs ? measurements : [];
    const pick = (name: string): number | null => {
      const m = activeMeasurements.find((x) => x.parameter === name);
      return m && typeof m.value === 'number' && !isNaN(m.value) ? m.value : null;
    };

    const pm25 = pick('pm25');
    const pm10 = pick('pm10');
    const o3 = pick('o3');
    const no2 = pick('no2');
    const so2 = pick('so2');
    const co = pick('co');

    const staleWarning = !isFreshObs
      ? observedAt
        ? `Nearest OpenAQ station reading is stale (last updated ${observedAt.slice(0, 10)}, ${Math.max(0, Math.round((obsAgeMs ?? 0) / 3600000))}h old; >48h threshold)`
        : 'Nearest OpenAQ station missing observation timestamp'
      : null;

    const rawData: OpenAqRawData = {
      locationId: locationId !== undefined ? locationId : 'unknown',
      locationName: firstResult.name || 'Unnamed monitoring station',
      city: firstResult.locality || firstResult.city || null,
      country: firstResult.country?.code || null,
      reportingProvider: firstResult.provider?.name || null,
      timezone: firstResult.timezone || null,
      coordinates: { latitude: sensorLat, longitude: sensorLng },
      measurements: activeMeasurements,
      pm25,
      pm10,
      o3,
      no2,
      so2,
      co,
      // CPCB_DERIVED_FROM_PM25: India CPCB 24h PM2.5 breakpoint sub-index applied to latest reading (DERIVED, not published AQI)
      aqiEstimated: estimateCpcbAqiFromPm25(pm25),
      observedAt,
      stationDistanceKm: distKm,
      dataSemantics: 'AIR_QUALITY_SURFACE_MEASUREMENT',
    };

    const availability: DataAvailabilityStatus = activeMeasurements.length > 0 ? 'LIVE' : 'DEGRADED';
    const errorMessage = staleWarning
      ? latestFetchWarning
        ? `${staleWarning}; ${latestFetchWarning}`
        : staleWarning
      : measurements.length > 0
      ? latestFetchWarning
      : latestFetchWarning || 'Station found but no recent measurements returned';

    const payload: RawProviderPayload<OpenAqRawData> = {
      provider: 'OpenAQ',
      providerId: 'openaq',
      sourceUrl: endpoint,
      model: firstResult.provider?.name
        ? `OpenAQ v3 — ${firstResult.provider.name} station (AQI: CPCB_DERIVED_FROM_PM25)`
        : 'OpenAQ v3 In-Situ Stations (AQI: CPCB_DERIVED_FROM_PM25)',
      run: null,
      issuedAt: observedAt,
      validTime: observedAt,
      forecastLeadHours: 0,
      resolution: 'Point sensor observation',
      latitude: lat,
      longitude: lng,
      sourceLatitude: sensorLat,
      sourceLongitude: sensorLng,
      spatialMethod: 'STATION',
      spatialDistanceKm: distKm,
      retrievedAt: new Date().toISOString(),
      httpStatus: 200,
      responseTimeMs,
      dataType: 'OBSERVED',
      sourceRole: 'DERIVED_ENVIRONMENTAL',
      availability,
      isFallback: false,
      errorMessage,
      rawData,
    };

    setOpenAqCache(cacheKey, payload);
    return payload;
  } catch (err: any) {
    const responseTimeMs = Date.now() - startTime;
    const avail: DataAvailabilityStatus = err.name === 'AbortError' ? 'TIMEOUT' : 'NOT_AVAILABLE';

    const errPayload = createUnavailablePayload<OpenAqRawData>({
      provider: 'OpenAQ',
      providerId: 'openaq',
      sourceUrl: endpoint,
      model: 'CPCB / SAFAR In-Situ Stations (OpenAQ v3)',
      availability: avail,
      httpStatus: 0,
      responseTimeMs,
      dataType: 'NOT_AVAILABLE',
      sourceRole: 'DERIVED_ENVIRONMENTAL',
      errorMessage: err.message || 'OpenAQ connection failure',
      latitude: lat,
      longitude: lng,
      resolution: 'Point sensor observation',
    });
    setOpenAqCache(cacheKey, errPayload);
    return errPayload;
  }
}
