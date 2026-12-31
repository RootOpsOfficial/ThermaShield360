import { fetchWeatherData } from './weatherService.js';
import {
  calculateWBGT,
  calculateUTCI,
  calculateHeatIndex,
  categorizeThermalStress,
  calculateCompositeRiskScore,
} from './thermalEngine.js';
import { resolveWardByCoords, calculateDistanceKm } from './geoData.js';
import { fetchNearbyHealthcareFromOSM } from './healthcareService.js';
import { getMunicipalSummary } from './municipalData.js';
import { fetchClimatologyBaseline } from '../services/earlyWarning/climatologyBaseline.js';
import { fetchCopernicusEra5Raw } from '../services/data/copernicus/era5Client.js';
import { fetchSachetAlerts, matchAlertsForLocation } from '../services/data/sachet/sachetCapClient.js';
import { getImdGatewayConfigStatus } from '../services/data/imd/imdApiGateway.js';
import { AiWorkspaceRole, GroundedHeatContext } from './aiTypes.js';

const CONTEXT_CACHE_TTL_MS = 120 * 1000; // 2 min
const MAX_CONTEXT_CACHE = 100;
const contextCache = new Map<string, { ts: number; ctx: GroundedHeatContext }>();

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function getCached(key: string): GroundedHeatContext | null {
  const hit = contextCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts >= CONTEXT_CACHE_TTL_MS) {
    contextCache.delete(key);
    return null;
  }
  contextCache.delete(key);
  contextCache.set(key, hit);
  return hit.ctx;
}

function setCached(key: string, ctx: GroundedHeatContext): void {
  if (contextCache.size >= MAX_CONTEXT_CACHE) {
    const oldest = contextCache.keys().next().value;
    if (oldest !== undefined) contextCache.delete(oldest);
  }
  contextCache.set(key, { ts: Date.now(), ctx });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function buildGroundedHeatContext(params: {
  lat?: number | null;
  lng?: number | null;
  locationName?: string;
  role: AiWorkspaceRole;
}): Promise<GroundedHeatContext> {
  const hasCoords =
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng) &&
    params.lat >= -90 &&
    params.lat <= 90 &&
    params.lng >= -180 &&
    params.lng <= 180 &&
    !(params.lat === 0 && params.lng === 0);

  const lat = hasCoords ? (params.lat as number) : null;
  const lng = hasCoords ? (params.lng as number) : null;
  const cacheKey = hasCoords
    ? `${lat!.toFixed(2)}:${lng!.toFixed(2)}:${params.role}:${(params.locationName || '').trim().toLowerCase().slice(0, 40)}`
    : `nocoords:${params.role}`;

  const cached = getCached(cacheKey);
  if (cached) return cached;

  const sourcesCited = new Set<string>();
  const missingData: string[] = [];
  const imdConfig = getImdGatewayConfigStatus();

  // No coordinates: still answer safely with official/general context and ZERO fabricated numbers
  if (!hasCoords || lat === null || lng === null) {
    const ctx: GroundedHeatContext = {
      location: {
        hasCoordinates: false,
        lat: null,
        lng: null,
        name: params.locationName?.trim() || 'No location selected',
        city: null,
        state: null,
        profileAvailable: false,
        curatedWardNote: null,
        builtDensityPct: null,
        treeCanopyPct: null,
        uhiOffsetDegC: null,
        vulnerabilityIndex: null,
      },
      current: {
        available: false,
        tempC: null,
        humidityPct: null,
        windSpeedKmh: null,
        solarIrradianceWm2: null,
        pressureHpa: null,
        feelsLikeC: null,
        wbgtC: null,
        utciC: null,
        heatIndexC: null,
        thermalCategory: null,
        riskScore: null,
        peakPeriod: null,
        observedOrValidAt: null,
        source: null,
      },
      forecast: {
        daysLoaded: 0,
        maxTempNext5DaysC: null,
        heatwaveDaysNext5: 0,
        heatwaveSummary: 'Select a city or ward to load forecast and heatwave criteria.',
      },
      historical: {
        climatologyAvailable: false,
        climatologySource: null,
        currentMonthNormalMaxC: null,
        currentMonthNormalMinC: null,
        annualPeakMonth: null,
        annualPeakMaxC: null,
        departureFromNormalC: null,
        era5RecentDate: null,
        era5RecentMeanTempC: null,
        era5Note: 'Select a location to retrieve NASA POWER 20-yr normals and ERA5 T-7d.',
      },
      officialWarnings: {
        sachetStatus: 'NOT_CHECKED_NO_LOCATION',
        sachetMatchedCount: 0,
        sachetHeadlines: [],
        imdConfigured: imdConfig.configured,
        imdStatusNote: imdConfig.configured
          ? 'IMD gateway configured (requires allowlisted static IPv4 on host).'
          : 'IMD gateway credentials not configured.',
      },
      nearbyHealthcare: [],
      roleSummary: {
        role: params.role,
        summaryLine: 'General safety guidance mode (no location coordinates selected).',
        notes: ['Ask about hydration, heat illness signs, NIOSH/ISO 7243 principles, or select a city for live data.'],
      },
      sourcesCited: [],
      missingData: ['Location coordinates (select a city/ward or enable GPS for live weather & historical comparison)'],
      assembledAtIso: new Date().toISOString(),
    };
    setCached(cacheKey, ctx);
    return ctx;
  }

  // Ward resolution (strictly within 8 km; never borrow Pune for distant coordinates!)
  const nearestWard = resolveWardByCoords(lat, lng);
  const distKm = calculateDistanceKm(lat, lng, nearestWard.center[0], nearestWard.center[1]);
  const isCuratedMatch = distKm <= 8 && nearestWard.profileAvailable !== false && nearestWard.vulnerabilityIndex !== null;
  const resolvedName =
    params.locationName?.trim() ||
    (isCuratedMatch ? nearestWard.name : `Location (${lat.toFixed(3)}°N, ${lng.toFixed(3)}°E)`);

  // Fetch live, historical, warning, and hospital context in parallel with strict timeouts
  const [weatherSettled, climSettled, era5Settled, sachetSettled, hospSettled] = await Promise.allSettled([
    withTimeout(fetchWeatherData(lat, lng), 6500, 'weather'),
    withTimeout(fetchClimatologyBaseline(lat, lng, 38.5), 5500, 'climatology'),
    withTimeout(fetchCopernicusEra5Raw(lat, lng), 5500, 'era5'),
    withTimeout(fetchSachetAlerts({ heatOnly: true }), 5500, 'sachet'),
    withTimeout(fetchNearbyHealthcareFromOSM(lat, lng, 6000), 5000, 'healthcare'),
  ]);

  let current: GroundedHeatContext['current'] = {
    available: false,
    tempC: null,
    humidityPct: null,
    windSpeedKmh: null,
    solarIrradianceWm2: null,
    pressureHpa: null,
    feelsLikeC: null,
    wbgtC: null,
    utciC: null,
    heatIndexC: null,
    thermalCategory: null,
    riskScore: null,
    peakPeriod: null,
    observedOrValidAt: null,
    source: null,
  };
  let forecast: GroundedHeatContext['forecast'] = {
    daysLoaded: 0,
    maxTempNext5DaysC: null,
    heatwaveDaysNext5: 0,
    heatwaveSummary: 'Forecast data currently unavailable.',
  };

  let rawWeatherForMunicipal: Parameters<typeof getMunicipalSummary>[0] | null = null;
  let rawDailyForMunicipal: Parameters<typeof getMunicipalSummary>[1] | null = null;

  if (weatherSettled.status === 'fulfilled') {
    const w = weatherSettled.value;
    rawWeatherForMunicipal = w.current;
    rawDailyForMunicipal = w.daily;
    sourcesCited.add('Open-Meteo (model analysis & forecast)');
    const windMs = w.current.windSpeed / 3.6;
    const wbgt = calculateWBGT(w.current.temp, w.current.humidity, w.current.solarIrradiance, windMs);
    const utci = calculateUTCI(w.current.temp, w.current.humidity, windMs, w.current.solarIrradiance);
    const hi = calculateHeatIndex(w.current.temp, w.current.humidity);
    const category = categorizeThermalStress(wbgt, utci, w.current.temp);
    const istHour = new Date().getUTCHours() + 5; // approximate IST hour (fine for coarse screening context)
    const vuln = isCuratedMatch ? nearestWard.vulnerabilityIndex : null;
    const uhi = isCuratedMatch ? nearestWard.uhiOffsetDegC : null;
    const score = calculateCompositeRiskScore(wbgt, utci, vuln, ((istHour % 24) + 24) % 24, uhi);

    current = {
      available: true,
      tempC: w.current.temp,
      humidityPct: w.current.humidity,
      windSpeedKmh: w.current.windSpeed,
      solarIrradianceWm2: w.current.solarIrradiance,
      pressureHpa: w.current.pressure ?? null,
      feelsLikeC: w.current.feelsLike ?? null,
      wbgtC: wbgt,
      utciC: utci,
      heatIndexC: hi,
      thermalCategory: category,
      riskScore: score.available ? score.score : null,
      peakPeriod: null,
      observedOrValidAt: w.current.observedAt ?? w.current.lastUpdated ?? null,
      source: 'Open-Meteo (model analysis)',
    };

    const next5 = (w.daily || []).slice(0, 5);
    const max5 = next5.reduce<number | null>((acc, d) => {
      if (typeof d.tempMax !== 'number' || !Number.isFinite(d.tempMax)) return acc;
      return acc === null ? d.tempMax : Math.max(acc, d.tempMax);
    }, null);
    const hwDays = next5.filter((d) =>
      typeof d.heatwaveStatus === 'string' && /heatwave/i.test(d.heatwaveStatus)
    ).length;

    forecast = {
      daysLoaded: w.daily?.length ?? 0,
      maxTempNext5DaysC: max5,
      heatwaveDaysNext5: hwDays,
      heatwaveSummary:
        hwDays >= 2
          ? `Model-derived: ${hwDays} day(s) in next 5 days meet IMD numeric heatwave criteria (not an official IMD declaration).`
          : hwDays === 1
          ? 'Model-derived single-day watch: 1 day meets numeric threshold (does not satisfy IMD 2-day persistence).'
          : 'No heatwave threshold breach projected in next 5 days (model-derived).',
    };
  } else {
    missingData.push('Live Open-Meteo weather & forecast');
  }

  let historical: GroundedHeatContext['historical'] = {
    climatologyAvailable: false,
    climatologySource: null,
    currentMonthNormalMaxC: null,
    currentMonthNormalMinC: null,
    annualPeakMonth: null,
    annualPeakMaxC: null,
    departureFromNormalC: null,
    era5RecentDate: null,
    era5RecentMeanTempC: null,
    era5Note: 'ERA5 recent sample unavailable.',
  };

  if (climSettled.status === 'fulfilled' && climSettled.value.available) {
    const cb = climSettled.value;
    sourcesCited.add('NASA POWER (2001–2020 MERRA-2 monthly climatology)');
    const monthIdx = new Date().getUTCMonth();
    const curMonth = (cb.monthlyNormals || []).find((m) => m.monthIndex === monthIdx) ?? null;
    // Compare same-basis daily maximums (today's forecast max vs 20-yr monthly mean daily max),
    // never instantaneous nighttime air temperature vs daily maximum normal.
    const todayForecastMaxC =
      weatherSettled.status === 'fulfilled' &&
      typeof weatherSettled.value.daily?.[0]?.tempMax === 'number' &&
      Number.isFinite(weatherSettled.value.daily[0].tempMax)
        ? weatherSettled.value.daily[0].tempMax
        : null;
    const departure =
      todayForecastMaxC !== null && curMonth && typeof curMonth.normalMaxTempC === 'number'
        ? Math.round((todayForecastMaxC - curMonth.normalMaxTempC) * 10) / 10
        : null;

    historical = {
      ...historical,
      climatologyAvailable: true,
      climatologySource: 'NASA POWER 2001–2020 MERRA-2 (NOT IMD 1991–2020 station normals)',
      currentMonthNormalMaxC: curMonth?.normalMaxTempC ?? null,
      currentMonthNormalMinC: curMonth?.normalMinTempC ?? null,
      annualPeakMonth: cb.annualPeakMonth ?? null,
      annualPeakMaxC: cb.annualPeakNormalMaxC ?? null,
      departureFromNormalC: departure,
    };
  } else {
    missingData.push('NASA POWER 20-year monthly climatology');
  }

  if (era5Settled.status === 'fulfilled' && era5Settled.value.rawData) {
    const e = era5Settled.value.rawData;
    if (typeof e.baselineMeanTempC === 'number' && Number.isFinite(e.baselineMeanTempC)) {
      sourcesCited.add('Copernicus ERA5 T-7d (Open-Meteo archive proxy)');
      historical.era5RecentDate = e.reanalysisRunDate || null;
      historical.era5RecentMeanTempC = Math.round(e.baselineMeanTempC * 10) / 10;
      historical.era5Note = 'Single-day T-7d ERA5 reanalysis sample via Open-Meteo archive proxy (not a 30-yr normal).';
    }
  } else {
    missingData.push('ERA5 T-7d archive proxy sample');
  }

  let officialWarnings: GroundedHeatContext['officialWarnings'] = {
    sachetStatus: 'UNAVAILABLE',
    sachetMatchedCount: 0,
    sachetHeadlines: [],
    imdConfigured: imdConfig.configured,
    imdStatusNote: imdConfig.configured
      ? 'IMD gateway configured (returns 403/502 when host egress IP is not statically allowlisted).'
      : 'IMD gateway not configured.',
  };

  if (sachetSettled.status === 'fulfilled') {
    const sr = sachetSettled.value;
    sourcesCited.add(`NDMA SACHET CAP v1.2 (${sr.status})`);
    const matched = matchAlertsForLocation(sr.alerts, lat, lng);
    officialWarnings = {
      ...officialWarnings,
      sachetStatus: sr.status,
      sachetMatchedCount: matched.length,
      sachetHeadlines: matched.slice(0, 3).map((a) => a.headline || a.event || 'Official CAP Alert'),
    };
  } else {
    missingData.push('NDMA SACHET CAP v1.2 official alert feed');
  }

  let nearbyHealthcare: GroundedHeatContext['nearbyHealthcare'] = [];
  if (hospSettled.status === 'fulfilled' && Array.isArray(hospSettled.value)) {
    if (hospSettled.value.length > 0) sourcesCited.add('OpenStreetMap / Google Places Healthcare');
    nearbyHealthcare = hospSettled.value.slice(0, 3).map((h) => ({
      name: h.name,
      distanceKm: typeof h.distanceKm === 'number' ? Math.round(h.distanceKm * 10) / 10 : null,
      type: h.type || 'Healthcare Facility',
    }));
  } else {
    missingData.push('Nearby healthcare facilities');
  }

  // Role-specific context (strictly zero private staff PII / unauthenticated phone/email)
  let roleSummary: GroundedHeatContext['roleSummary'] = {
    role: params.role,
    summaryLine: 'Citizen thermal safety & hydration guidance grounded in live telemetry.',
    notes: [],
  };

  if (params.role === 'worker') {
    const band =
      current.wbgtC === null
        ? 'WBGT unavailable'
        : current.wbgtC >= 32
        ? 'Extreme Heat Stress Band (WBGT >= 32°C)'
        : current.wbgtC >= 30
        ? 'High Heat Stress Band (WBGT 30–31.9°C)'
        : current.wbgtC >= 28
        ? 'Elevated Band (WBGT 28–29.9°C)'
        : 'Lower/Moderate Screening Band (WBGT < 28°C)';
    roleSummary = {
      role: 'worker',
      summaryLine: `NIOSH / ISO 7243 reference screening: ${band}.`,
      notes: ['General screening reference only — defer to certified on-site WBGT and safety officers.'],
    };
  } else if (params.role === 'healthcare') {
    roleSummary = {
      role: 'healthcare',
      summaryLine: 'Hospital heat preparedness & triage context (hospitalization/mortality forecasts unavailable without validated feed).',
      notes: ['Private staff contact numbers are intentionally excluded from AI context.'],
    };
  } else if (params.role === 'municipal') {
    if (rawWeatherForMunicipal && rawDailyForMunicipal) {
      try {
        const ms = getMunicipalSummary(rawWeatherForMunicipal, rawDailyForMunicipal);
        roleSummary = {
          role: 'municipal',
          summaryLine: `Municipal grid monitoring ${ms.totalWardsCount} wards; ${ms.highRiskWardsCount} high-risk ward(s); current risk ${ms.currentHeatRisk}.`,
          notes: ['Ward UHI/vulnerability profiles are curated estimates, not live sensor readings.'],
        };
      } catch {
        roleSummary = {
          role: 'municipal',
          summaryLine: 'Municipal summary unavailable for this request.',
          notes: [],
        };
      }
    }
  } else if (params.role === 'disaster') {
    roleSummary = {
      role: 'disaster',
      summaryLine: `EOC regional overview — NDMA SACHET (${officialWarnings.sachetStatus}), ${officialWarnings.sachetMatchedCount} matching official alert(s).`,
      notes: ['Health impact & shelter shortfall counts remain NOT AVAILABLE without authorized authority feeds.'],
    };
  }

  const ctx: GroundedHeatContext = {
    location: {
      hasCoordinates: true,
      lat,
      lng,
      name: resolvedName,
      city: isCuratedMatch ? nearestWard.city ?? null : null,
      state: isCuratedMatch ? nearestWard.state ?? null : null,
      profileAvailable: isCuratedMatch,
      curatedWardNote: isCuratedMatch
        ? 'Curated ward estimate (NOT a live ground sensor reading).'
        : 'Outside curated ward dataset — population, vulnerability, and UHI are unavailable.',
      builtDensityPct: isCuratedMatch ? nearestWard.builtDensityPct : null,
      treeCanopyPct: isCuratedMatch ? nearestWard.treeCanopyPct : null,
      uhiOffsetDegC: isCuratedMatch ? nearestWard.uhiOffsetDegC : null,
      vulnerabilityIndex: isCuratedMatch ? nearestWard.vulnerabilityIndex : null,
    },
    current,
    forecast,
    historical,
    officialWarnings,
    nearbyHealthcare,
    roleSummary,
    sourcesCited: Array.from(sourcesCited),
    missingData,
    assembledAtIso: new Date().toISOString(),
  };

  setCached(cacheKey, ctx);
  return ctx;
}
