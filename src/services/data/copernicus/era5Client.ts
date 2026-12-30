import { RawProviderPayload } from '../types.js';
import { CopernicusEra5RawData } from './copernicusTypes.js';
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
} from '../openMeteoLimiter.js';

const ERA5_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour — T-7d daily reanalysis changes once per day

export async function fetchCopernicusEra5Raw(
  lat: number,
  lng: number,
  force = false
): Promise<RawProviderPayload<CopernicusEra5RawData>> {
  // Test override interceptor for testing failures and automated recovery
  const interceptor = getProviderFetchInterceptor();
  if (interceptor) {
    const intercepted = await interceptor('copernicusEra5', lat, lng);
    if (intercepted) return intercepted as RawProviderPayload<CopernicusEra5RawData>;
  }

  // Recent single-day ERA5 reanalysis sample (T-7d lag via Open-Meteo archive proxy).
  // NOTE: This is NOT a 1991-2020 30-year WMO climatological normal and must never be labeled as one.
  const targetDate = new Date();
  targetDate.setUTCDate(targetDate.getUTCDate() - 7); // ERA5 reanalysis lag ~5-7 days
  const yyyyMmDd = targetDate.toISOString().slice(0, 10);
  const endpoint = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&start_date=${yyyyMmDd}&end_date=${yyyyMmDd}&hourly=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,shortwave_radiation&models=era5`;
  const modelLabel = 'ERA5-Daily-T-7d (Open-Meteo archive proxy)';
  const referencePeriodLabel = 'ERA5 recent daily mean (T-7d via Open-Meteo archive proxy)';
  const cacheKey = `copernicusEra5:${lat.toFixed(2)},${lng.toFixed(2)}:${yyyyMmDd}`;

  const gridLat = Math.round(lat * 4) / 4;
  const gridLng = Math.round(lng * 4) / 4;
  const distKm = calculateHaversineDistanceKm(lat, lng, gridLat, gridLng);

  // Respect shared Open-Meteo domain rate-limit cooldown
  if (!force && isOpenMeteoInCooldown()) {
    const stale = getStaleCache<RawProviderPayload<CopernicusEra5RawData>>(cacheKey);
    if (stale) return stale;
    return createUnavailablePayload({
      provider: 'Copernicus ERA5',
      providerId: 'copernicusEra5',
      sourceUrl: endpoint,
      model: modelLabel,
      availability: 'RATE_LIMITED',
      httpStatus: 429,
      responseTimeMs: 0,
      dataType: 'NOT_AVAILABLE',
      sourceRole: 'REANALYSIS',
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

  return fetchWithSingleFlightAndCache<RawProviderPayload<CopernicusEra5RawData>>(
    cacheKey,
    ERA5_CACHE_TTL_MS,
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
          const stale = getStaleCache<RawProviderPayload<CopernicusEra5RawData>>(cacheKey);
          if (stale) return stale;
        }

        if (!response.ok) {
          const avail = categorizeHttpStatus(response.status);
          return createUnavailablePayload({
            provider: 'Copernicus ERA5',
            providerId: 'copernicusEra5',
            sourceUrl: endpoint,
            model: modelLabel,
            availability: avail,
            httpStatus: response.status,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'REANALYSIS',
            errorMessage: `Open-Meteo ERA5 archive proxy HTTP ${response.status}`,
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
            provider: 'Copernicus ERA5',
            providerId: 'copernicusEra5',
            sourceUrl: endpoint,
            model: modelLabel,
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'REANALYSIS',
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
            provider: 'Copernicus ERA5',
            providerId: 'copernicusEra5',
            sourceUrl: endpoint,
            model: modelLabel,
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'REANALYSIS',
            errorMessage: json.reason || 'ERA5 archive proxy returned error',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const hourly = json.hourly || {};
        const temps: number[] = (hourly.temperature_2m || []).filter((t: any) => typeof t === 'number');

        if (temps.length === 0) {
          return createUnavailablePayload({
            provider: 'Copernicus ERA5',
            providerId: 'copernicusEra5',
            sourceUrl: endpoint,
            model: modelLabel,
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'REANALYSIS',
            errorMessage: 'Payload contains zero valid hourly reanalysis temperatures',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'BILINEAR',
            spatialDistanceKm: distKm,
            resolution: '0.25 deg (~28km)',
          });
        }

        const rhs: number[] = (hourly.relative_humidity_2m || []).filter((r: any) => typeof r === 'number');
        const wsList: number[] = (hourly.wind_speed_10m || []).filter((w: any) => typeof w === 'number');
        const spList: number[] = (hourly.surface_pressure || []).filter((p: any) => typeof p === 'number');
        const solRaw = hourly.shortwave_radiation || hourly.direct_normal_irradiance || [];
        const solList: number[] = solRaw.filter((s: any) => typeof s === 'number');

        const meanTemp = Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 10) / 10;
        const maxTemp = Math.round(Math.max(...temps) * 10) / 10;
        const minTemp = Math.round(Math.min(...temps) * 10) / 10;
        const meanRh = rhs.length > 0 ? Math.round(rhs.reduce((a, b) => a + b, 0) / rhs.length) : null;
        const meanWs = wsList.length > 0 ? Math.round((wsList.reduce((a, b) => a + b, 0) / wsList.length / 3.6) * 10) / 10 : null; // km/h to m/s
        const meanSp = spList.length > 0 ? Math.round((spList.reduce((a, b) => a + b, 0) / spList.length) * 10) / 10 : null;
        const meanSolar = solList.length > 0 ? Math.round(solList.reduce((a, b) => a + b, 0) / solList.length) : null;

        const isDegraded = meanRh === null || meanWs === null || meanSp === null;
        const availability: DataAvailabilityStatus = isDegraded ? 'DEGRADED' : 'LIVE';

        const rawData: CopernicusEra5RawData = {
          dataset: 'reanalysis-era5-single-levels',
          productType: 'reanalysis',
          grid: '0.25 x 0.25 deg (~28km)',
          latitude: gridLat,
          longitude: gridLng,
          referencePeriod: referencePeriodLabel,
          baselineMeanTempC: meanTemp,
          baselineMaxTempC: maxTemp,
          baselineMinTempC: minTemp,
          baselineRelativeHumidityPct: meanRh ?? (null as any),
          baselineWindSpeedMs: meanWs ?? (null as any),
          surfacePressureHpa: meanSp ?? (null as any),
          solarRadiationWm2: meanSolar ?? (null as any),
          reanalysisRunDate: `${yyyyMmDd}T00:00:00Z`,
          sourceUrl: endpoint,
        };

        return {
          provider: 'Copernicus ERA5',
          providerId: 'copernicusEra5',
          sourceUrl: endpoint,
          model: modelLabel,
          run: `${yyyyMmDd}T00:00:00Z`,
          issuedAt: `${yyyyMmDd}T00:00:00Z`,
          validTime: `${yyyyMmDd}T12:00:00Z`,
          forecastLeadHours: 0,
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
          dataType: 'REANALYSIS',
          sourceRole: 'REANALYSIS',
          availability,
          isFallback: false,
          errorMessage: isDegraded ? 'ERA5 T-7d daily sample has partial secondary variable coverage' : null,
          rawData,
        };
      } catch (err: any) {
        const responseTimeMs = Date.now() - startTime;
        const avail: DataAvailabilityStatus = err.name === 'AbortError' ? 'TIMEOUT' : 'NOT_AVAILABLE';

        return createUnavailablePayload({
          provider: 'Copernicus ERA5',
          providerId: 'copernicusEra5',
          sourceUrl: endpoint,
          model: modelLabel,
          availability: avail,
          httpStatus: 0,
          responseTimeMs,
          dataType: 'NOT_AVAILABLE',
          sourceRole: 'REANALYSIS',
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
