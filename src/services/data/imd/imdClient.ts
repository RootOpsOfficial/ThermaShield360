import { RawProviderPayload } from '../types.js';
import { ImdRawData } from './imdTypes.js';
import { createUnavailablePayload, getProviderFetchInterceptor } from '../clientUtils.js';

/**
 * IMD (India Meteorological Department) provider — DISABLED until authorized access exists.
 *
 * Status: NOT_AVAILABLE. The official IMD API Management Platform
 * (`https://api.imd.gov.in/public/index.php`) requires account registration, an API key
 * (DEV/PROD), a JWT Bearer token, and a whitelisted static public IPv4 address.
 * Direct programmatic access from Render Free tier is blocked because Render Free shares
 * outbound egress IPs and provides no static IPv4.
 *
 * For official public heatwave bulletins without IP whitelisting, use the separate NDMA
 * SACHET CAP v1.2 client (`src/services/data/sachet/sachetCapClient.ts`), which preserves
 * originating IMD/SDMA sender attribution and reports explicit honest statuses.
 *
 * This client makes NO network request and can never return VERIFIED/LIVE data. When IMD
 * access is authorized, implement against the official `api.imd.gov.in/api/v1/*` reference
 * and real response samples, keep all credentials in server-only env vars (never `VITE_*`),
 * and preserve the IMD-supplied observation timestamp and timezone rather than retrieval time.
 */
export const IMD_API_PORTAL_URL = 'https://api.imd.gov.in/public/index.php';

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
    sourceUrl: IMD_API_PORTAL_URL,
    model: 'IMD API — not integrated (authorization + static IPv4 pending)',
    availability: 'NOT_AVAILABLE',
    httpStatus: 0,
    responseTimeMs: 0,
    dataType: 'NOT_AVAILABLE',
    sourceRole: 'OBSERVATION',
    errorMessage:
      'IMD integration is disabled: official api.imd.gov.in access (API key + JWT Bearer token + whitelisted static outbound IPv4) has not been authorized.',
    latitude: lat,
    longitude: lng,
    sourceLatitude: null,
    sourceLongitude: null,
    spatialMethod: 'STATION',
    spatialDistanceKm: null,
    resolution: 'Not integrated',
  });
}
