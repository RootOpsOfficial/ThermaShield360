/**
 * Google Places API (New) Service for ThermaShield 360
 * Searches real points of interest near a coordinate.
 *
 * Google Places does NOT verify potable water access, AC availability, canopy cooling,
 * or hospital bed capacity. Those claims must never be fabricated; when the API key is
 * missing or the request fails, this service throws DataUnavailableError.
 */
import { DataUnavailableError } from './dataStatus.js';
import { calculateDistanceKm } from './geoData.js';
import { recordGoogleApiTelemetry } from '../services/data/google/googleMapsClient.js';

export interface RealProtectionPoint {
  id: string;
  name: string;
  category: 'COOLING_CENTER' | 'WATER_POINT' | 'SHADE_CANOPY' | 'HEALTHCARE' | 'UNVERIFIED_GENERAL_PLACE';
  lat: number;
  lng: number;
  distanceMeters: number;
  walkingTimeMinutes: number;
  address: string;
  rating?: number;
  openNow?: boolean;
  typeBadge: string;
  protectiveFeature: string;
  coolingCapacityWattsOrScore?: number;
}

const cache = new Map<string, { timestamp: number; data: RealProtectionPoint[] }>();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 mins cache
const MAX_CACHE_ENTRIES = 200;

function setCachedPlaces(key: string, data: RealProtectionPoint[]): void {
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
    process.env.GOOGLE_PLACES_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

export async function fetchNearbyProtectionPlaces(
  lat: number,
  lng: number,
  radiusMeters = 3000
): Promise<RealProtectionPoint[]> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new DataUnavailableError('Google Places API', 'INVALID_COORDINATES', 'Invalid latitude/longitude coordinates');
  }

  const clampedRadius = Math.min(50000, Math.max(100, Math.round(radiusMeters)));
  const cacheKey = `places_${lat.toFixed(3)}_${lng.toFixed(3)}_${clampedRadius}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const key = getApiKey();
  if (!key || !key.trim()) {
    throw new DataUnavailableError(
      'Google Places API',
      'NOT_AVAILABLE',
      'GOOGLE_MAPS_API_KEY is not configured on the server'
    );
  }

  const url = 'https://places.googleapis.com/v1/places:searchNearby';

  const includedTypes = [
    'hospital',
    'pharmacy',
    'park',
    'garden',
    'shopping_mall',
    'community_center',
    'library',
    'transit_station',
    'subway_station',
    'train_station',
  ];

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.rating,places.currentOpeningHours',
      },
      body: JSON.stringify({
        includedTypes,
        maxResultCount: 20,
        languageCode: 'en-IN',
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: clampedRadius,
          },
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const errText = await res.text();
      recordGoogleApiTelemetry('places', false, res.status, `HTTP ${res.status}`);
      console.warn(`[Places API] Nearby search error HTTP ${res.status}:`, errText);
      throw new DataUnavailableError(
        'Google Places API',
        res.status === 429 ? 'RATE_LIMITED' : 'FAILED',
        `Places API searchNearby returned HTTP ${res.status}`
      );
    }

    const data = await res.json();
    recordGoogleApiTelemetry('places', true, res.status);
    const rawPlaces: any[] = Array.isArray(data.places) ? data.places : [];

    const mapped: RealProtectionPoint[] = rawPlaces
      .filter(
        (p) =>
          typeof p.location?.latitude === 'number' &&
          Number.isFinite(p.location.latitude) &&
          typeof p.location?.longitude === 'number' &&
          Number.isFinite(p.location.longitude)
      )
      .map((p: any) => {
        const pLat = p.location.latitude;
        const pLng = p.location.longitude;
        const distKm = calculateDistanceKm(lat, lng, pLat, pLng);
        const distM = Math.round(distKm * 1000);
        const walkMin = Math.max(1, Math.round(distM / 75)); // ~4.5 km/h walking speed estimate

        const types: string[] = p.types || [];
        const name = p.displayName?.text || 'Civic Point';
        const address = p.formattedAddress || 'Address not provided';
        const rating = p.rating;
        const openNow = p.currentOpeningHours?.openNow;

        let category: RealProtectionPoint['category'] = 'UNVERIFIED_GENERAL_PLACE';
        let typeBadge = 'General Place (Unverified)';
        let protectiveFeature = 'Public venue — drinking water and cooling availability not verified';

        if (types.some((t) => ['hospital', 'pharmacy', 'doctor', 'medical_lab'].includes(t))) {
          category = 'HEALTHCARE';
          typeBadge = types.includes('hospital') ? 'Hospital (Google Places)' : 'Pharmacy / Medical Aid';
          protectiveFeature = types.includes('hospital')
            ? 'Hospital listed on Google Places (bed/ER capacity not live-verified)'
            : 'Pharmacy listed on Google Places (ORS/IV stock not verified)';
        } else if (types.some((t) => ['shopping_mall', 'library', 'community_center'].includes(t))) {
          category = 'COOLING_CENTER';
          typeBadge = types.includes('shopping_mall')
            ? 'Shopping Mall (Indoor Shelter)'
            : types.includes('library')
            ? 'Public Library'
            : 'Community Center';
          protectiveFeature = 'Public indoor venue (air-conditioning and seating availability not live-verified)';
        } else if (types.some((t) => ['transit_station', 'subway_station', 'train_station'].includes(t))) {
          category = 'UNVERIFIED_GENERAL_PLACE';
          typeBadge = 'Transit Station (AC Unverified)';
          protectiveFeature = 'Transit concourse; indoor air-conditioning and seating not verified';
        } else if (types.some((t) => ['park', 'garden', 'campground'].includes(t))) {
          category = 'SHADE_CANOPY';
          typeBadge = 'Public Park / Green Space';
          protectiveFeature = 'Mapped park / green space (tree canopy density and cooling effect not measured)';
        }

        return {
          id: p.id || `point_${pLat}_${pLng}`,
          name,
          category,
          lat: pLat,
          lng: pLng,
          distanceMeters: distM,
          walkingTimeMinutes: walkMin,
          address,
          rating,
          openNow,
          typeBadge,
          protectiveFeature,
          coolingCapacityWattsOrScore: undefined,
        };
      });

    // Sort by distance from user
    mapped.sort((a, b) => a.distanceMeters - b.distanceMeters);

    setCachedPlaces(cacheKey, mapped);
    return mapped;
  } catch (err: any) {
    if (err instanceof DataUnavailableError) throw err;
    console.warn('[Places API] Failed to fetch real places:', err);
    throw new DataUnavailableError(
      'Google Places API',
      err?.name === 'AbortError' ? 'TIMEOUT' : 'FAILED',
      'Google Places request failed; no synthetic fallback places generated'
    );
  }
}
