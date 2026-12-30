import { RawProviderPayload } from '../types.js';
import { EcmwfRawData } from './ecmwfTypes.js';
import { calculateHaversineDistanceKm } from '../../normalization/unitConverter.js';
import { DataAvailabilityStatus } from '../../normalization/thermaShieldRecord.js';
import {
  categorizeHttpStatus,
  safeParseJson,
  createUnavailablePayload,
  getProviderFetchInterceptor,
  PROVIDER_REQUEST_TIMEOUT_MS,
} from '../clientUtils.js';
import {
  fetchWithSingleFlightAndCache,
  isOpenMeteoInCooldown,
  setOpenMeteoCooldown,
  getStaleCache,
  findCurrentLocalHourIndex,
  parseLocalWallTimeToUtcIso,
} from '../openMeteoLimiter.js';

export async function fetchEcmwfRaw(
  lat: number,
  lng: number,
  force = false
): Promise<RawProviderPayload<EcmwfRawData>> {
  // Test override interceptor for testing failures and automated recovery
  const interceptor = getProviderFetchInterceptor();
  if (interceptor) {
    const intercepted = await interceptor('ecmwf', lat, lng);
    if (intercepted) return intercepted as RawProviderPayload<EcmwfRawData>;
  }

  // ECMWF IFS 0.25° deterministic forecast proxied via Open-Meteo (NOT direct S3/51-member ensemble)
  // Request Global Horizontal Irradiance (shortwave_radiation, W/m²)
  const endpoint = `https://api.open-meteo.com/v1/ecmwf?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,dew_point_2m,shortwave_radiation&forecast_days=7&timezone=auto`;
  const cacheKey = `ecmwf:${lat.toFixed(3)},${lng.toFixed(3)}`;

  // 0.25° ECMWF IFS grid center
  const gridLat = Math.round(lat * 4) / 4;
  const gridLng = Math.round(lng * 4) / 4;
  const distKm = calculateHaversineDistanceKm(lat, lng, gridLat, gridLng);

  // If in rate-limit backoff cooldown, return stale cache if available or RATE_LIMITED without hammering upstream
  if (!force && isOpenMeteoInCooldown()) {
    const stale = getStaleCache<RawProviderPayload<EcmwfRawData>>(cacheKey);
    if (stale) return stale;
    return createUnavailablePayload({
      provider: 'ECMWF IFS',
      providerId: 'ecmwf',
      sourceUrl: endpoint,
      model: 'IFS-0.25',
      availability: 'RATE_LIMITED',
      httpStatus: 429,
      responseTimeMs: 0,
      dataType: 'NOT_AVAILABLE',
      sourceRole: 'OPERATIONAL_FORECAST',
      errorMessage: 'Open-Meteo domain in rate-limit backoff cooldown',
      latitude: lat,
      longitude: lng,
      sourceLatitude: gridLat,
      sourceLongitude: gridLng,
      spatialMethod: 'BILINEAR',
      spatialDistanceKm: distKm,
      resolution: '0.25 deg (~28km)',
    });
  }

  return fetchWithSingleFlightAndCache<RawProviderPayload<EcmwfRawData>>(
    cacheKey,
    120_000, // 2 minutes TTL
    async () => {
      const startTime = Date.now();
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), PROVIDER_REQUEST_TIMEOUT_MS);

        const response = await fetch(endpoint, { signal: controller.signal });
        clearTimeout(timeout);
        const responseTimeMs = Date.now() - startTime;

        if (response.status === 429) {
          const retryHeader = response.headers.get('retry-after');
          const backoff = retryHeader ? Math.min(60, parseInt(retryHeader, 10) || 25) : 25;
          setOpenMeteoCooldown(backoff);
          const stale = getStaleCache<RawProviderPayload<EcmwfRawData>>(cacheKey);
          if (stale) return stale;
        }

        if (!response.ok) {
          const avail = categorizeHttpStatus(response.status);
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25',
            availability: avail,
            httpStatus: response.status,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: `ECMWF Open Data gateway HTTP ${response.status}: ${response.statusText}`,
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const parseResult = await safeParseJson<any>(response);
        if (!parseResult.ok) {
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: parseResult.error,
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const json = parseResult.data;
        if (json.error) {
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: json.reason || 'ECMWF API returned error',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const utcOffsetSec = typeof json.utc_offset_seconds === 'number' ? json.utc_offset_seconds : null;
        if (utcOffsetSec === null || !Array.isArray(json.hourly?.time)) {
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25 (Open-Meteo proxy)',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: 'ECMWF payload missing utc_offset_seconds or hourly.time',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        // Index using the grid cell's own local hour, NOT the server's local hour (UTC on Render)
        const currentHourIndex = findCurrentLocalHourIndex(json.hourly.time, utcOffsetSec);
        if (currentHourIndex < 0) {
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25 (Open-Meteo proxy)',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: 'Current local hour not found in ECMWF hourly forecast array',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const temp = json.hourly?.temperature_2m?.[currentHourIndex];

        // A LIVE provider must return a valid, parseable payload containing the requested variable
        if (typeof temp !== 'number' || isNaN(temp)) {
          return createUnavailablePayload({
            provider: 'ECMWF IFS',
            providerId: 'ecmwf',
            sourceUrl: endpoint,
            model: 'IFS-0.25 (Open-Meteo proxy)',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'OPERATIONAL_FORECAST',
            errorMessage: 'Payload missing valid hourly temperature_2m data',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const rh = json.hourly?.relative_humidity_2m?.[currentHourIndex];
        const dp = json.hourly?.dew_point_2m?.[currentHourIndex];
        const sp = json.hourly?.surface_pressure?.[currentHourIndex];
        const rawWs = json.hourly?.wind_speed_10m?.[currentHourIndex];
        const ws = typeof rawWs === 'number' ? rawWs / 3.6 : null; // km/h to m/s
        const rawSolar =
          json.hourly?.shortwave_radiation?.[currentHourIndex] ??
          json.hourly?.direct_normal_irradiance?.[currentHourIndex];
        const solar = typeof rawSolar === 'number' && !isNaN(rawSolar) ? Math.round(rawSolar) : null;

        const hasRh = typeof rh === 'number';
        const hasWs = typeof ws === 'number';
        const hasSp = typeof sp === 'number';
        const isDegraded = !hasRh || !hasWs || !hasSp;
        const availability: DataAvailabilityStatus = isDegraded ? 'DEGRADED' : 'LIVE';

        const now = new Date();
        // Open-Meteo ECMWF proxy does not expose exact model init cycle; record best-estimate 00z/12z window only if known
        const runHour = now.getUTCHours() >= 12 ? 12 : 0;
        const runTimestamp = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), runHour, 0, 0)).toISOString();
        const validTime =
          parseLocalWallTimeToUtcIso(json.hourly?.time?.[currentHourIndex], utcOffsetSec) ||
          now.toISOString();
        const leadHours = Math.max(0, Math.round((Date.parse(validTime) - Date.parse(runTimestamp)) / 3_600_000));

        const rawData: EcmwfRawData = {
          model: 'IFS',
          run: runTimestamp,
          gridResolution: '0.25 deg (~28km)',
          latitude: gridLat,
          longitude: gridLng,
          forecastLeadHours: leadHours,
          temperature_2m: Math.round(temp * 10) / 10,
          relative_humidity_2m: hasRh ? Math.round(rh) : (null as any),
          dew_point_2m: typeof dp === 'number' ? Math.round(dp * 10) / 10 : (null as any),
          surface_pressure_hpa: hasSp ? Math.round(sp * 10) / 10 : (null as any),
          wind_speed_10m_ms: hasWs ? Math.round(ws * 10) / 10 : (null as any),
          solar_radiation_wm2: solar,
          // Deterministic IFS via Open-Meteo gateway — NOT direct ECMWF S3 bucket or 51-member ensemble
          openDataBucketUrl: endpoint,
          hourlyForecast: {
            time: json.hourly?.time?.slice(0, 24) || [],
            temperature_2m: json.hourly?.temperature_2m?.slice(0, 24) || [],
            relative_humidity_2m: json.hourly?.relative_humidity_2m?.slice(0, 24) || [],
            wind_speed_10m: json.hourly?.wind_speed_10m?.slice(0, 24) || [],
          },
        };

        return {
          provider: 'ECMWF IFS',
          providerId: 'ecmwf',
          sourceUrl: endpoint,
          model: 'IFS-0.25 (Open-Meteo proxy)',
          run: runTimestamp,
          issuedAt: runTimestamp,
          validTime,
          forecastLeadHours: leadHours,
          resolution: '0.25 deg (~28km)',
          latitude: lat,
          longitude: lng,
          sourceLatitude: gridLat,
          sourceLongitude: gridLng,
          spatialMethod: 'BILINEAR',
          spatialDistanceKm: distKm,
          retrievedAt: new Date().toISOString(),
          httpStatus: 200,
          responseTimeMs,
          dataType: 'FORECAST',
          sourceRole: 'OPERATIONAL_FORECAST',
          availability,
          isFallback: false,
          errorMessage: isDegraded ? 'Payload has partial variable coverage' : null,
          rawData,
        };
      } catch (err: any) {
        const responseTimeMs = Date.now() - startTime;
        const avail: DataAvailabilityStatus = err.name === 'AbortError' ? 'TIMEOUT' : 'NOT_AVAILABLE';

        return createUnavailablePayload({
          provider: 'ECMWF IFS',
          providerId: 'ecmwf',
          sourceUrl: endpoint,
          model: 'IFS-0.25',
          availability: avail,
          httpStatus: 0,
          responseTimeMs,
          dataType: 'NOT_AVAILABLE',
          sourceRole: 'OPERATIONAL_FORECAST',
          errorMessage: err.message || 'Connection failure',
          latitude: lat,
          longitude: lng,
          sourceLatitude: gridLat,
          sourceLongitude: gridLng,
          spatialMethod: 'NEAREST',
          spatialDistanceKm: distKm,
          resolution: '0.25 deg (~28km)',
        });
      }
    },
    force
  );
}
