import { ProviderHealthReport } from './types.js';
import { getCanonicalErrorCode } from './clientUtils.js';
import { fetchOpenMeteoRaw } from './openMeteo/openMeteoClient.js';
import { fetchEcmwfRaw } from './ecmwf/ecmwfClient.js';
import { fetchNoaaGfsRaw } from './noaa/gfs/gfsClient.js';
import { fetchNoaaGefsRaw } from './noaa/gefs/gefsClient.js';
import { fetchNoaaNceiRaw } from './noaa/ncei/nceiClient.js';
import { fetchCopernicusEra5Raw } from './copernicus/era5Client.js';
import { fetchNasaPowerRaw } from './nasa/power/nasaPowerClient.js';
import { fetchNasaFirmsRaw } from './nasa/firms/firmsClient.js';
import { fetchOpenAqRaw } from './openaq/openaqClient.js';
import { fetchImdRaw } from './imd/imdClient.js';
import { fetchGoogleMapsGisStatus } from './google/googleMapsClient.js';

interface HealthCacheEntry {
  reports: ProviderHealthReport[];
  timestamp: number;
}

const HEALTH_CACHE_TTL_MS = 60 * 1000; // 1 minute probe cache
const MAX_HEALTH_CACHE_ENTRIES = 20;
const healthCache = new Map<string, HealthCacheEntry>();
const healthInFlight = new Map<string, Promise<ProviderHealthReport[]>>();

export function clearProviderHealthCache(): void {
  healthCache.clear();
  healthInFlight.clear();
}

let healthMonitoringInterval: NodeJS.Timeout | null = null;
let healthMonitoringLat = 0;
let healthMonitoringLng = 0;

/**
 * Requirement F: Centralized health-check monitoring interval.
 * Reuses a single centralized timer on the backend to avoid browser client duplication.
 * Uses the last-requested location, NOT hardcoded Pune.
 */
export function startProviderHealthMonitoring(
  lat: number,
  lng: number,
  intervalMs: number = 60000
): void {
  healthMonitoringLat = lat;
  healthMonitoringLng = lng;
  if (healthMonitoringInterval) return; // Prevent duplicate polling loops
  healthMonitoringInterval = setInterval(() => {
    checkAllProvidersHealth(healthMonitoringLat, healthMonitoringLng, true).catch((err) => {
      console.warn('Scheduled provider health monitoring warning:', err);
    });
  }, intervalMs);
}

/**
 * Update the location used by the health monitoring loop without restarting it
 */
export function updateHealthMonitoringLocation(lat: number, lng: number): void {
  healthMonitoringLat = lat;
  healthMonitoringLng = lng;
}

export function stopProviderHealthMonitoring(): void {
  if (healthMonitoringInterval) {
    clearInterval(healthMonitoringInterval);
    healthMonitoringInterval = null;
  }
}

function resolveHealthMeta(
  res: PromiseSettledResult<any>,
  defaultHttpStatus: number,
  fallbackMessage: string,
  fallbackEndpointUrl: string
) {
  if (res.status === 'fulfilled') {
    const val = res.value;
    const isSuccess = val.availability === 'LIVE' || val.availability === 'DEGRADED';
    const errCode = val.errorCode ?? (!isSuccess && val.httpStatus > 0 ? getCanonicalErrorCode(val.httpStatus) : null);
    return {
      status: val.availability,
      httpStatus: val.httpStatus,
      latencyMs: val.responseTimeMs,
      errorCode: errCode,
      endpointUrl: typeof val.sourceUrl === 'string' && val.sourceUrl.trim() ? val.sourceUrl : fallbackEndpointUrl,
      message: val.errorMessage || fallbackMessage,
    };
  }
  return {
    status: 'TIMEOUT' as const,
    httpStatus: defaultHttpStatus,
    latencyMs: 0,
    errorCode: 'REQUEST_TIMEOUT',
    endpointUrl: fallbackEndpointUrl,
    message: 'Connection timed out',
  };
}

export async function checkAllProvidersHealth(
  lat: number,
  lng: number,
  forceRefresh = false
): Promise<ProviderHealthReport[]> {
  const locationKey = `${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const now = Date.now();
  if (!forceRefresh) {
    const cached = healthCache.get(locationKey);
    if (cached && now - cached.timestamp < HEALTH_CACHE_TTL_MS) {
      healthCache.delete(locationKey);
      healthCache.set(locationKey, cached);
      return cached.reports;
    }
    const existingFlight = healthInFlight.get(locationKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runProbe = async (): Promise<ProviderHealthReport[]> => {

  // Probe Open-Meteo domain models sequentially (including ERA5 archive proxy) with stagger to avoid IP burst 429
  const openMeteoRes: PromiseSettledResult<any> = await fetchOpenMeteoRaw(lat, lng)
    .then((value) => ({ status: 'fulfilled' as const, value }))
    .catch((reason) => ({ status: 'rejected' as const, reason }));

  await new Promise((r) => setTimeout(r, 150));
  const ecmwfRes: PromiseSettledResult<any> = await fetchEcmwfRaw(lat, lng)
    .then((value) => ({ status: 'fulfilled' as const, value }))
    .catch((reason) => ({ status: 'rejected' as const, reason }));

  await new Promise((r) => setTimeout(r, 150));
  const noaaGfsRes: PromiseSettledResult<any> = await fetchNoaaGfsRaw(lat, lng)
    .then((value) => ({ status: 'fulfilled' as const, value }))
    .catch((reason) => ({ status: 'rejected' as const, reason }));

  await new Promise((r) => setTimeout(r, 150));
  const noaaGefsRes: PromiseSettledResult<any> = await fetchNoaaGefsRaw(lat, lng)
    .then((value) => ({ status: 'fulfilled' as const, value }))
    .catch((reason) => ({ status: 'rejected' as const, reason }));

  await new Promise((r) => setTimeout(r, 150));
  const copernicusRes: PromiseSettledResult<any> = await fetchCopernicusEra5Raw(lat, lng)
    .then((value) => ({ status: 'fulfilled' as const, value }))
    .catch((reason) => ({ status: 'rejected' as const, reason }));

  // Probe independent domains concurrently
  const [
    noaaNceiRes,
    nasaPowerRes,
    nasaFirmsRes,
    openaqRes,
    imdRes,
    googleMapsRes,
  ] = await Promise.allSettled([
    fetchNoaaNceiRaw(lat, lng),
    fetchNasaPowerRaw(lat, lng),
    fetchNasaFirmsRaw(lat, lng),
    fetchOpenAqRaw(lat, lng),
    fetchImdRaw(lat, lng),
    fetchGoogleMapsGisStatus(lat, lng),
  ]);

  const hOpenMeteo = resolveHealthMeta(openMeteoRes, 503, 'Operational hourly NWP connected', 'https://api.open-meteo.com/v1/forecast');
  const hEcmwf = resolveHealthMeta(ecmwfRes, 503, 'Global IFS 0.25° via Open-Meteo proxy', 'https://api.open-meteo.com/v1/ecmwf');
  const hGfs = resolveHealthMeta(noaaGfsRes, 503, 'NOAA GFS 0.25° via Open-Meteo proxy', 'https://api.open-meteo.com/v1/gfs');
  const hGefs = resolveHealthMeta(noaaGefsRes, 503, 'NOAA GEFS ensemble via Open-Meteo proxy', 'https://ensemble-api.open-meteo.com/v1/ensemble');
  const hEra5 = resolveHealthMeta(copernicusRes, 503, 'ERA5 recent daily sample (T-7d via Open-Meteo archive proxy)', 'https://archive-api.open-meteo.com/v1/archive');
  const hImd = resolveHealthMeta(imdRes, 503, 'Official IMD API v1 gateway (current_wx, cityforecastloc, districtnowcast)', 'https://api.imd.gov.in/api/v1/current_wx');
  const hNasaPower = resolveHealthMeta(nasaPowerRes, 503, 'Global Horizontal Irradiance (GHI) and surface fluxes active', 'https://power.larc.nasa.gov/api/temporal/hourly/point');
  const hNcei = resolveHealthMeta(noaaNceiRes, 503, 'GHCN station observation records available', 'https://www.ncei.noaa.gov/cdo-web/api/v2/');
  const hFirms = resolveHealthMeta(nasaFirmsRes, 503, 'VIIRS 375m active thermal anomaly scanner online', 'https://firms.modaps.eosdis.nasa.gov/api/area/');
  const hOpenAq = resolveHealthMeta(openaqRes, 503, 'Ambient air quality stations reporting (OpenAQ v3)', 'https://api.openaq.org/v3/locations');
  const hGoogle = resolveHealthMeta(googleMapsRes, 503, 'GIS layer status checked', 'https://maps.googleapis.com/');

  const imdEndpoint =
    hImd.endpointUrl === 'https://api.imd.gov.in/'
      ? 'https://api.imd.gov.in/public/index.php'
      : hImd.endpointUrl;

  const reports: ProviderHealthReport[] = [
    // 1. Open-Meteo
    {
      id: 'openMeteo',
      name: 'Open-Meteo',
      role: 'Current + forecast operational feed',
      priority: 'CRITICAL',
      status: hOpenMeteo.status,
      httpStatus: hOpenMeteo.httpStatus,
      latencyMs: hOpenMeteo.latencyMs,
      errorCode: hOpenMeteo.errorCode,
      endpointUrl: hOpenMeteo.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hOpenMeteo.message,
      supportedVariables: ['Dry Bulb Temperature', 'Relative Humidity', 'Surface Pressure', 'Wind Speed', 'Solar Irradiance (GHI)'],
    },
    // 2. ECMWF IFS (proxied via Open-Meteo)
    {
      id: 'ecmwf',
      name: 'ECMWF IFS (Open-Meteo Proxy)',
      role: 'Global deterministic IFS 0.25° forecast via Open-Meteo gateway',
      priority: 'CRITICAL',
      status: hEcmwf.status,
      httpStatus: hEcmwf.httpStatus,
      latencyMs: hEcmwf.latencyMs,
      errorCode: hEcmwf.errorCode,
      endpointUrl: hEcmwf.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hEcmwf.message,
      supportedVariables: ['Temperature', 'Dew Point', 'Relative Humidity', 'Pressure', 'Wind Speed', 'Solar Irradiance (GHI)'],
    },
    // 3. NOAA GFS (proxied via Open-Meteo)
    {
      id: 'noaaGfs',
      name: 'NOAA GFS (Open-Meteo Proxy)',
      role: 'Global Forecast System 0.25° deterministic run via Open-Meteo gateway',
      priority: 'CRITICAL',
      status: hGfs.status,
      httpStatus: hGfs.httpStatus,
      latencyMs: hGfs.latencyMs,
      errorCode: hGfs.errorCode,
      endpointUrl: hGfs.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hGfs.message,
      supportedVariables: ['Temperature', 'Relative Humidity', 'Pressure', 'Wind Speed', 'Precipitation'],
    },
    // 4. NOAA GEFS (proxied via Open-Meteo)
    {
      id: 'noaaGefs',
      name: 'NOAA GEFS (Open-Meteo Proxy)',
      role: 'Global Ensemble Forecast System via Open-Meteo ensemble API',
      priority: 'CRITICAL',
      status: hGefs.status,
      httpStatus: hGefs.httpStatus,
      latencyMs: hGefs.latencyMs,
      errorCode: hGefs.errorCode,
      endpointUrl: hGefs.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hGefs.message,
      supportedVariables: ['Ensemble Mean', 'Ensemble Spread', 'Daily Tmax Distribution', 'Max/Min Bounds'],
    },
    // 5. Copernicus ERA5 (T-7d daily sample via Open-Meteo archive proxy)
    {
      id: 'copernicusEra5',
      name: 'Copernicus ERA5 (Archive Proxy)',
      role: 'Recent single-day ERA5 reanalysis sample (T-7d via Open-Meteo archive)',
      priority: 'CRITICAL',
      status: hEra5.status,
      httpStatus: hEra5.httpStatus,
      latencyMs: hEra5.latencyMs,
      errorCode: hEra5.errorCode,
      endpointUrl: hEra5.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hEra5.message,
      supportedVariables: ['Recent Daily Mean Temp (T-7d)', 'Max/Min Temp', 'Relative Humidity', 'Surface Pressure'],
    },
    // 6. IMD (India Meteorological Department)
    {
      id: 'imd',
      name: 'IMD (India Meteorological Dept)',
      role: 'Official India warnings, AWS stations & heatwave bulletins',
      priority: 'CRITICAL',
      status: hImd.status,
      httpStatus: hImd.httpStatus,
      latencyMs: hImd.latencyMs,
      errorCode: hImd.errorCode,
      endpointUrl: imdEndpoint,
      lastChecked: new Date().toISOString(),
      message: hImd.message,
      supportedVariables: ['Station Max/Min Temp', 'District Warning Color', 'Departure From Normal', 'Rainfall 24h'],
    },
    // 7. NASA POWER
    {
      id: 'nasaPower',
      name: 'NASA POWER',
      role: 'Solar irradiance & climatological meteorology',
      priority: 'HIGH',
      status: hNasaPower.status,
      httpStatus: hNasaPower.httpStatus,
      latencyMs: hNasaPower.latencyMs,
      errorCode: hNasaPower.errorCode,
      endpointUrl: hNasaPower.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hNasaPower.message,
      supportedVariables: ['Solar Radiation (W/m²)', 'Surface Pressure', 'Air Temperature', 'Wind Speed 10m'],
    },
    // 8. NOAA NCEI
    {
      id: 'noaaNcei',
      name: 'NOAA NCEI',
      role: 'Global Historical Climatology Network (GHCN-Daily)',
      priority: 'HIGH',
      status: hNcei.status,
      httpStatus: hNcei.httpStatus,
      latencyMs: hNcei.latencyMs,
      errorCode: hNcei.errorCode,
      endpointUrl: hNcei.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hNcei.message,
      supportedVariables: ['Historical Daily Max/Min', 'Extreme Percentiles', '30-Year Trend'],
    },
    // 9. NASA FIRMS
    {
      id: 'nasaFirms',
      name: 'NASA FIRMS',
      role: 'MODIS & VIIRS active fire & thermal anomaly hotspots',
      priority: 'MEDIUM',
      status: hFirms.status,
      httpStatus: hFirms.httpStatus,
      latencyMs: hFirms.latencyMs,
      errorCode: hFirms.errorCode,
      endpointUrl: hFirms.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hFirms.message,
      supportedVariables: ['Thermal Hotspots', 'Brightness Temp (K)', 'Fire Radiative Power (MW)'],
    },
    // 10. OpenAQ v3
    {
      id: 'openaq',
      name: 'OpenAQ Ambient Network (v3)',
      role: 'Real-time air quality & particulate matter',
      priority: 'MEDIUM',
      status: hOpenAq.status,
      httpStatus: hOpenAq.httpStatus,
      latencyMs: hOpenAq.latencyMs,
      errorCode: hOpenAq.errorCode,
      endpointUrl: hOpenAq.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hOpenAq.message,
      supportedVariables: ['PM2.5 (µg/m³)', 'PM10 (µg/m³)', 'Ozone O3', 'Derived AQI (CPCB PM2.5)'],
    },
    // 11. Google Maps / CARTO GIS
    {
      id: 'google',
      name: 'Google Maps & CARTO GIS',
      role: 'GIS layer support, geocoding & municipal ward boundaries',
      priority: 'HIGH',
      status: hGoogle.status,
      httpStatus: hGoogle.httpStatus,
      latencyMs: hGoogle.latencyMs,
      errorCode: hGoogle.errorCode,
      endpointUrl: hGoogle.endpointUrl,
      lastChecked: new Date().toISOString(),
      message: hGoogle.message,
      supportedVariables: ['Geocoding', 'Places', 'Thermal Routing', 'CARTO Basemap'],
    },
  ];

  healthCache.delete(locationKey);
  healthCache.set(locationKey, { reports, timestamp: Date.now() });
  while (healthCache.size > MAX_HEALTH_CACHE_ENTRIES) {
    const oldestKey = healthCache.keys().next().value;
    if (oldestKey === undefined) break;
    healthCache.delete(oldestKey);
  }
  return reports;
  };

  if (forceRefresh) {
    return runProbe();
  }
  const promise = runProbe().finally(() => {
    healthInFlight.delete(locationKey);
  });
  healthInFlight.set(locationKey, promise);
  return promise;
}
