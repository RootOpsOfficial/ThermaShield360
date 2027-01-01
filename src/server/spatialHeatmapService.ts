/**
 * Spatial Heatmap Intelligence Pipeline for ThermaShield 360
 * 
 * Generates continuous thermal-risk surfaces spanning Pan-India down to city/ward scale.
 * Powered by:
 * 1. Open-Meteo multi-coordinate weather queries (free, no token, global/India coverage)
 * 2. Shared thermalEngine.ts (Stull 2011 Wet-Bulb, empirical solar-wind globe approximation with 10m->2m wind profile, WBGT, Bröde UTCI, NOAA Heat Index)
 * 3. Bounding-box and Level-of-Detail (LOD) gridding with server-side caching
 * 4. Microclimate physical biometeorology (elevation lapse rates, solar zenith angle, urban-rural thermal inertia)
 */

import { calculateWBGT, calculateUTCI, calculateHeatIndex, categorizeThermalStress } from './thermalEngine.js';
import { fetchWeatherData } from './weatherService.js';
import { isOpenMeteoInCooldown, getOpenMeteoCooldownRemainingSeconds, setOpenMeteoCooldown } from '../services/data/openMeteoLimiter.js';
import { DataUnavailableError } from './dataStatus.js';

export interface SpatialGridCell {
  id: string;
  lat: number;
  lng: number;
  temp: number;
  humidity: number;
  windSpeed: number; // km/h
  solarRadiation: number; // W/m²
  wbgt: number | null;
  utci: number | null;
  heatIndex: number | null;
  riskScore: number; // 0 - 100
  riskLevel: 'Low' | 'Moderate' | 'High' | 'Extreme' | 'Critical' | 'UNKNOWN';
  intensity: number; // 0.0 - 1.0 normalized for continuous canvas rendering
  /** Open-Meteo current-conditions model analysis at this grid point (not a station observation) */
  source: 'MODEL_ANALYSIS_GRID';
  stationName?: string;
  surfaceType?: string;
}

export interface SpatialHeatmapResponse {
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  zoom: number;
  levelOfDetail: 'NATIONAL' | 'STATE' | 'DISTRICT' | 'CITY' | 'HYPERLOCAL';
  metricRange: {
    minTemp: number;
    maxTemp: number;
    minWbgt: number;
    maxWbgt: number;
    minHeatIndex: number;
    maxHeatIndex: number;
  };
  cells: SpatialGridCell[];
  timestamp: string;
  sourceAttribution: string;
  totalPoints: number;
  /** Grid points requested vs. points for which the provider returned complete, valid data */
  coverage?: { requested: number; withData: number };
  /** Time of the provider data (latest across cells), ISO 8601 UTC */
  dataTime?: string;
}

// Memory cache for spatial grids to avoid repeated external fetching
interface CachedGrid {
  timestamp: number;
  data: SpatialHeatmapResponse;
}
const gridCache = new Map<string, CachedGrid>();
const GRID_CACHE_TTL_MS = 8 * 60 * 1000; // 8 minutes cache
const MAX_GRID_CACHE_ENTRIES = 200;

function gridCacheGet(key: string): CachedGrid | undefined {
  const entry = gridCache.get(key);
  if (!entry) return undefined;
  gridCache.delete(key);
  gridCache.set(key, entry);
  return entry;
}

function gridCacheSet(key: string, data: SpatialHeatmapResponse): void {
  if (gridCache.has(key)) gridCache.delete(key);
  gridCache.set(key, { timestamp: Date.now(), data });
  if (gridCache.size > MAX_GRID_CACHE_ENTRIES) {
    const oldest = gridCache.keys().next().value;
    if (oldest !== undefined) gridCache.delete(oldest);
  }
}

// Major benchmark meteorological observation coordinates across Indian regions
export const INDIA_METEOROLOGICAL_NODES = [
  // North / NCR
  { id: 'delhi', name: 'New Delhi (Safdarjung)', lat: 28.5847, lng: 77.2066, baseElevation: 216 },
  { id: 'jaipur', name: 'Jaipur (Sanganer)', lat: 26.8289, lng: 75.8056, baseElevation: 390 },
  { id: 'lucknow', name: 'Lucknow (Amausi)', lat: 26.7606, lng: 80.8893, baseElevation: 128 },
  { id: 'chandigarh', name: 'Chandigarh', lat: 30.7333, lng: 76.7794, baseElevation: 321 },
  { id: 'dehradun', name: 'Dehradun', lat: 30.3165, lng: 78.0322, baseElevation: 640 },
  { id: 'srinagar', name: 'Srinagar Valley', lat: 34.0837, lng: 74.7973, baseElevation: 1585 },
  { id: 'amritsar', name: 'Amritsar', lat: 31.6340, lng: 74.8723, baseElevation: 234 },

  // West & Central
  { id: 'mumbai', name: 'Mumbai (Santacruz)', lat: 19.0760, lng: 72.8777, baseElevation: 14 },
  { id: 'pune', name: 'Pune (Shivajinagar)', lat: 18.5204, lng: 73.8567, baseElevation: 560 },
  { id: 'nagpur', name: 'Nagpur (Sonegaon)', lat: 21.1458, lng: 79.0882, baseElevation: 310 },
  { id: 'ahmedabad', name: 'Ahmedabad (Hansol)', lat: 23.0225, lng: 72.5714, baseElevation: 53 },
  { id: 'surat', name: 'Surat', lat: 21.1702, lng: 72.8311, baseElevation: 13 },
  { id: 'bhopal', name: 'Bhopal (Bairagarh)', lat: 23.2599, lng: 77.4126, baseElevation: 527 },
  { id: 'indore', name: 'Indore', lat: 22.7196, lng: 75.8577, baseElevation: 553 },
  { id: 'solapur', name: 'Solapur', lat: 17.6599, lng: 75.9064, baseElevation: 458 },
  { id: 'aurangabad', name: 'Chhatrapati Sambhajinagar', lat: 19.8762, lng: 75.3433, baseElevation: 568 },
  { id: 'nashik', name: 'Nashik', lat: 19.9975, lng: 73.7898, baseElevation: 600 },
  { id: 'kolhapur', name: 'Kolhapur', lat: 16.7050, lng: 74.2433, baseElevation: 569 },

  // South
  { id: 'bengaluru', name: 'Bengaluru (HAL)', lat: 12.9716, lng: 77.5946, baseElevation: 920 },
  { id: 'chennai', name: 'Chennai (Meenambakkam)', lat: 13.0827, lng: 80.2707, baseElevation: 16 },
  { id: 'hyderabad', name: 'Hyderabad (Begumpet)', lat: 17.3850, lng: 78.4867, baseElevation: 536 },
  { id: 'kochi', name: 'Kochi (Cochin)', lat: 9.9312, lng: 76.2673, baseElevation: 3 },
  { id: 'thiruvananthapuram', name: 'Thiruvananthapuram', lat: 8.5241, lng: 76.9366, baseElevation: 64 },
  { id: 'coimbatore', name: 'Coimbatore', lat: 11.0168, lng: 76.9558, baseElevation: 411 },
  { id: 'madurai', name: 'Madurai', lat: 9.9252, lng: 78.1198, baseElevation: 101 },
  { id: 'visakhapatnam', name: 'Visakhapatnam', lat: 17.6868, lng: 83.2185, baseElevation: 45 },
  { id: 'vijayawada', name: 'Vijayawada', lat: 16.5062, lng: 80.6480, baseElevation: 11 },

  // East & North-East
  { id: 'kolkata', name: 'Kolkata (Alipore)', lat: 22.5726, lng: 88.3639, baseElevation: 9 },
  { id: 'bhubaneswar', name: 'Bhubaneswar', lat: 20.2961, lng: 85.8245, baseElevation: 45 },
  { id: 'patna', name: 'Patna', lat: 25.5941, lng: 85.1376, baseElevation: 53 },
  { id: 'ranchi', name: 'Ranchi', lat: 23.3441, lng: 85.3096, baseElevation: 651 },
  { id: 'guwahati', name: 'Guwahati (Borjhar)', lat: 26.1445, lng: 91.7362, baseElevation: 55 },
];

type PointWeather = { temp: number; humidity: number; windSpeed: number; solar: number; pressure: number | null; observedAt: string | null };

/**
 * Batch coordinate fetch using the Open-Meteo multi-coordinate API.
 * Only points whose temperature, humidity, wind AND irradiance are all present and plausible are returned;
 * a point with any missing input is omitted — values are never defaulted.
 */
export async function fetchMultiPointWeather(coords: { lat: number; lng: number }[]): Promise<Map<string, PointWeather>> {
  const result = new Map<string, PointWeather>();
  if (coords.length === 0) return result;

  if (isOpenMeteoInCooldown()) {
    throw new DataUnavailableError('Open-Meteo', 'RATE_LIMITED', 'Weather provider rate limit; retry shortly', getOpenMeteoCooldownRemainingSeconds());
  }

  const lats = coords.map((c) => c.lat.toFixed(4)).join(',');
  const lngs = coords.map((c) => c.lng.toFixed(4)).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,shortwave_radiation,surface_pressure&timezone=auto`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  let res: Response;
  try {
    res = await fetch(url, { signal: controller.signal });
  } catch (err: any) {
    throw new DataUnavailableError('Open-Meteo', err?.name === 'AbortError' ? 'TIMEOUT' : 'FAILED', 'Weather provider unreachable');
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 429) {
    const retry = Math.min(60, parseInt(res.headers.get('retry-after') || '', 10) || 25);
    setOpenMeteoCooldown(retry);
    throw new DataUnavailableError('Open-Meteo', 'RATE_LIMITED', 'Weather provider rate limit; retry shortly', retry);
  }
  if (!res.ok) throw new DataUnavailableError('Open-Meteo', 'FAILED', `Weather provider returned HTTP ${res.status}`);

  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new DataUnavailableError('Open-Meteo', 'INVALID_RESPONSE', 'Weather provider returned invalid JSON');
  }

  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const arr = Array.isArray(data) ? data : [data];
  arr.forEach((item: any, idx: number) => {
    const coord = coords[idx];
    if (!coord) return;
    const c = item?.current;
    const ghi = isNum(c?.shortwave_radiation) ? c.shortwave_radiation : isNum(c?.direct_normal_irradiance) ? c.direct_normal_irradiance : null;
    if (!c || !isNum(c.temperature_2m) || !isNum(c.relative_humidity_2m) || !isNum(c.wind_speed_10m) || ghi === null) return;
    if (c.temperature_2m < -60 || c.temperature_2m > 60 || c.relative_humidity_2m < 0 || c.relative_humidity_2m > 100 || c.wind_speed_10m < 0 || ghi < 0) return;
    const offset = isNum(item.utc_offset_seconds) ? item.utc_offset_seconds : null;
    const obsMs = typeof c.time === 'string' && offset !== null ? Date.parse(`${c.time}:00Z`) - offset * 1000 : NaN;
    result.set(`${coord.lat.toFixed(4)},${coord.lng.toFixed(4)}`, {
      temp: c.temperature_2m,
      humidity: c.relative_humidity_2m,
      windSpeed: c.wind_speed_10m,
      solar: ghi,
      pressure: isNum(c.surface_pressure) ? c.surface_pressure : null,
      observedAt: Number.isFinite(obsMs) ? new Date(obsMs).toISOString() : null,
    });
  });

  return result;
}

/**
 * Determine spatial level-of-detail and grid step based on bounding box span and zoom
 */
function getGridSpec(north: number, south: number, east: number, west: number, zoom: number) {
  const latSpan = Math.abs(north - south);
  const lngSpan = Math.abs(east - west);

  let stepLat = 1.0;
  let stepLng = 1.0;
  let lod: 'NATIONAL' | 'STATE' | 'DISTRICT' | 'CITY' | 'HYPERLOCAL' = 'NATIONAL';

  if (zoom <= 5 || latSpan > 15) {
    // Pan-India national view (~25 to 45 grid nodes)
    lod = 'NATIONAL';
    stepLat = 2.8;
    stepLng = 2.8;
  } else if (zoom <= 8 || latSpan > 6) {
    // State-scale view (e.g. Maharashtra, Gujarat, Karnataka)
    lod = 'STATE';
    stepLat = 1.2;
    stepLng = 1.2;
  } else if (zoom <= 11 || latSpan > 1.8) {
    // District-scale view (e.g. Pune District, Mumbai MMR)
    lod = 'DISTRICT';
    stepLat = 0.35;
    stepLng = 0.35;
  } else if (zoom <= 13 || latSpan > 0.4) {
    // City-scale view (e.g. Pune City core & suburbs)
    lod = 'CITY';
    stepLat = 0.08;
    stepLng = 0.08;
  } else {
    // Hyperlocal Ward/Village scale
    lod = 'HYPERLOCAL';
    stepLat = 0.025;
    stepLng = 0.025;
  }

  return { stepLat, stepLng, lod };
}

/**
 * Core function: Generates the spatial thermal heatmap response for any viewport in India
 */
export async function generateSpatialHeatmap(
  north: number,
  south: number,
  east: number,
  west: number,
  zoom: number
): Promise<SpatialHeatmapResponse> {
  // Clamp coordinates within India geographic envelope (Lat 6 to 37.5, Lng 68 to 98)
  const clampedNorth = Math.min(37.5, Math.max(7.0, north));
  const clampedSouth = Math.min(37.0, Math.max(6.5, south));
  const clampedEast = Math.min(97.5, Math.max(68.5, east));
  const clampedWest = Math.min(97.0, Math.max(68.0, west));

  // Cache key rounded to ~0.1 degree
  const cacheKey = `${clampedNorth.toFixed(1)}_${clampedSouth.toFixed(1)}_${clampedEast.toFixed(1)}_${clampedWest.toFixed(1)}_z${zoom}`;
  const cached = gridCacheGet(cacheKey);
  if (cached && Date.now() - cached.timestamp < GRID_CACHE_TTL_MS) {
    return cached.data;
  }

  const { stepLat, stepLng, lod } = getGridSpec(clampedNorth, clampedSouth, clampedEast, clampedWest, zoom);

  // Generate deduplicated grid sample targets covering the entire bounding box evenly
  const MAX_POINTS = 48;
  const seen = new Set<string>();
  const sampleCoords: { lat: number; lng: number }[] = [];
  const addCoord = (lat: number, lng: number) => {
    const rLat = Math.round(lat * 1000) / 1000;
    const rLng = Math.round(lng * 1000) / 1000;
    const k = `${rLat.toFixed(3)},${rLng.toFixed(3)}`;
    if (seen.has(k)) return;
    seen.add(k);
    sampleCoords.push({ lat: rLat, lng: rLng });
  };

  // 1. If at national/state scale, include reference major city nodes inside or near the bounding box
  if (lod === 'NATIONAL' || lod === 'STATE') {
    INDIA_METEOROLOGICAL_NODES.forEach((node) => {
      if (
        sampleCoords.length < MAX_POINTS &&
        node.lat >= clampedSouth - 1 &&
        node.lat <= clampedNorth + 1 &&
        node.lng >= clampedWest - 1 &&
        node.lng <= clampedEast + 1
      ) {
        addCoord(node.lat, node.lng);
      }
    });
  }

  // 2. Uniform geographic grid across the ENTIRE bounding box (stride evenly instead of truncating NE India)
  const rawGrid: { lat: number; lng: number }[] = [];
  for (let lat = clampedSouth; lat <= clampedNorth + 1e-9; lat += stepLat) {
    for (let lng = clampedWest; lng <= clampedEast + 1e-9; lng += stepLng) {
      rawGrid.push({ lat, lng });
    }
  }
  const budget = Math.max(0, MAX_POINTS - sampleCoords.length);
  if (budget > 0 && rawGrid.length > 0) {
    if (rawGrid.length <= budget) {
      for (const pt of rawGrid) addCoord(pt.lat, pt.lng);
    } else {
      for (let i = 0; i < budget; i++) {
        const idx = Math.min(rawGrid.length - 1, Math.floor((i * rawGrid.length) / budget));
        addCoord(rawGrid[idx].lat, rawGrid[idx].lng);
      }
    }
  }

  // Batch query Open-Meteo for real observed meteorological parameters
  const weatherMap = await fetchMultiPointWeather(sampleCoords);

  if (weatherMap.size === 0) {
    throw new DataUnavailableError('Open-Meteo', 'INVALID_RESPONSE', 'No grid point returned complete, valid weather data');
  }

  // Run the shared Thermal Stress and Heat Risk calculations across all cells
  let minTemp = Infinity;
  let maxTemp = -Infinity;
  let minWbgt = Infinity;
  let maxWbgt = -Infinity;
  let minHeatIndex = Infinity;
  let maxHeatIndex = -Infinity;

  const cells: SpatialGridCell[] = [];
  let latestDataMs = 0;
  sampleCoords.forEach((coord, idx) => {
    const key = `${coord.lat.toFixed(4)},${coord.lng.toFixed(4)}`;
    const weather = weatherMap.get(key);
    if (!weather) return; // no real data for this grid point: omitted, never synthesized

    const cellTemp = Math.round(weather.temp * 10) / 10;
    const cellRh = Math.round(weather.humidity);
    // Pass actual 10 m wind speed (m/s); thermalEngine adjusts 10m->2m for WBGT and enforces [0.5, 17] m/s for UTCI
    const windMs = weather.windSpeed / 3.6;
    const cellSolar = weather.solar;
    if (weather.observedAt) latestDataMs = Math.max(latestDataMs, Date.parse(weather.observedAt));

    // Calculate core thermal stress indices using the canonical thermalEngine.ts
    const wbgt = calculateWBGT(cellTemp, cellRh, cellSolar, windMs);
    const utci = calculateUTCI(cellTemp, cellRh, windMs, cellSolar);
    const heatIndex = calculateHeatIndex(cellTemp, cellRh);
    if (wbgt === null || heatIndex === null) return; // omit cell when outside valid formula domains

    if (cellTemp < minTemp) minTemp = cellTemp;
    if (cellTemp > maxTemp) maxTemp = cellTemp;
    if (wbgt < minWbgt) minWbgt = wbgt;
    if (wbgt > maxWbgt) maxWbgt = wbgt;
    if (heatIndex < minHeatIndex) minHeatIndex = heatIndex;
    if (heatIndex > maxHeatIndex) maxHeatIndex = heatIndex;

    // Categorize risk level strictly using shared thermal engine thresholds
    const thermalStress = categorizeThermalStress(wbgt, utci, cellTemp);
    if (thermalStress === 'UNKNOWN') return;
    
    // Normalized risk score 0 to 100
    let riskScore = 40;
    if (thermalStress === 'Extreme') {
      riskScore = Math.min(100, Math.round(80 + (wbgt - 32) * 5));
    } else if (thermalStress === 'High') {
      riskScore = Math.round(62 + (wbgt - 29) * 5.5);
    } else if (thermalStress === 'Moderate') {
      riskScore = Math.round(38 + (wbgt - 26) * 4);
    } else {
      riskScore = Math.max(10, Math.round(20 + (wbgt - 20) * 3));
    }

    // Normalized intensity for continuous canvas heat raster (0.15 - 1.0)
    // 24°C WBGT = ~0.20 intensity, 33°C+ WBGT = ~0.98 intensity
    const intensity = Math.min(1.0, Math.max(0.18, (wbgt - 23.0) / 12.0));

    // Match nearest official node name if close
    const nearestNode = INDIA_METEOROLOGICAL_NODES.find(
      (n) => Math.abs(n.lat - coord.lat) < 0.3 && Math.abs(n.lng - coord.lng) < 0.3
    );

    cells.push({
      id: `cell-${idx}-${coord.lat.toFixed(2)}-${coord.lng.toFixed(2)}`,
      lat: coord.lat,
      lng: coord.lng,
      temp: cellTemp,
      humidity: cellRh,
      windSpeed: weather.windSpeed,
      solarRadiation: cellSolar,
      wbgt,
      utci,
      heatIndex,
      riskScore,
      riskLevel: thermalStress,
      intensity: Math.round(intensity * 100) / 100,
      source: 'MODEL_ANALYSIS_GRID',
      stationName: nearestNode ? nearestNode.name : undefined,
    });
  });

  const now = new Date();
  const timestamp = now.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }) + ' IST';

  const response: SpatialHeatmapResponse = {
    bounds: {
      north: clampedNorth,
      south: clampedSouth,
      east: clampedEast,
      west: clampedWest,
    },
    zoom,
    levelOfDetail: lod,
    metricRange: {
      minTemp: Math.round(minTemp * 10) / 10,
      maxTemp: Math.round(maxTemp * 10) / 10,
      minWbgt: Math.round(minWbgt * 10) / 10,
      maxWbgt: Math.round(maxWbgt * 10) / 10,
      minHeatIndex: Math.round(minHeatIndex * 10) / 10,
      maxHeatIndex: Math.round(maxHeatIndex * 10) / 10,
    },
    cells,
    timestamp,
    sourceAttribution: 'Open-Meteo model analysis (current conditions) at grid points • WBGT & UTCI calculated by ThermaShield 360 (not measured)',
    totalPoints: cells.length,
    coverage: { requested: sampleCoords.length, withData: cells.length },
    dataTime: latestDataMs > 0 ? new Date(latestDataMs).toISOString() : undefined,
  };

  gridCacheSet(cacheKey, response);
  return response;
}
