/**
 * Google Maps Geocoding Service for ThermaShield 360
 * Hyperlocal location resolution for any coordinate or address in India and worldwide.
 */
import { DataUnavailableError } from './dataStatus.js';
import { recordGoogleApiTelemetry } from '../services/data/google/googleMapsClient.js';

interface GeocodeResult {
  formattedAddress: string;
  locality: string;
  sublocality: string;
  neighborhood: string;
  administrativeArea: string;
  postalCode: string;
  country: string;
  lat: number;
  lng: number;
  placeId: string;
  displayName: string;
  bounds?: {
    northeast: { lat: number; lng: number };
    southwest: { lat: number; lng: number };
  };
}

const cache = new Map<string, { timestamp: number; data: GeocodeResult }>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_CACHE_ENTRIES = 500;

function setCachedGeocode(key: string, data: GeocodeResult): void {
  const now = Date.now();
  if (cache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, v] of cache) {
      if (now - v.timestamp >= CACHE_TTL_MS) {
        cache.delete(k);
      }
    }
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
  }
  cache.set(key, { timestamp: now, data });
}

function getApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

function parseAddressComponents(components: any[]): {
  locality: string;
  sublocality: string;
  neighborhood: string;
  administrativeArea: string;
  postalCode: string;
  country: string;
} {
  let locality = '';
  let sublocality = '';
  let neighborhood = '';
  let administrativeArea = '';
  let postalCode = '';
  let country = '';

  for (const comp of components || []) {
    const types: string[] = comp.types || [];
    if (types.includes('locality')) {
      locality = comp.long_name;
    } else if (types.includes('sublocality') || types.includes('sublocality_level_1')) {
      sublocality = comp.long_name;
    } else if (types.includes('neighborhood')) {
      neighborhood = comp.long_name;
    } else if (types.includes('administrative_area_level_1')) {
      administrativeArea = comp.long_name;
    } else if (types.includes('postal_code')) {
      postalCode = comp.long_name;
    } else if (types.includes('country')) {
      country = comp.long_name;
    }
  }

  return { locality, sublocality, neighborhood, administrativeArea, postalCode, country };
}

/**
 * Reverse geocodes latitude/longitude coordinates to human-readable address and administrative context
 */
export async function reverseGeocodeGoogle(lat: number, lng: number): Promise<GeocodeResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new DataUnavailableError('Google Geocoding API', 'INVALID_COORDINATES', 'Invalid latitude/longitude coordinates');
  }

  const cacheKey = `rev_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const key = getApiKey();
  if (!key || !key.trim()) {
    throw new DataUnavailableError(
      'Google Geocoding API',
      'NOT_AVAILABLE',
      'GOOGLE_MAPS_API_KEY is not configured on the server'
    );
  }

  const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${encodeURIComponent(key)}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) {
      recordGoogleApiTelemetry('geocoding', false, res.status, `HTTP ${res.status}`);
      throw new DataUnavailableError(
        'Google Geocoding API',
        res.status === 429 ? 'RATE_LIMITED' : 'FAILED',
        `Google Geocoding API returned HTTP ${res.status}`
      );
    }

    const json = await res.json();
    if (json.status === 'OK' && Array.isArray(json.results) && json.results.length > 0) {
      recordGoogleApiTelemetry('geocoding', true, res.status);
      const top = json.results[0];
      const parsed = parseAddressComponents(top.address_components);

      const neighborhoodOrSub = parsed.neighborhood || parsed.sublocality || parsed.locality;
      const displayName = neighborhoodOrSub
        ? `${neighborhoodOrSub}${parsed.locality || parsed.administrativeArea ? `, ${parsed.locality || parsed.administrativeArea}` : ''}`
        : top.formatted_address.split(',').slice(0, 2).join(', ');

      const result: GeocodeResult = {
        formattedAddress: top.formatted_address,
        locality: parsed.locality,
        sublocality: parsed.sublocality || parsed.neighborhood,
        neighborhood: parsed.neighborhood || parsed.sublocality,
        administrativeArea: parsed.administrativeArea,
        postalCode: parsed.postalCode,
        country: parsed.country,
        lat: top.geometry?.location?.lat ?? lat,
        lng: top.geometry?.location?.lng ?? lng,
        placeId: top.place_id || `place_${lat}_${lng}`,
        displayName,
        bounds: top.geometry?.bounds
          ? {
              northeast: top.geometry.bounds.northeast,
              southwest: top.geometry.bounds.southwest,
            }
          : undefined,
      };

      setCachedGeocode(cacheKey, result);
      return result;
    }

    throw new DataUnavailableError(
      'Google Geocoding API',
      json.status === 'OVER_QUERY_LIMIT' ? 'RATE_LIMITED' : 'NOT_AVAILABLE',
      `Google Geocoding API status: ${json.status || 'EMPTY'}`
    );
  } catch (err: any) {
    if (err instanceof DataUnavailableError) throw err;
    console.warn('[Geocoding] Reverse geocode lookup failed:', err);
    throw new DataUnavailableError(
      'Google Geocoding API',
      err?.name === 'AbortError' ? 'TIMEOUT' : 'FAILED',
      'Reverse geocoding request failed'
    );
  }
}

/**
 * Forward geocodes an address or landmark search query
 */
export async function searchAddressGoogle(query: string): Promise<GeocodeResult[]> {
  if (!query || !query.trim()) return [];

  const key = getApiKey();
  if (!key || !key.trim()) {
    throw new DataUnavailableError(
      'Google Geocoding API',
      'NOT_AVAILABLE',
      'GOOGLE_MAPS_API_KEY is not configured on the server'
    );
  }

  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
    query
  )}&language=en&key=${encodeURIComponent(key)}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) {
      recordGoogleApiTelemetry('geocoding', false, res.status, `HTTP ${res.status}`);
      throw new DataUnavailableError(
        'Google Geocoding API',
        res.status === 429 ? 'RATE_LIMITED' : 'FAILED',
        `Google Geocoding API returned HTTP ${res.status}`
      );
    }

    const json = await res.json();
    if (json.status === 'ZERO_RESULTS') {
      recordGoogleApiTelemetry('geocoding', true, res.status);
      return [];
    }
    if (json.status === 'OK' && Array.isArray(json.results)) {
      recordGoogleApiTelemetry('geocoding', true, res.status);
      return json.results.slice(0, 5).map((item: any) => {
        const parsed = parseAddressComponents(item.address_components);
        const neighborhoodOrSub = parsed.neighborhood || parsed.sublocality || parsed.locality;
        const displayName = neighborhoodOrSub
          ? `${neighborhoodOrSub}${parsed.locality || parsed.administrativeArea ? `, ${parsed.locality || parsed.administrativeArea}` : ''}`
          : item.formatted_address.split(',').slice(0, 2).join(', ');

        return {
          formattedAddress: item.formatted_address,
          locality: parsed.locality,
          sublocality: parsed.sublocality,
          neighborhood: parsed.neighborhood,
          administrativeArea: parsed.administrativeArea,
          postalCode: parsed.postalCode,
          country: parsed.country,
          lat: item.geometry.location.lat,
          lng: item.geometry.location.lng,
          placeId: item.place_id,
          displayName,
          bounds: item.geometry.bounds
            ? {
                northeast: item.geometry.bounds.northeast,
                southwest: item.geometry.bounds.southwest,
              }
            : undefined,
        };
      });
    }

    throw new DataUnavailableError(
      'Google Geocoding API',
      json.status === 'OVER_QUERY_LIMIT' ? 'RATE_LIMITED' : 'FAILED',
      `Google Geocoding API status: ${json.status || 'UNKNOWN'}`
    );
  } catch (err: any) {
    if (err instanceof DataUnavailableError) throw err;
    console.warn('[Geocoding] Search address failed:', err);
    throw new DataUnavailableError(
      'Google Geocoding API',
      err?.name === 'AbortError' ? 'TIMEOUT' : 'FAILED',
      'Forward geocoding request failed'
    );
  }
}
