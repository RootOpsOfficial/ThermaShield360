import { RawProviderPayload } from '../types.js';
import { ImdRawData } from './imdTypes.js';
import { createUnavailablePayload, getProviderFetchInterceptor } from '../clientUtils.js';

/**
 * IMD (India Meteorological Department) provider — DISABLED until authorized access exists.
 *
 * Status: NOT_AVAILABLE. The official IMD API (api.imd.gov.in) requires a registered key bound to an
 * approved server IP; registration is postponed. The previous implementation probed an undocumented
 * "mausam.imd.gov.in/api/district_forecast.php" URL, stamped observedAt = now, and hardcoded ENSO/IOD
 * strings — none of that was verified IMD behaviour, so it was removed.
 *
 * This client makes NO network request and can never return VERIFIED/LIVE data. When IMD access is
 * authorized, implement it against the official API reference and real response samples, read the key
 * from a server-only environment variable (never a VITE_ variable), and keep the observation time
 * supplied by IMD rather than the retrieval time.
 */
export async function fetchImdRaw(
  lat: number,
  lng: number
): Promise<RawProviderPayload<ImdRawData>> {
  // Test override interceptor (failure/recovery simulation in automated tests)
  const interceptor = getProviderFetchInterceptor();
  if (interceptor) {
    const intercepted = await interceptor('imd', lat, lng);
    if (intercepted) return intercepted as RawProviderPayload<ImdRawData>;
  }

  return createUnavailablePayload({
    provider: 'IMD',
    providerId: 'imd',
    sourceUrl: 'https://api.imd.gov.in/',
    model: 'IMD API — not integrated (authorization pending)',
    availability: 'NOT_AVAILABLE',
    httpStatus: 0,
    responseTimeMs: 0,
    dataType: 'NOT_AVAILABLE',
    sourceRole: 'OBSERVATION',
    errorMessage: 'IMD integration is disabled: official API access (key + registered server IP) has not been authorized.',
    latitude: lat,
    longitude: lng,
    sourceLatitude: null,
    sourceLongitude: null,
    spatialMethod: 'STATION',
    spatialDistanceKm: null,
    resolution: 'Not integrated',
  });
}
