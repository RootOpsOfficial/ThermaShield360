import { RawProviderPayload } from '../../types.js';
import { NoaaGefsRawData, GefsMemberData, GefsDailyTmax } from './gefsTypes.js';
import { calculateHaversineDistanceKm } from '../../../normalization/unitConverter.js';
import { DataAvailabilityStatus } from '../../../normalization/thermaShieldRecord.js';
import {
  categorizeHttpStatus,
  safeParseJson,
  createUnavailablePayload,
  getProviderFetchInterceptor,
  PROVIDER_REQUEST_TIMEOUT_MS,
} from '../../clientUtils.js';
import {
  fetchWithSingleFlightAndCache,
  isOpenMeteoInCooldown,
  setOpenMeteoCooldown,
  getStaleCache,
} from '../../openMeteoLimiter.js';

export async function fetchNoaaGefsRaw(
  lat: number,
  lng: number,
  force = false
): Promise<RawProviderPayload<NoaaGefsRawData>> {
  // Test override interceptor for testing failures and automated recovery
  const interceptor = getProviderFetchInterceptor();
  if (interceptor) {
    const intercepted = await interceptor('noaaGefs', lat, lng);
    if (intercepted) return intercepted as RawProviderPayload<NoaaGefsRawData>;
  }

  // NOAA GEFS 0.5° 30-member global ensemble
  const endpoint = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lng}&models=gfs05&hourly=temperature_2m&daily=temperature_2m_max&forecast_days=14&timezone=auto`;
  const cacheKey = `noaaGefs:${lat.toFixed(2)},${lng.toFixed(2)}`;

  const gridLat = Math.round(lat * 2) / 2; // 0.5° grid
  const gridLng = Math.round(lng * 2) / 2;
  const distKm = calculateHaversineDistanceKm(lat, lng, gridLat, gridLng);

  // If in rate-limit backoff cooldown, return stale cache if available or RATE_LIMITED without hammering upstream
  if (!force && isOpenMeteoInCooldown()) {
    const stale = getStaleCache<RawProviderPayload<NoaaGefsRawData>>(cacheKey);
    if (stale) return stale;
    return createUnavailablePayload({
      provider: 'NOAA GEFS',
      providerId: 'noaaGefs',
      sourceUrl: endpoint,
      model: 'GEFS-30',
      availability: 'RATE_LIMITED',
      httpStatus: 429,
      responseTimeMs: 0,
      dataType: 'NOT_AVAILABLE',
      sourceRole: 'ENSEMBLE',
      errorMessage: 'Open-Meteo domain in rate-limit backoff cooldown',
      latitude: lat,
      longitude: lng,
      sourceLatitude: gridLat,
      sourceLongitude: gridLng,
      spatialMethod: 'NEAREST',
      spatialDistanceKm: distKm,
      resolution: '0.5 deg (~55km)',
    });
  }

  return fetchWithSingleFlightAndCache<RawProviderPayload<NoaaGefsRawData>>(
    cacheKey,
    180_000, // 3 minutes TTL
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
          const stale = getStaleCache<RawProviderPayload<NoaaGefsRawData>>(cacheKey);
          if (stale) return stale;
        }

        if (!response.ok) {
          const avail = categorizeHttpStatus(response.status);
          return createUnavailablePayload({
            provider: 'NOAA GEFS',
            providerId: 'noaaGefs',
            sourceUrl: endpoint,
            model: 'GEFS-30',
            availability: avail,
            httpStatus: response.status,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'ENSEMBLE',
            errorMessage: `NOAA GEFS ensemble API HTTP ${response.status}`,
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'NEAREST',
            spatialDistanceKm: distKm,
            resolution: '0.5 deg (~55km)',
          });
        }

        const parseResult = await safeParseJson<any>(response);
        if (!parseResult.ok) {
          return createUnavailablePayload({
            provider: 'NOAA GEFS',
            providerId: 'noaaGefs',
            sourceUrl: endpoint,
            model: 'GEFS-30',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'ENSEMBLE',
            errorMessage: parseResult.error,
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'NEAREST',
            spatialDistanceKm: distKm,
            resolution: '0.5 deg (~55km)',
          });
        }

        const json = parseResult.data;
        if (json.error) {
          return createUnavailablePayload({
            provider: 'NOAA GEFS',
            providerId: 'noaaGefs',
            sourceUrl: endpoint,
            model: 'GEFS-30',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'ENSEMBLE',
            errorMessage: json.reason || 'GEFS API returned error',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'NEAREST',
            spatialDistanceKm: distKm,
            resolution: '0.5 deg (~55km)',
          });
        }

        const hourly = json.hourly || {};
        const daily = json.daily || {};
        const utcOffsetSec = typeof json.utc_offset_seconds === 'number' ? json.utc_offset_seconds : null;
        if (utcOffsetSec === null || !Array.isArray(hourly.time)) {
          return createUnavailablePayload({
            provider: 'NOAA GEFS',
            providerId: 'noaaGefs',
            sourceUrl: endpoint,
            model: 'GEFS-30',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'ENSEMBLE',
            errorMessage: 'GEFS payload missing utc_offset_seconds or hourly.time',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'NEAREST',
            spatialDistanceKm: distKm,
            resolution: '0.5 deg (~55km)',
          });
        }

        // "Now" in the grid cell's own timezone (the previous code indexed by the SERVER's local hour,
        // which is UTC on Render and therefore the wrong hour for India).
        const nowLocalIso = new Date(Date.now() + utcOffsetSec * 1000).toISOString();
        const nowLocalHourKey = nowLocalIso.slice(0, 13); // YYYY-MM-DDTHH
        const currentHourIndex = (hourly.time as string[]).findIndex((t) => typeof t === 'string' && t.startsWith(nowLocalHourKey));
        const todayLocal = nowLocalIso.slice(0, 10);
        const validTime = currentHourIndex >= 0 ? new Date(Date.parse(hourly.time[currentHourIndex] + 'Z') - utcOffsetSec * 1000).toISOString() : null;
        // Open-Meteo's ensemble API does not expose the model run time; it is left empty rather than guessed.
        const runTime = '';

        // Daily maximum temperature per member (real ensemble members, not a threshold on one hour)
        const tmaxKeys = Object.keys(daily).filter((k) => k === 'temperature_2m_max' || k.startsWith('temperature_2m_max_member'));
        const dailyDates: string[] = Array.isArray(daily.time) ? daily.time : [];
        const dailyTmax: GefsDailyTmax[] = [];
        dailyDates.forEach((date, di) => {
          const vals: number[] = [];
          for (const k of tmaxKeys) {
            const v = daily[k]?.[di];
            if (typeof v === 'number' && Number.isFinite(v)) vals.push(Math.round(v * 10) / 10);
          }
          if (vals.length < 5) return; // too few members for a meaningful distribution
          vals.sort((a, b) => a - b);
          const n = vals.length;
          const mean = vals.reduce((a, b) => a + b, 0) / n;
          const sd = n > 1 ? Math.sqrt(vals.reduce((acc, t) => acc + (t - mean) ** 2, 0) / (n - 1)) : null;
          const q = (f: number) => vals[Math.min(n - 1, Math.floor(n * f))];
          dailyTmax.push({
            date,
            leadDays: Math.round((Date.parse(date) - Date.parse(todayLocal)) / 86_400_000),
            memberCount: n,
            memberTmaxC: vals,
            meanC: Math.round(mean * 10) / 10,
            spreadC: sd === null ? null : Math.round(sd * 10) / 10,
            p10C: q(0.1),
            p50C: q(0.5),
            p90C: q(0.9),
            minC: vals[0],
            maxC: vals[n - 1],
          });
        });

        // Extract members at the current local hour (near-term consensus temperature only)
        const memberKeys = Object.keys(hourly).filter((k) => k.startsWith('temperature_2m_member'));
        const members: GefsMemberData[] = [];
        const memberTemps: number[] = [];

        if (currentHourIndex >= 0 && validTime) {
          memberKeys.forEach((key) => {
            const val = hourly[key]?.[currentHourIndex];
            if (typeof val === 'number' && !isNaN(val) && isFinite(val)) {
              const rounded = Math.round(val * 10) / 10;
              memberTemps.push(rounded);
              members.push({
                memberId: key.replace('temperature_2m_', ''),
                runTime,
                validTime,
                variable: 'temperature_2m',
                value: rounded,
                source: 'NOAA GEFS',
                model: 'GEFS-0.5',
              });
            }
          });
        }

        // Fail-safe validation: GEFS must return members to be LIVE
        if (members.length === 0 && dailyTmax.length === 0) {
          return createUnavailablePayload({
            provider: 'NOAA GEFS',
            providerId: 'noaaGefs',
            sourceUrl: endpoint,
            model: 'GEFS-30',
            availability: 'INVALID_RESPONSE',
            httpStatus: 200,
            responseTimeMs,
            dataType: 'NOT_AVAILABLE',
            sourceRole: 'ENSEMBLE',
            errorMessage: 'GEFS payload missing ensemble member series',
            latitude: lat,
            longitude: lng,
            sourceLatitude: gridLat,
            sourceLongitude: gridLng,
            spatialMethod: 'NEAREST',
            spatialDistanceKm: distKm,
            resolution: '0.5 deg (~55km)',
          });
        }

        // Ensemble metrics derived strictly from actual members at the current local hour (null if none)
        memberTemps.sort((a, b) => a - b);
        const n = memberTemps.length;
        const meanTemp = n ? Math.round((memberTemps.reduce((a, b) => a + b, 0) / n) * 10) / 10 : null;
        const ensembleSpread =
          n > 1 && meanTemp !== null
            ? Math.round(Math.sqrt(memberTemps.reduce((acc, t) => acc + Math.pow(t - meanTemp, 2), 0) / (n - 1)) * 10) / 10
            : null;
        const pick = (f: number) => (n ? memberTemps[Math.min(n - 1, Math.floor(n * f))] : null);
        const minTemp = n ? memberTemps[0] : null;
        const maxTemp = n ? memberTemps[n - 1] : null;
        const p10 = pick(0.1);
        const p50 = pick(0.5);
        const p90 = pick(0.9);

        const rawData: NoaaGefsRawData = {
          model: 'GEFS-Global-Ensemble',
          ensembleMemberCount: n || (dailyTmax[0]?.memberCount ?? 0),
          run: runTime,
          issuedAt: runTime,
          validTime: validTime as string,
          leadHours: 0,
          latitude: gridLat,
          longitude: gridLng,
          ensembleMeanTempC: meanTemp,
          ensembleSpreadDegC: ensembleSpread,
          ensembleP10TempC: p10,
          ensembleP50TempC: p50,
          ensembleP90TempC: p90,
          ensembleMaxTempC: maxTemp,
          ensembleMinTempC: minTemp,
          heatwaveExceedanceProbabilityPct: null,
          dailyTmax,
          relativeHumidityMeanPct: null,
          windSpeedMeanMs: null,
          members,
          sourceUrl: endpoint,
        };

        return {
          provider: 'NOAA GEFS',
          providerId: 'noaaGefs',
          sourceUrl: endpoint,
          model: 'GEFS-30',
          run: runTime,
          issuedAt: runTime,
          validTime: validTime as string,
          forecastLeadHours: 0,
          resolution: '0.5 deg (~55km)',
          latitude: lat,
          longitude: lng,
          sourceLatitude: gridLat,
          sourceLongitude: gridLng,
          spatialMethod: 'NEAREST',
          spatialDistanceKm: distKm,
          retrievedAt: new Date().toISOString(),
          httpStatus: 200,
          responseTimeMs,
          dataType: 'ENSEMBLE',
          sourceRole: 'ENSEMBLE',
          availability: 'LIVE',
          isFallback: false,
          errorMessage: null,
          rawData,
        };
      } catch (err: any) {
        const responseTimeMs = Date.now() - startTime;
        const avail: DataAvailabilityStatus = err.name === 'AbortError' ? 'TIMEOUT' : 'NOT_AVAILABLE';

        return createUnavailablePayload({
          provider: 'NOAA GEFS',
          providerId: 'noaaGefs',
          sourceUrl: endpoint,
          model: 'GEFS-30',
          availability: avail,
          httpStatus: 0,
          responseTimeMs,
          dataType: 'NOT_AVAILABLE',
          sourceRole: 'ENSEMBLE',
          errorMessage: err.message || 'Connection failure',
          latitude: lat,
          longitude: lng,
          sourceLatitude: gridLat,
          sourceLongitude: gridLng,
          spatialMethod: 'NEAREST',
          spatialDistanceKm: distKm,
          resolution: '0.5 deg (~55km)',
        });
      }
    },
    force
  );
}
