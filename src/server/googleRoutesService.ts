/**
 * Google Routes API v2 walking routes with REAL protection-point counts.
 *
 * What is real: route geometry, distance, duration and turn-by-turn steps (Google Routes API) and the
 * water / cooling / shade / healthcare places within PROTECTION_RADIUS_KM of each route (Google Places).
 * What is NOT available and therefore never shown: tree-canopy / shade percentage, route-specific
 * radiant-temperature benefit, and any per-route heat score. No validated canopy or street-level
 * thermal dataset is integrated. If Google returns no route, the caller gets DataUnavailableError;
 * nothing is synthesised from straight lines.
 */

import { SafeRouteOption, RouteResourcePoint, RiskLevel } from './types.js';
import { DataUnavailableError } from './dataStatus.js';
import { RealProtectionPoint, fetchNearbyProtectionPlaces } from './googlePlacesService.js';
import { calculateDistanceKm } from './geoData.js';
import { recordGoogleApiTelemetry } from '../services/data/google/googleMapsClient.js';

function getApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

/**
 * Standard Google Polyline Algorithm decoder
 * Converts polyline string into array of [lat, lng] coordinates
 */
export function decodeGooglePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push([Number((lat / 1e5).toFixed(6)), Number((lng / 1e5).toFixed(6))]);
  }
  return points;
}

/**
 * Distance in km from point P to line segment AB using local equirectangular projection.
 */
function pointToSegmentDistanceKm(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const cosLat = Math.cos(((aLat + bLat + pLat) / 3) * (Math.PI / 180));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;

  const ax = 0;
  const ay = 0;
  const bx = (bLng - aLng) * kmPerDegLng;
  const by = (bLat - aLat) * kmPerDegLat;
  const px = (pLng - aLng) * kmPerDegLng;
  const py = (pLat - aLat) * kmPerDegLat;

  const abLenSq = bx * bx + by * by;
  if (abLenSq <= 1e-12) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / abLenSq));
  const projX = ax + t * bx;
  const projY = ay + t * by;
  return Math.hypot(px - projX, py - projY);
}

const PROTECTION_RADIUS_KM = 0.3;

interface ComputeRoutesInput {
  origin: { lat: number; lng: number; label?: string };
  destination: { lat: number; lng: number; label?: string };
  travelMode?: 'WALK' | 'DRIVE' | 'BICYCLE';
  /** Route-independent ambient category from the shared WBGT/UTCI engine (same for every route). */
  ambientRisk: RiskLevel;
  /** Optional current ambient WBGT (°C) to compute route heat dose (WBGT × duration minutes). */
  ambientWbgtC?: number | null;
}

export interface RouteAssessmentResult {
  routes: SafeRouteOption[];
  nearbyResources: RouteResourcePoint[];
  assessment: {
    routeSource: 'Google Routes API v2';
    protectionSource: 'Google Places';
    protectionRadiusMeters: number;
    canopyData: 'NOT AVAILABLE';
    routeHeatScoring: 'NOT AVAILABLE';
    note: string;
  };
}

function parseDurationSec(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d+(?:\.\d+)?)s$/.exec(v);
  return m ? Math.round(parseFloat(m[1])) : null;
}

export async function computeRoutesGoogle(input: ComputeRoutesInput): Promise<RouteAssessmentResult> {
  const { origin, destination, travelMode = 'WALK', ambientRisk } = input;
  const key = getApiKey();
  if (!key) {
    throw new DataUnavailableError('Google Routes API', 'NOT_AVAILABLE', 'GOOGLE_MAPS_API_KEY is not configured on the server');
  }

  let rawRoutes: any[] = [];
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask':
          'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.startLocation',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode,
        computeAlternativeRoutes: true,
        languageCode: 'en-IN',
        units: 'METRIC',
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      recordGoogleApiTelemetry('routes', false, res.status, `HTTP ${res.status}`);
      throw new DataUnavailableError('Google Routes API', res.status === 429 ? 'RATE_LIMITED' : 'FAILED', `Routes API HTTP ${res.status}`);
    }
    const data = await res.json();
    recordGoogleApiTelemetry('routes', true, res.status);
    if (Array.isArray(data.routes)) rawRoutes = data.routes;
  } catch (err: any) {
    if (err instanceof DataUnavailableError) throw err;
    throw new DataUnavailableError('Google Routes API', err?.name === 'AbortError' ? 'TIMEOUT' : 'FAILED', 'Routes API request failed');
  }

  const parsed = rawRoutes
    .map((r) => {
      const points = decodeGooglePolyline(r.polyline?.encodedPolyline || '');
      const durationSec = parseDurationSec(r.duration);
      if (points.length < 2 || typeof r.distanceMeters !== 'number' || durationSec === null) return null;
      return { raw: r, points, distanceM: r.distanceMeters as number, durationSec };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (parsed.length === 0) {
    throw new DataUnavailableError('Google Routes API', 'NOT_AVAILABLE', 'No walking route returned for this origin and destination');
  }

  // Real protection places around the corridor (failure => counts are unknown, not zero)
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  const corridorKm = calculateDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const radius = Math.max(1500, Math.min(8000, Math.round(corridorKm * 1000 * 0.75)));
  let places: RealProtectionPoint[] | null = null;
  try {
    places = await fetchNearbyProtectionPlaces(midLat, midLng, radius);
  } catch {
    places = null;
  }

  const countAlong = (points: [number, number][]) => {
    const c = { water: 0, cooling: 0, shade: 0, healthcare: 0 };
    let nearest: number | null = null;
    for (const place of places || []) {
      if (place.category === 'UNVERIFIED_GENERAL_PLACE') continue;
      let minKm = Infinity;
      for (let i = 0; i < points.length - 1; i++) {
        const d = pointToSegmentDistanceKm(
          place.lat,
          place.lng,
          points[i][0],
          points[i][1],
          points[i + 1][0],
          points[i + 1][1]
        );
        if (d < minKm) minKm = d;
      }
      if (minKm <= PROTECTION_RADIUS_KM) {
        if (place.category === 'WATER_POINT') c.water++;
        else if (place.category === 'COOLING_CENTER') c.cooling++;
        else if (place.category === 'SHADE_CANOPY') c.shade++;
        else if (place.category === 'HEALTHCARE') c.healthcare++;
        const m = Math.round(minKm * 1000);
        if (nearest === null || m < nearest) nearest = m;
      }
    }
    return { ...c, nearest, total: c.water + c.cooling + c.shade + c.healthcare };
  };

  const enriched = parsed.map((p, i) => ({ ...p, idx: i, counts: places ? countAlong(p.points) : null }));
  const fastestIdx = enriched.reduce((b, r) => (r.durationSec < enriched[b].durationSec ? r.idx : b), 0);
  const fastest = enriched[fastestIdx];
  const others = enriched.filter((r) => r.idx !== fastestIdx);
  const candidateProtected = places && others.length
    ? others.reduce((b, r) => ((r.counts?.total ?? 0) > (b.counts?.total ?? 0) ? r : b), others[0])
    : null;
  const mostProtected =
    candidateProtected &&
    (candidateProtected.counts?.total ?? 0) > 0 &&
    (candidateProtected.counts?.total ?? 0) > (fastest.counts?.total ?? 0)
      ? candidateProtected
      : null;

  const toOption = (r: (typeof enriched)[number], routeType: 'fastest' | 'balanced' | 'safe', name: string, tag: string): SafeRouteOption => {
    const steps: any[] = r.raw.legs?.[0]?.steps || [];
    const durationMins = Math.max(1, Math.round(r.durationSec / 60));
    const ambientWbgt = typeof input.ambientWbgtC === 'number' && Number.isFinite(input.ambientWbgtC)
      ? input.ambientWbgtC
      : null;
    const heatDoseWbgtMin = ambientWbgt !== null
      ? Math.round(ambientWbgt * durationMins)
      : null;
    let cum = 0;
    return {
      id: `route-${routeType}`,
      name,
      routeType,
      tag,
      distanceKm: Number((r.distanceM / 1000).toFixed(2)),
      timeMins: durationMins,
      durationMinutes: durationMins,
      durationSeconds: r.durationSec,
      heatExposureLevel: ambientRisk,
      ...(heatDoseWbgtMin !== null && ambientWbgt !== null
        ? { heatDoseWbgtMin, ambientWbgtC: ambientWbgt }
        : {}),
      protectionPointsCount: r.counts
        ? { water: r.counts.water, cooling: r.counts.cooling, shade: r.counts.shade, healthcare: r.counts.healthcare }
        : undefined,
      protectionSummary: r.counts
        ? {
            waterCount: r.counts.water,
            coolingCount: r.counts.cooling,
            shadeCount: r.counts.shade,
            parkCount: 0,
            healthcareCount: r.counts.healthcare,
            nearestProtectionMeters: r.counts.nearest ?? undefined,
          }
        : undefined,
      pathCoordinates: r.points,
      waypoints: steps
        .filter((st) => st.navigationInstruction?.instructions)
        .map((st, i) => {
          cum += st.distanceMeters ?? 0;
          const loc = st.startLocation?.latLng;
          return {
            order: i + 1,
            instruction: String(st.navigationInstruction.instructions),
            distanceFromPrevM: st.distanceMeters ?? 0,
            lat: loc?.latitude,
            lng: loc?.longitude,
            coords: loc ? ([loc.latitude, loc.longitude] as [number, number]) : undefined,
          } as any;
        }),
      warnings: [
        'Canopy / shade and route-specific heat exposure are not available for this route. Heat level shown is the current ambient category, identical for all routes.',
        ...(r.counts ? [] : ['Nearby protection points could not be retrieved; counts are unknown (not zero).']),
      ],
      dataSource: 'LIVE',
    };
  };

  const routes: SafeRouteOption[] = [
    toOption(enriched[fastestIdx], 'fastest', 'FASTEST ROUTE', 'FASTEST'),
  ];
  if (mostProtected) {
    routes.push(toOption(mostProtected, 'safe', 'MOST PROTECTION POINTS', 'MOST_PROTECTED'));
    const rest = others.find((r) => r.idx !== mostProtected.idx);
    if (rest) routes.push(toOption(rest, 'balanced', 'ALTERNATIVE ROUTE', 'ALTERNATIVE'));
  } else if (others[0]) {
    routes.push(toOption(others[0], 'balanced', 'ALTERNATIVE ROUTE', 'ALTERNATIVE'));
  }

  const nearbyResources: RouteResourcePoint[] = (places || [])
    .filter((p) => p.category !== 'UNVERIFIED_GENERAL_PLACE')
    .slice(0, 8)
    .map((p) => ({
    id: p.id,
    name: p.name,
    type:
      p.category === 'COOLING_CENTER'
        ? 'COOLING_CENTER'
        : p.category === 'WATER_POINT'
        ? 'WATER_BOOTH'
        : p.category === 'SHADE_CANOPY'
        ? 'TREE_CANOPY'
        : 'HEALTHCARE',
    lat: p.lat,
    lng: p.lng,
    coords: [p.lat, p.lng],
    distanceMeters: p.distanceMeters,
    isOpen: p.openNow,
    capacityOrStatus: p.protectiveFeature,
    routeSegmentKm: Number((p.distanceMeters / 1000).toFixed(2)),
  }));

  return {
    routes,
    nearbyResources,
    assessment: {
      routeSource: 'Google Routes API v2',
      protectionSource: 'Google Places',
      protectionRadiusMeters: PROTECTION_RADIUS_KM * 1000,
      canopyData: 'NOT AVAILABLE',
      routeHeatScoring: 'NOT AVAILABLE',
      note: 'Routes are ranked only by duration and by the number of mapped protection points within 300 m. No canopy or street-level thermal data is integrated.',
    },
  };
}
