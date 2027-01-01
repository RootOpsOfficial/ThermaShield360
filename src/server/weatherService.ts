import { WeatherCurrent, WeatherHourly, WeatherDailyForecast, DataSourceLabel } from './types.js';
import { calculateWBGT, calculateUTCI, calculateHeatIndex, categorizeThermalStress } from './thermalEngine.js';
import { getCachedProvenanceLedger } from '../services/validation/provenanceLedger.js';
import { fuseMultiSourceRecords } from '../services/fusion/multiSourceFusionEngine.js';
import {
  isOpenMeteoInCooldown,
  getOpenMeteoCooldownRemainingSeconds,
  setOpenMeteoCooldown,
} from '../services/data/openMeteoLimiter.js';
import { fetchClimatologyBaseline } from '../services/earlyWarning/climatologyBaseline.js';
import {
  classifyHeatwaveDay,
  classifyWarmNight,
  detectHeatwaveEpisode,
  heatwaveAlertCode,
  interpolateMonthlyNormal,
  regionFromElevation,
  HeatwaveAlertCode,
  HeatwaveEpisode,
  HeatwaveRegion,
  WarmNightAssessment,
  DatedAssessment,
} from './heatwaveClassifier.js';
import { DataUnavailableError, freshnessStatus, STALE_MAX_AGE_MS, DataStatus } from './dataStatus.js';

/**
 * Weather service — REAL DATA ONLY.
 *
 * Every number returned here comes from a validated provider response (Open-Meteo,
 * optionally fused with the already-ingested ECMWF / NOAA model records). When no valid
 * real data exists the function throws DataUnavailableError; it never generates values.
 * "current" is a numerical-model analysis (dataType MODEL_ANALYSIS), not a station observation.
 */

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const PROVIDER_NAME = 'Open-Meteo';
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000; // provider "current" interval is 15 min; 5 min is safe
const PARTIAL_CACHE_TTL_MS = 30 * 1000; // short TTL when climatology normals timed out / unavailable
const PAST_DAYS = 3; // for episode day-count; not shown as forecast days
const HEATWAVE_CLIMATOLOGY_THRESHOLD_C = 40;
const CLIMATOLOGY_WAIT_MS = 3500;

export interface HeatwaveMeta {
  region: HeatwaveRegion;
  regionBasis: string;
  episode: HeatwaveEpisode | null;
  alertCode: HeatwaveAlertCode;
  warmNight?: WarmNightAssessment | null;
  normalsAvailable: boolean;
  normalsSource: string | null;
  normalsReferencePeriod: string | null;
  note: string;
}

export interface WeatherResult {
  current: WeatherCurrent;
  hourly: WeatherHourly[];
  daily: WeatherDailyForecast[];
  source: DataSourceLabel;
  status: DataStatus;
  heatwave: HeatwaveMeta;
}

interface CacheEntry {
  fetchedAtMs: number;
  result: WeatherResult;
}

const cache: Map<string, CacheEntry> = new Map();
const MAX_CACHE_ENTRIES = 500;
const inFlight = new Map<string, Promise<WeatherResult>>();

function cacheGet(key: string): CacheEntry | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function cacheSet(key: string, entry: CacheEntry): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, entry);
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function decodeWeatherCode(code: number | null): string | null {
  if (code === null) return null;
  if (code === 0) return 'Clear Sky';
  if (code === 1 || code === 2) return 'Mostly Clear';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog / Haze';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed Conditions';
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function dayNameFor(dateIso: string, todayIso: string): string {
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const dMs = Date.parse(`${dateIso}T00:00:00Z`);
  const diff = Math.round((dMs - todayMs) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return DAYS[new Date(dMs).getUTCDay()];
}

function hourLabel(h: number): string {
  return h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`;
}

function windowLabel(startHour: number, endHourExclusive: number): string {
  return `${hourLabel(startHour % 24)} – ${hourLabel(endHourExclusive % 24)}`;
}

function validPlausible(temp: number, rh: number, windKmh: number, dni: number): boolean {
  return temp > -60 && temp < 60 && rh >= 0 && rh <= 100 && windKmh >= 0 && windKmh < 300 && dni >= 0 && dni < 1500;
}

interface HourPoint {
  dateIso: string;
  hour: number;
  temp: number;
  rh: number;
  windKmh: number;
  /** Global Horizontal Irradiance (shortwave_radiation, W/m²); falls back to DNI only if absent in legacy fixtures. */
  ghi: number;
  apparent: number | null;
  uv: number | null;
  wbgt: number;
  utci: number | null;
}

/** Parse + validate an Open-Meteo response. Throws DataUnavailableError(INVALID_RESPONSE). */
function parseOpenMeteo(data: any): {
  utcOffsetSeconds: number;
  elevation: number | null;
  observedAtMs: number;
  todayIso: string;
  currentHourPoint: { temp: number; rh: number; windKmh: number; ghi: number; apparent: number | null };
  currentRaw: { pressure: number | null; windDir: number | null; code: number | null };
  hours: HourPoint[];
  dailyRaw: Map<string, { tMax: number | null; tMin: number | null; feelsMax: number | null }>;
} {
  const bad = (msg: string) => new DataUnavailableError(PROVIDER_NAME, 'INVALID_RESPONSE', `Open-Meteo response invalid: ${msg}`);
  if (!data || typeof data !== 'object') throw bad('empty body');

  const c = data.current;
  const h = data.hourly;
  const d = data.daily;
  if (!c || !h || !d || !Array.isArray(h.time) || !Array.isArray(d.time)) throw bad('missing current/hourly/daily blocks');

  const utcOffsetSeconds = num(data.utc_offset_seconds);
  if (utcOffsetSeconds === null) throw bad('missing utc_offset_seconds');
  if (typeof c.time !== 'string') throw bad('missing current.time');

  const cTemp = num(c.temperature_2m);
  const cRh = num(c.relative_humidity_2m);
  const cWind = num(c.wind_speed_10m);
  // Prefer Global Horizontal Irradiance (shortwave_radiation) for horizontal surface heat-balance;
  // accept direct_normal_irradiance only if shortwave_radiation is absent.
  const cGhi = num(c.shortwave_radiation) ?? num(c.direct_normal_irradiance);
  if (cTemp === null || cRh === null || cWind === null || cGhi === null) {
    throw bad('current block lacks temperature, humidity, wind or irradiance');
  }
  if (!validPlausible(cTemp, cRh, cWind, cGhi)) throw bad('current values outside plausible range');

  // Open-Meteo returns local wall-clock time (timezone=auto) plus utc_offset_seconds.
  const observedAtMs = Date.parse(`${c.time}:00Z`) - utcOffsetSeconds * 1000;
  if (!Number.isFinite(observedAtMs)) throw bad('unparseable current.time');
  const todayIso = c.time.slice(0, 10);

  const hours: HourPoint[] = [];
  for (let i = 0; i < h.time.length; i++) {
    const t = num(h.temperature_2m?.[i]);
    const r = num(h.relative_humidity_2m?.[i]);
    const w = num(h.wind_speed_10m?.[i]);
    const s = num(h.shortwave_radiation?.[i]) ?? num(h.direct_normal_irradiance?.[i]);
    if (t === null || r === null || w === null || s === null) continue; // never substitute missing inputs
    if (!validPlausible(t, r, w, s)) continue;
    const timeStr: string = h.time[i];
    const windMs = w / 3.6;
    const wbgt = calculateWBGT(t, r, s, windMs); // converts 10m -> 2m internally
    const utci = calculateUTCI(t, r, windMs, s); // keeps 10m wind; null if OOB (e.g. wvp > 5 kPa)
    // Retain extreme-heat hours even if UTCI is OOB (wvp > 5 kPa) as long as WBGT is valid
    if (wbgt === null) continue;
    hours.push({
      dateIso: timeStr.slice(0, 10),
      hour: parseInt(timeStr.slice(11, 13), 10),
      temp: t,
      rh: r,
      windKmh: w,
      ghi: s,
      apparent: num(h.apparent_temperature?.[i]),
      uv: num(h.uv_index?.[i]),
      wbgt,
      utci,
    });
  }
  if (hours.length === 0) throw bad('no hourly record with complete inputs');

  const dailyRaw = new Map<string, { tMax: number | null; tMin: number | null; feelsMax: number | null }>();
  for (let i = 0; i < d.time.length; i++) {
    dailyRaw.set(d.time[i], {
      tMax: num(d.temperature_2m_max?.[i]),
      tMin: num(d.temperature_2m_min?.[i]),
      feelsMax: num(d.apparent_temperature_max?.[i]),
    });
  }

  return {
    utcOffsetSeconds,
    elevation: num(data.elevation),
    observedAtMs,
    todayIso,
    currentHourPoint: { temp: cTemp, rh: cRh, windKmh: cWind, ghi: cGhi, apparent: num(c.apparent_temperature) },
    currentRaw: { pressure: num(c.surface_pressure), windDir: num(c.wind_direction_10m), code: num(c.weather_code) },
    hours,
    dailyRaw,
  };
}

function peakWindow(dayHours: HourPoint[], peak: HourPoint): string {
  // Contiguous hours around the peak within 1.0 °C WBGT of the day's maximum.
  const byHour = new Map(dayHours.map((p) => [p.hour, p]));
  let start = peak.hour;
  let end = peak.hour;
  while (byHour.has(start - 1) && byHour.get(start - 1)!.wbgt >= peak.wbgt - 1.0) start--;
  while (byHour.has(end + 1) && byHour.get(end + 1)!.wbgt >= peak.wbgt - 1.0) end++;
  return windowLabel(start, end + 1);
}

async function buildResult(lat: number, lng: number, data: any, retrievedAtMs: number): Promise<WeatherResult> {
  const p = parseOpenMeteo(data);

  // Climatological normals (NASA POWER, cached 12 h). Bounded wait: if slow, departure is INDETERMINATE
  // this time and the cached baseline is used on subsequent requests.
  const climPromise = fetchClimatologyBaseline(lat, lng, HEATWAVE_CLIMATOLOGY_THRESHOLD_C).catch(() => null);
  const clim = await Promise.race([
    climPromise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), CLIMATOLOGY_WAIT_MS)),
  ]);
  const monthlyMax: Array<number | null> | null =
    clim && clim.available ? clim.monthlyNormals.map((m) => m.normalMaxTempC) : null;
  const monthlyMin: Array<number | null> | null =
    clim && clim.available && clim.monthlyNormals.some((m) => m.normalMinTempC != null)
      ? clim.monthlyNormals.map((m) => m.normalMinTempC ?? null)
      : null;

  // ---- current: validated Open-Meteo values, optionally replaced by fused model consensus ----
  let fused: ReturnType<typeof fuseMultiSourceRecords> | null = null;
  const cachedLedger = getCachedProvenanceLedger(lat, lng);
  if (cachedLedger && cachedLedger.records) {
    try {
      fused = fuseMultiSourceRecords(cachedLedger.records);
    } catch (e) {
      console.warn('[WeatherService] fusion warning:', (e as Error)?.message);
    }
  }

  const cp = p.currentHourPoint;
  const fusedTemp = num(fused?.fusedTemperatureC);
  const fusedRh = num(fused?.fusedHumidityPct);
  const fusedWindMs = num(fused?.fusedWindSpeedMs);
  const fusedSolar = num(fused?.fusedSolarRadiationWm2);
  const fusedPressure = num(fused?.fusedPressureHpa);
  const anyFused = [fusedTemp, fusedRh, fusedWindMs, fusedSolar, fusedPressure].some((v) => v !== null);
  const allFused = [fusedTemp, fusedRh, fusedWindMs, fusedSolar].every((v) => v !== null);

  const temp = fusedTemp ?? cp.temp;
  const rh = fusedRh ?? cp.rh;
  const windKmh = fusedWindMs !== null ? round1(fusedWindMs * 3.6) : cp.windKmh;
  const solar = fusedSolar ?? cp.ghi;
  const pressure = fusedPressure ?? p.currentRaw.pressure;

  const contributing = (fused?.contributingModels ?? []).map((m) => m.model || m.source).filter(Boolean);
  const providerLabel = anyFused
    ? `Multi-model fusion (${contributing.join(' + ') || 'ECMWF/NOAA'})${allFused ? '' : ` with ${PROVIDER_NAME} for unfused variables`}`
    : PROVIDER_NAME;

  const hi = calculateHeatIndex(temp, rh);
  const status = freshnessStatus(p.observedAtMs, retrievedAtMs);
  if (status === 'NOT AVAILABLE') {
    throw new DataUnavailableError(PROVIDER_NAME, 'INVALID_RESPONSE', 'Provider data is older than the freshness limit');
  }

  // UV at the current local hour, only if the provider supplied it
  const curHour = parseInt(String(data.current.time).slice(11, 13), 10);
  const uvPoint = p.hours.find((x) => x.dateIso === p.todayIso && x.hour === curHour);

  const code = p.currentRaw.code;
  const current: WeatherCurrent = {
    temp: round1(temp),
    feelsLike: hi !== null ? round1(hi) : null,
    humidity: Math.round(rh),
    windSpeed: round1(windKmh),
    windDirection: p.currentRaw.windDir,
    solarIrradiance: Math.round(solar),
    uvIndex: uvPoint?.uv ?? null,
    pressure: pressure !== null ? Math.round(pressure) : null,
    weatherCode: code,
    weatherDescription: decodeWeatherCode(code),
    source: status === 'VERIFIED' ? 'LIVE' : 'STALE',
    lastUpdated: new Date(p.observedAtMs).toISOString(),
    observedAt: new Date(p.observedAtMs).toISOString(),
    retrievedAt: new Date(retrievedAtMs).toISOString(),
    provider: providerLabel,
    dataType: 'MODEL_ANALYSIS',
    status: pressure === null || uvPoint?.uv == null ? (status === 'VERIFIED' ? 'PARTIAL' : status) : status,
    utcOffsetSeconds: p.utcOffsetSeconds,
  };

  // ---- hourly: today's local calendar day, real inputs only ----
  const todayHours = p.hours.filter((x) => x.dateIso === p.todayIso);
  const hourly: WeatherHourly[] = todayHours.map((x) => {
    const hi = calculateHeatIndex(x.temp, x.rh);
    const feels = x.apparent ?? hi;
    return {
      time: hourLabel(x.hour),
      hour: x.hour,
      temp: round1(x.temp),
      feelsLike: feels !== null ? round1(feels) : null,
      humidity: Math.round(x.rh),
      windSpeed: round1(x.windKmh),
      solarRadiation: Math.round(x.ghi),
      wbgt: x.wbgt,
      utci: x.utci,
      heatIndex: hi !== null ? round1(hi) : null,
      riskLevel: categorizeThermalStress(x.wbgt, x.utci, x.temp),
    };
  });

  // ---- daily: derived from the real hourly series; no fixed humidity / irradiance / peak window ----
  const region = regionFromElevation(p.elevation, { lat, lng });
  const assessments: DatedAssessment[] = [];
  const daily: WeatherDailyForecast[] = [];
  const dates = Array.from(p.dailyRaw.keys()).sort();

  for (const dateIso of dates) {
    const raw = p.dailyRaw.get(dateIso)!;
    const normal = monthlyMax ? interpolateMonthlyNormal(monthlyMax, dateIso) : null;
    const assessment = classifyHeatwaveDay(raw.tMax, normal, region);
    assessments.push({ date: dateIso, assessment });

    if (dateIso < p.todayIso) continue; // past days only feed episode counting
    const dayHours = p.hours.filter((x) => x.dateIso === dateIso);
    if (raw.tMax === null || raw.tMin === null || dayHours.length === 0) continue; // omit rather than invent

    const peak = dayHours.reduce((a, b) => (b.wbgt > a.wbgt ? b : a));
    const humidityAvg = Math.round(dayHours.reduce((s, x) => s + x.rh, 0) / dayHours.length);
    const solarMax = Math.round(Math.max(...dayHours.map((x) => x.ghi)));
    const risk = categorizeThermalStress(peak.wbgt, peak.utci, peak.temp);
    const cat = assessment.category;
    const hwStatus: WeatherDailyForecast['heatwaveStatus'] =
      cat === 'SEVERE_HEATWAVE' ? 'Severe Heatwave' : cat === 'HEATWAVE' ? 'Heatwave' : cat === 'INDETERMINATE' ? 'Indeterminate' : 'None';

    const validHi = dayHours
      .map((x) => calculateHeatIndex(x.temp, x.rh))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const feelsLikeMax =
      raw.feelsMax !== null
        ? round1(raw.feelsMax)
        : validHi.length > 0
        ? round1(Math.max(...validHi))
        : null;

    daily.push({
      date: dateIso,
      dayName: dayNameFor(dateIso, p.todayIso),
      tempMax: round1(raw.tMax),
      tempMin: round1(raw.tMin),
      feelsLikeMax,
      humidityAvg,
      solarRadiationMax: solarMax,
      riskLevel: risk,
      heatwaveStatus: hwStatus,
      peakPeriod: peakWindow(dayHours, peak),
      summary:
        cat === 'SEVERE_HEATWAVE'
          ? `Meets severe heat-wave criteria (${assessment.basis}). Peak WBGT ${peak.wbgt}°C.`
          : cat === 'HEATWAVE'
          ? `Meets heat-wave criteria (${assessment.basis}). Peak WBGT ${peak.wbgt}°C.`
          : cat === 'INDETERMINATE'
          ? `Heat-wave criteria cannot be evaluated: ${assessment.basis}.`
          : `Heat-wave criteria not met. Peak WBGT ${peak.wbgt}°C.`,
      wbgtMax: peak.wbgt,
      utciMax: peak.utci,
      peakHour: peak.hour,
      humidityAtPeak: Math.round(peak.rh),
      windAtPeakMs: round1(peak.windKmh / 3.6),
      normalTmaxC: assessment.normalTmaxC,
      departureC: assessment.departureC,
      heatwaveBasis: assessment.basis,
    });
  }

  if (daily.length === 0 || daily[0].date !== p.todayIso) {
    throw new DataUnavailableError(PROVIDER_NAME, 'INVALID_RESPONSE', 'Daily forecast for today could not be derived from provider data');
  }

  const episode = detectHeatwaveEpisode(assessments, p.todayIso);
  const normalsAvailable = !!monthlyMax && daily.some((x) => x.normalTmaxC !== null && x.normalTmaxC !== undefined);
  const todayRaw = p.dailyRaw.get(p.todayIso);
  const todayNormalMin = monthlyMin ? interpolateMonthlyNormal(monthlyMin, p.todayIso) : null;
  const warmNight: WarmNightAssessment | null = todayRaw
    ? classifyWarmNight(todayRaw.tMin, todayNormalMin, todayRaw.tMax, region)
    : null;

  const heatwave: HeatwaveMeta = {
    region,
    regionBasis:
      region === 'HILLY'
        ? `Elevation ${p.elevation} m >= 1000 m: hilly-terrain criteria applied`
        : region === 'COASTAL'
        ? 'Matched known Indian coastal observatory station (<= 25 km): coastal criteria applied (37°C floor)'
        : 'Plains criteria applied (default; pass explicit isCoastal flag for unlisted coastal locations)',
    episode,
    alertCode: episode ? heatwaveAlertCode(episode) : 'GREEN',
    warmNight,
    normalsAvailable,
    normalsSource: clim && clim.available ? `${clim.provider} — ${clim.dataset}` : null,
    normalsReferencePeriod: clim && clim.available ? clim.referencePeriod : null,
    note:
      'IMD numeric heat-wave criteria applied to a single model grid point. This is not an official IMD declaration; ' +
      'IMD uses station networks (2+ stations, 2 consecutive days) and its own 1991-2020 normals. Departure uses a coarse-grid NASA POWER 2001-2020 reanalysis normal ' +
      (normalsAvailable ? '(available).' : '(UNAVAILABLE — departure-based criteria are reported as indeterminate).'),
  };

  return { current, hourly, daily, source: current.source, status: current.status as DataStatus, heatwave };
}

function withStale(entry: CacheEntry, nowMs: number): WeatherResult | null {
  const observedMs = Date.parse(entry.result.current.observedAt || entry.result.current.lastUpdated);
  const age = nowMs - observedMs;
  if (!Number.isFinite(age) || age > STALE_MAX_AGE_MS) return null;
  const status: DataStatus = freshnessStatus(observedMs, nowMs) === 'VERIFIED' ? entry.result.status : 'STALE';
  const source: DataSourceLabel = status === 'STALE' ? 'STALE' : entry.result.source;
  return {
    ...entry.result,
    status,
    source,
    current: { ...entry.result.current, source, status: status },
  };
}

export async function fetchWeatherData(lat: number, lng: number): Promise<WeatherResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new DataUnavailableError(PROVIDER_NAME, 'INVALID_COORDINATES', 'Valid latitude and longitude are required');
  }

  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = cacheGet(cacheKey);
  const now = Date.now();

  if (cached) {
    // Use a short TTL when climatology normals were unavailable (e.g. cold-start NASA POWER timeout)
    // so transient timeouts recover rapidly instead of sticking INDETERMINATE for 5 minutes.
    const ttl = cached.result.heatwave.normalsAvailable ? CACHE_TTL_MS : PARTIAL_CACHE_TTL_MS;
    if (now - cached.fetchedAtMs < ttl) {
      const fresh = withStale(cached, now);
      if (fresh) return fresh;
    }
  }

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  if (isOpenMeteoInCooldown()) {
    const stale = cached ? withStale(cached, now) : null;
    if (stale) return stale;
    const wait = getOpenMeteoCooldownRemainingSeconds();
    throw new DataUnavailableError(PROVIDER_NAME, 'RATE_LIMITED', 'Weather provider rate limit; retry shortly', wait);
  }

  const promise = (async (): Promise<WeatherResult> => {
    const startedAt = Date.now();
    try {
      const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lng),
        current:
          'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure,shortwave_radiation',
        hourly:
          'temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,shortwave_radiation,uv_index',
        daily: 'temperature_2m_max,temperature_2m_min,apparent_temperature_max',
        forecast_days: '16',
        past_days: String(PAST_DAYS),
        timezone: 'auto',
      });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(`${OPEN_METEO_URL}?${params.toString()}`, { signal: controller.signal });
      } finally {
        clearTimeout(timeoutId);
      }

      if (res.status === 429) {
        const retryHeader = res.headers.get('retry-after');
        const backoffSec = retryHeader ? Math.min(60, parseInt(retryHeader, 10) || 25) : 25;
        setOpenMeteoCooldown(backoffSec);
        console.warn(`[WeatherService] Open-Meteo HTTP 429; cooldown ${backoffSec}s`);
        throw new DataUnavailableError(PROVIDER_NAME, 'RATE_LIMITED', 'Weather provider rate limit; retry shortly', backoffSec);
      }
      if (!res.ok) {
        throw new DataUnavailableError(PROVIDER_NAME, 'FAILED', `Weather provider returned HTTP ${res.status}`);
      }

      let json: any;
      try {
        json = await res.json();
      } catch {
        throw new DataUnavailableError(PROVIDER_NAME, 'INVALID_RESPONSE', 'Weather provider returned invalid JSON');
      }

      const result = await buildResult(lat, lng, json, Date.now());
      cacheSet(cacheKey, { fetchedAtMs: Date.now(), result });
      console.log(`[WeatherService] Provider=${PROVIDER_NAME} Status=${result.status} Latency=${Date.now() - startedAt}ms`);
      return result;
    } catch (err: any) {
      // Serve last valid REAL data, flagged STALE with its original timestamp. Errors are never cached as data.
      const stale = cached ? withStale(cached, Date.now()) : null;
      if (stale) {
        console.warn(`[WeatherService] Refresh failed (${err?.message}); serving STALE data from ${stale.current.observedAt}`);
        return { ...stale, status: 'STALE', source: 'STALE', current: { ...stale.current, status: 'STALE', source: 'STALE' } };
      }
      if (err instanceof DataUnavailableError) throw err;
      if (err?.name === 'AbortError') {
        throw new DataUnavailableError(PROVIDER_NAME, 'TIMEOUT', 'Weather provider timed out');
      }
      throw new DataUnavailableError(PROVIDER_NAME, 'FAILED', 'Weather provider unreachable');
    } finally {
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, promise);
  return promise;
}
