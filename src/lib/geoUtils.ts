/**
 * Shared geographic coordinate utilities for ThermaShield 360.
 *
 * Provides great-circle Haversine distance (km) and basic coordinate bounds checks.
 */

const EARTH_RADIUS_KM = 6371;

/**
 * Great-circle Haversine distance between two WGS-84 coordinates, in kilometers.
 * Rounded to 1 decimal place to match existing backend conventions.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

/**
 * Returns true if lat/lng are finite numbers within WGS-84 bounds.
 */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Returns true if coordinates fall inside the conservative India bounding box
 * (lat 6°N–38°N, lng 68°E–98°E). Does not enforce political border polygons.
 */
export function isValidIndiaCoord(lat: unknown, lng: unknown): boolean {
  if (!isValidLatLng(lat, lng)) return false;
  return (lat as number) >= 6 && (lat as number) <= 38 && (lng as number) >= 68 && (lng as number) <= 98;
}
