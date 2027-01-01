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
    greenCoverSource: 'OpenStreetMap Overpass' | 'Google Places' | 'UNAVAILABLE';
    protectionRadiusMeters: number;
    canopyData: 'NOT AVAILABLE';
    routeHeatScoring: 'NOT AVAILABLE';
    municipalCoolingNotice: string;
    note: string;
  };
}

interface GreenFeature {
  id: string;
  name: string;
  lat: number;
  lng: number;
  kind: 'forest' | 'wood' | 'park' | 'garden' | 'tree_row';
}

const osmGreenCache = new Map<string, { ts: number; features: GreenFeature[] }>();
const OSM_GREEN_TTL_MS = 10 * 60 * 1000;
const OSM_GREEN_CACHE_MAX = 80;

/**
 * Fetches real mapped forests, woods, parks, gardens & tree rows inside the route corridor bbox
 * from OpenStreetMap Overpass. Never fabricates counts; returns null on timeout/error.
 */
async function fetchOsmGreenCover(
  south: number,
  west: number,
  north: number,
  east: number
): Promise<GreenFeature[] | null> {
  const pad = 0.004;
  const s = (south - pad).toFixed(4);
  const w = (west - pad).toFixed(4);
  const n = (north + pad).toFixed(4);
  const e = (east + pad).toFixed(4);
  const key = `${s},${w},${n},${e}`;

  const hit = osmGreenCache.get(key);
  if (hit && Date.now() - hit.ts < OSM_GREEN_TTL_MS) {
    return hit.features;
  }

  const query = `[out:json][timeout:4];(way["leisure"~"^(park|garden)$"](${s},${w},${n},${e});way["landuse"="forest"](${s},${w},${n},${e});way["natural"~"^(wood|tree_row)$"](${s},${w},${n},${e});relation["leisure"~"^(park|garden)$"](${s},${w},${n},${e});relation["landuse"="forest"](${s},${w},${n},${e}););out center 60;`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'ThermaShield360/1.0 (https://thermashield360.rootopsofficial.workers.dev)',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    const elements: any[] = Array.isArray(json?.elements) ? json.elements : [];
    const features: GreenFeature[] = [];
    for (const el of elements) {
      const lat = el.center?.lat ?? el.lat;
      const lng = el.center?.lon ?? el.lon;
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const tags = el.tags || {};
      const kind: GreenFeature['kind'] =
        tags.landuse === 'forest'
          ? 'forest'
          : tags.natural === 'wood'
          ? 'wood'
          : tags.natural === 'tree_row'
          ? 'tree_row'
          : tags.leisure === 'garden'
          ? 'garden'
          : 'park';
      const defaultLabel =
        kind === 'forest'
          ? 'Mapped Forest Area'
          : kind === 'wood'
          ? 'Mapped Woodland'
          : kind === 'tree_row'
          ? 'Mapped Tree Row'
          : kind === 'garden'
          ? 'Public Garden'
          : 'Public Park';
      features.push({
        id: `osm-${el.type}-${el.id}`,
        name: typeof tags.name === 'string' && tags.name.trim() ? tags.name.trim() : defaultLabel,
        lat,
        lng,
        kind,
      });
    }
    if (osmGreenCache.size >= OSM_GREEN_CACHE_MAX) {
      const oldest = osmGreenCache.keys().next().value;
      if (oldest !== undefined) osmGreenCache.delete(oldest);
    }
    osmGreenCache.set(key, { ts: Date.now(), features });
    return features;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

  // Compute bounding box across all candidate routes for real OSM tree/park/forest proxy lookup
  let minLat = Math.min(origin.lat, destination.lat);
  let maxLat = Math.max(origin.lat, destination.lat);
  let minLng = Math.min(origin.lng, destination.lng);
  let maxLng = Math.max(origin.lng, destination.lng);
  for (const p of parsed) {
    for (const [ptLat, ptLng] of p.points) {
      if (ptLat < minLat) minLat = ptLat;
      if (ptLat > maxLat) maxLat = ptLat;
      if (ptLng < minLng) minLng = ptLng;
      if (ptLng > maxLng) maxLng = ptLng;
    }
  }

  // Real protection places (Google Places) + real mapped green cover/trees/forests (OSM Overpass) in parallel
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  const corridorKm = calculateDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const radius = Math.max(1500, Math.min(8000, Math.round(corridorKm * 1000 * 0.75)));
  const [placesSettled, osmGreenSettled] = await Promise.allSettled([
    fetchNearbyProtectionPlaces(midLat, midLng, radius),
    fetchOsmGreenCover(minLat, minLng, maxLat, maxLng),
  ]);
  const places: RealProtectionPoint[] | null = placesSettled.status === 'fulfilled' ? placesSettled.value : null;
  const osmGreen: GreenFeature[] | null = osmGreenSettled.status === 'fulfilled' ? osmGreenSettled.value : null;
  const greenCoverSource: 'OpenStreetMap Overpass' | 'Google Places' | 'UNAVAILABLE' =
    osmGreen !== null ? 'OpenStreetMap Overpass' : places !== null ? 'Google Places' : 'UNAVAILABLE';

  const minDistToRouteKm = (points: [number, number][], lat: number, lng: number) => {
    let minKm = Infinity;
    for (let i = 0; i < points.length - 1; i++) {
      const d = pointToSegmentDistanceKm(lat, lng, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
      if (d < minKm) minKm = d;
    }
    return minKm;
  };

  const countAlong = (points: [number, number][]) => {
    const c = { water: 0, cooling: 0, shade: 0, healthcare: 0, osmGreen: 0 };
    let nearest: number | null = null;
    const seenGreenCoords: Array<[number, number]> = [];
    for (const place of places || []) {
      if (place.category === 'UNVERIFIED_GENERAL_PLACE') continue;
      const minKm = minDistToRouteKm(points, place.lat, place.lng);
      if (minKm <= PROTECTION_RADIUS_KM) {
        if (place.category === 'WATER_POINT') c.water++;
        else if (place.category === 'COOLING_CENTER') c.cooling++;
        else if (place.category === 'SHADE_CANOPY') {
          c.shade++;
          seenGreenCoords.push([place.lat, place.lng]);
        } else if (place.category === 'HEALTHCARE') c.healthcare++;
        const m = Math.round(minKm * 1000);
        if (nearest === null || m < nearest) nearest = m;
      }
    }
    // Add unique OSM forests/woods/parks/tree_rows within 300m of this route (skip duplicates < 80m from a Google park)
    if (osmGreen) {
      for (const gf of osmGreen) {
        const minKm = minDistToRouteKm(points, gf.lat, gf.lng);
        if (minKm <= PROTECTION_RADIUS_KM) {
          const isDup = seenGreenCoords.some(([gl, gn]) => calculateDistanceKm(gl, gn, gf.lat, gf.lng) < 0.08);
          if (!isDup) {
            c.osmGreen++;
            seenGreenCoords.push([gf.lat, gf.lng]);
          }
          const m = Math.round(minKm * 1000);
          if (nearest === null || m < nearest) nearest = m;
        }
      }
    }
    const greenTotal = osmGreen !== null ? c.shade + c.osmGreen : places !== null ? c.shade : null;
    const total = c.water + c.cooling + (greenTotal ?? c.shade) + c.healthcare;
    return { ...c, greenTotal, nearest, total };
  };

  const enriched = parsed.map((p, i) => ({
    ...p,
    idx: i,
    counts: places !== null || osmGreen !== null ? countAlong(p.points) : null,
  }));
  const fastestIdx = enriched.reduce((b, r) => (r.durationSec < enriched[b].durationSec ? r.idx : b), 0);
  const fastest = enriched[fastestIdx];
  const others = enriched.filter((r) => r.idx !== fastestIdx);
  const candidateProtected = (places !== null || osmGreen !== null) && others.length
    ? others.reduce((b, r) => ((r.counts?.total ?? 0) > (b.counts?.total ?? 0) ? r : b), others[0])
    : null;
  const mostProtected =
    candidateProtected &&
    (candidateProtected.counts?.total ?? 0) > 0 &&
    (candidateProtected.counts?.total ?? 0) > (fastest.counts?.total ?? 0)
      ? candidateProtected
      : null;

  const municipalCoolingNotice =
    'Municipal department has not yet published verified cooling centre locations for this area. Exact cooling-shelter availability is hard to determine, so route comparison currently references real mapped parks, gardens, forests, tree rows (OpenStreetMap), and water/medical places (Google Places) as proxy guidance.';

  const toOption = (r: (typeof enriched)[number], routeType: 'fastest' | 'balanced' | 'safe', name: string, tag: string): SafeRouteOption => {
    const steps: any[] = r.raw.legs?.[0]?.steps || [];
    const durationMins = Math.max(1, Math.round(r.durationSec / 60));
    const ambientWbgt = typeof input.ambientWbgtC === 'number' && Number.isFinite(input.ambientWbgtC)
      ? input.ambientWbgtC
      : null;
    const heatDoseWbgtMin = ambientWbgt !== null
      ? Math.round(ambientWbgt * durationMins)
      : null;
    const isCoolerReference =
      routeType === 'safe' &&
      (r.counts?.greenTotal ?? 0) > (fastest.counts?.greenTotal ?? 0);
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
      greenCoverCount: r.counts ? r.counts.greenTotal : null,
      greenCoverSource,
      isCoolerReference,
      ...(heatDoseWbgtMin !== null && ambientWbgt !== null
        ? { heatDoseWbgtMin, ambientWbgtC: ambientWbgt }
        : {}),
      protectionPointsCount: r.counts
        ? {
            water: r.counts.water,
            cooling: r.counts.cooling,
            shade: r.counts.greenTotal ?? r.counts.shade,
            healthcare: r.counts.healthcare,
            parks: r.counts.greenTotal ?? r.counts.shade,
            greenCover: r.counts.greenTotal,
          }
        : undefined,
      protectionSummary: r.counts
        ? {
            waterCount: r.counts.water,
            coolingCount: r.counts.cooling,
            shadeCount: r.counts.greenTotal ?? r.counts.shade,
            parkCount: r.counts.greenTotal ?? r.counts.shade,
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
        municipalCoolingNotice,
        'Satellite tree-canopy percentage and street-level temperature sensors are not integrated. Park/tree counts reflect mapped OpenStreetMap/Google Places proximity only.',
        ...(r.counts ? [] : ['Nearby protection points and parks could not be retrieved; counts are unknown (not zero).']),
      ],
      dataSource: 'LIVE',
    };
  };

  const routes: SafeRouteOption[] = [
    toOption(enriched[fastestIdx], 'fastest', 'FASTEST ROUTE', 'FASTEST'),
  ];
  if (mostProtected) {
    const safeLabel =
      (mostProtected.counts?.greenTotal ?? 0) > (fastest.counts?.greenTotal ?? 0)
        ? 'GREENER / MORE TREES & PARKS'
        : 'MOST PROTECTION POINTS';
    routes.push(toOption(mostProtected, 'safe', safeLabel, 'MOST_PROTECTED'));
    const rest = others.find((r) => r.idx !== mostProtected.idx);
    if (rest) routes.push(toOption(rest, 'balanced', 'ALTERNATIVE ROUTE', 'ALTERNATIVE'));
  } else if (others[0]) {
    routes.push(toOption(others[0], 'balanced', 'ALTERNATIVE ROUTE', 'ALTERNATIVE'));
  }

  const placeResources: RouteResourcePoint[] = (places || [])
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

  const greenResources: RouteResourcePoint[] = (osmGreen || [])
    .filter((g) => !placeResources.some((pr) => typeof pr.lat === 'number' && typeof pr.lng === 'number' && calculateDistanceKm(pr.lat, pr.lng, g.lat, g.lng) < 0.08))
    .slice(0, 8)
    .map((g) => {
      const distM = Math.round(calculateDistanceKm(midLat, midLng, g.lat, g.lng) * 1000);
      return {
        id: g.id,
        name: g.name,
        type: 'TREE_CANOPY',
        lat: g.lat,
        lng: g.lng,
        coords: [g.lat, g.lng],
        distanceMeters: distM,
        capacityOrStatus: `OpenStreetMap mapped ${g.kind.replace('_', ' ')} (shade proxy)`,
        routeSegmentKm: Number((distM / 1000).toFixed(2)),
      };
    });

  const nearbyResources: RouteResourcePoint[] = [...placeResources, ...greenResources];

  return {
    routes,
    nearbyResources,
    assessment: {
      routeSource: 'Google Routes API v2',
      protectionSource: 'Google Places',
      greenCoverSource,
      protectionRadiusMeters: PROTECTION_RADIUS_KM * 1000,
      canopyData: 'NOT AVAILABLE',
      routeHeatScoring: 'NOT AVAILABLE',
      municipalCoolingNotice,
      note: 'Routes are ranked by duration plus mapped water, medical, and tree/park/forest proximity within 300 m. Municipal cooling-centre data is not yet published.',
    },
  };
}
