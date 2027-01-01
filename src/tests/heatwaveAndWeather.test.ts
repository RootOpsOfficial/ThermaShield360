/**
 * Offline tests for:
 *   1. IMD heat-wave criteria classifier + episode detection + climatology interpolation
 *   2. Data-status freshness rules
 *   3. weatherService: validation, derivation from real hourly data, STALE-on-failure, errors never cached,
 *      rate-limit handling, and the guarantee that NO synthetic weather is ever returned.
 *
 * The Open-Meteo responses below are TEST FIXTURES built to Open-Meteo's documented response schema.
 * They are NOT live data and are not used by the application. Live-API verification is a separate step.
 *
 * Run: npx tsx src/tests/heatwaveAndWeather.test.ts
 */
import assert from 'node:assert/strict';
import {
  classifyHeatwaveDay,
  classifyWarmNight,
  detectHeatwaveEpisode,
  heatwaveAlertCode,
  heatwaveAlertStage,
  interpolateMonthlyNormal,
  isKnownIndianCoastalCoordinate,
  regionFromElevation,
  DatedAssessment,
} from '../server/heatwaveClassifier.js';
import { fuseMultiSourceRecords } from '../services/fusion/multiSourceFusionEngine.js';
import { freshnessStatus, DataUnavailableError } from '../server/dataStatus.js';
import { fetchWeatherData } from '../server/weatherService.js';
import { clearOpenMeteoCooldown } from '../services/data/openMeteoLimiter.js';
import { getCitizenAlerts, mapAlertHistoryRows } from '../server/intelligenceEngine.js';
import { compositeRiskBreakdown, calculateCompositeRiskScore } from '../server/thermalEngine.js';

let passed = 0;
let failed = 0;
const pending: Promise<void>[] = [];
function test(name: string, fn: () => void | Promise<void>) {
  const run = (async () => {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (e: any) {
      failed++;
      console.log(`  FAIL  ${name}\n        ${e?.message}`);
    }
  })();
  pending.push(run);
  return run;
}

// ---------------------------------------------------------------- classifier
async function classifierTests() {
  console.log('\n[heat-wave classifier]');
  await test('plains: Tmax 41.5 with departure 5.0 => HEATWAVE', () => {
    const r = classifyHeatwaveDay(41.5, 36.5, 'PLAINS');
    assert.equal(r.category, 'HEATWAVE');
    assert.equal(r.departureC, 5);
  });
  await test('plains: departure 7.0 => SEVERE', () => assert.equal(classifyHeatwaveDay(43.5, 36.5, 'PLAINS').category, 'SEVERE_HEATWAVE'));
  await test('plains: Tmax 45.2 with no normal => HEATWAVE (absolute criterion)', () =>
    assert.equal(classifyHeatwaveDay(45.2, null, 'PLAINS').category, 'HEATWAVE'));
  await test('plains: Tmax 47.1 with no normal => SEVERE (absolute criterion)', () =>
    assert.equal(classifyHeatwaveDay(47.1, null, 'PLAINS').category, 'SEVERE_HEATWAVE'));
  await test('plains: Tmax 41 with no normal => INDETERMINATE (never guessed)', () =>
    assert.equal(classifyHeatwaveDay(41, null, 'PLAINS').category, 'INDETERMINATE'));
  await test('plains: Tmax 39.9 even with large departure => NONE (below 40 C minimum)', () =>
    assert.equal(classifyHeatwaveDay(39.9, 30, 'PLAINS').category, 'NONE'));
  await test('plains: Tmax 41 with departure 4.0 => NONE', () => assert.equal(classifyHeatwaveDay(41, 37, 'PLAINS').category, 'NONE'));
  await test('plains: Tmax 36 with no normal => NONE (cannot qualify regardless of normal)', () =>
    assert.equal(classifyHeatwaveDay(36, null, 'PLAINS').category, 'NONE'));
  await test('coastal: Tmax 37.5 with departure 5 => HEATWAVE', () =>
    assert.equal(classifyHeatwaveDay(37.5, 32.5, 'COASTAL').category, 'HEATWAVE'));
  await test('coastal station lookup: Mumbai maps to COASTAL; Pune stays PLAINS', () => {
    assert.equal(isKnownIndianCoastalCoordinate(19.076, 72.8777), true);
    assert.equal(regionFromElevation(14, { lat: 19.076, lng: 72.8777 }), 'COASTAL');
    assert.equal(regionFromElevation(560, { lat: 18.5204, lng: 73.8567 }), 'PLAINS');
    assert.equal(regionFromElevation(14, { isCoastal: true }), 'COASTAL');
  });
  await test('unrounded departure: 40.0 vs 33.55 (raw 6.45) => HEATWAVE, not SEVERE; 33.5 (6.5) => SEVERE', () => {
    const hw = classifyHeatwaveDay(40.0, 33.55, 'PLAINS');
    assert.equal(hw.category, 'HEATWAVE');
    assert.equal(hw.departureC, 6.5); // rounded for display only
    assert.equal(classifyHeatwaveDay(40.0, 33.5, 'PLAINS').category, 'SEVERE_HEATWAVE');
  });
  await test('warm night: IMD criteria gated by daytime Tmax regional floor', () => {
    assert.equal(classifyWarmNight(29.0, 24.0, 41.0, 'PLAINS').category, 'WARM_NIGHT');
    assert.equal(classifyWarmNight(31.0, 24.0, 41.0, 'PLAINS').category, 'SEVERE_WARM_NIGHT');
    assert.equal(classifyWarmNight(29.0, 24.0, 38.0, 'PLAINS').category, 'NONE');
    assert.equal(classifyWarmNight(null, 24.0, 41.0, 'PLAINS').category, 'INDETERMINATE');
  });
  await test('fusion: single-day ERA5 reanalysis archive never yields a climatologicalAnomalyDegC', () => {
    const baseRecord: any = {
      recordId: 'r1',
      id: 'r1',
      timestamp: '2026-04-02T06:00:00Z',
      latitude: 18.52,
      longitude: 73.85,
      temperatureC: 36.0,
      relativeHumidityPercent: 40,
      windSpeedMs: 3.0,
      solarRadiationWm2: 750,
      dewPointC: 20.1,
      surfacePressureHpa: 950,
      source: 'ECMWF IFS',
      provider: 'ECMWF',
      dataset: 'IFS',
      model: 'IFS-0.25',
      run: '2026-04-02T00:00:00Z',
      issuedAt: '2026-04-02T00:00:00Z',
      validTime: '2026-04-02T06:00:00Z',
      forecastLeadHours: 0,
      sourceLatitude: 18.5,
      sourceLongitude: 73.75,
      spatialMethod: 'BILINEAR',
      spatialDistanceKm: 5,
      resolution: '0.25 deg',
      dataType: 'FORECAST',
      sourceRole: 'OPERATIONAL_FORECAST',
      retrievedAt: '2026-04-02T06:00:00Z',
      qualityStatus: 'VALID',
      validationStatus: 'VERIFIED',
      availability: 'LIVE',
      errorCode: null,
    };
    const era5SingleDay: any = {
      ...baseRecord,
      recordId: 'era5-1',
      id: 'era5-1',
      source: 'ERA5',
      sourceRole: 'REANALYSIS',
      dataType: 'REANALYSIS',
      temperatureC: 27.5,
    };
    const fused = fuseMultiSourceRecords([baseRecord, era5SingleDay]);
    assert.equal(fused.climatologicalAnomalyDegC, null);
  });
  await test('hilly: Tmax 31 with departure 5 => HEATWAVE', () => assert.equal(classifyHeatwaveDay(31, 26, 'HILLY').category, 'HEATWAVE'));
  await test('null Tmax => INDETERMINATE', () => assert.equal(classifyHeatwaveDay(null, 35, 'PLAINS').category, 'INDETERMINATE'));
  await test('elevation >= 1000 m => HILLY, else PLAINS', () => {
    assert.equal(regionFromElevation(1500), 'HILLY');
    assert.equal(regionFromElevation(560), 'PLAINS');
    assert.equal(regionFromElevation(null), 'PLAINS');
  });

  const mk = (date: string, cat: 'NONE' | 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'INDETERMINATE'): DatedAssessment => ({
    date,
    assessment: { category: cat, tmaxC: 40, normalTmaxC: 35, departureC: 5, region: 'PLAINS', basis: 'test' },
  });

  await test('episode: counts past days, forecast continuation and two-day rule', () => {
    const series = [mk('2026-04-01', 'HEATWAVE'), mk('2026-04-02', 'HEATWAVE'), mk('2026-04-03', 'SEVERE_HEATWAVE'), mk('2026-04-04', 'HEATWAVE'), mk('2026-04-05', 'NONE')];
    const ep = detectHeatwaveEpisode(series, '2026-04-03')!;
    assert.equal(ep.dayOfEpisode, 3);
    assert.equal(ep.forecastContinuationDays, 1);
    assert.equal(ep.episodeLengthDays, 4);
    assert.equal(ep.meetsTwoDayCondition, true);
    assert.equal(heatwaveAlertCode(ep), 'RED');
  });
  await test('episode: single qualifying day does not meet the two-day condition (YELLOW watch)', () => {
    const series = [mk('2026-04-01', 'NONE'), mk('2026-04-02', 'HEATWAVE'), mk('2026-04-03', 'NONE')];
    const ep = detectHeatwaveEpisode(series, '2026-04-02')!;
    assert.equal(ep.episodeLengthDays, 1);
    assert.equal(ep.meetsTwoDayCondition, false);
    assert.equal(heatwaveAlertCode(ep), 'YELLOW');
    assert.equal(heatwaveAlertStage(ep), 'WATCH');
  });
  await test('episode: upcoming run found and mapped to YELLOW when within 5 days', () => {
    const series = [mk('2026-04-01', 'NONE'), mk('2026-04-02', 'NONE'), mk('2026-04-03', 'NONE'), mk('2026-04-04', 'HEATWAVE'), mk('2026-04-05', 'SEVERE_HEATWAVE')];
    const ep = detectHeatwaveEpisode(series, '2026-04-01')!;
    assert.deepEqual(ep.upcoming, { startDate: '2026-04-04', leadDays: 3, lengthDays: 2, peakCategory: 'SEVERE_HEATWAVE' });
    assert.equal(heatwaveAlertCode(ep), 'YELLOW');
  });
  await test('episode: GREEN only when criteria evaluated and not met', () => {
    const ep = detectHeatwaveEpisode([mk('2026-04-01', 'NONE'), mk('2026-04-02', 'NONE')], '2026-04-01')!;
    assert.equal(heatwaveAlertCode(ep), 'GREEN');
  });
  await test('episode: INDETERMINATE today is never GREEN', () => {
    const ep = detectHeatwaveEpisode([mk('2026-04-01', 'INDETERMINATE'), mk('2026-04-02', 'NONE')], '2026-04-01')!;
    assert.equal(heatwaveAlertCode(ep), 'YELLOW');
  });

  await test('climatology interpolation: mid-month equals the monthly value; boundary blends neighbours', () => {
    const n = [30, 32, 36, 39, 41, 38, 32, 31, 32, 33, 32, 30];
    assert.equal(interpolateMonthlyNormal(n, '2026-04-16'), 39); // mid-April ~ April value
    const a = interpolateMonthlyNormal(n, '2026-04-30')!; // between April (39) and May (41)
    assert.ok(a > 39 && a < 41, `expected blend, got ${a}`);
    assert.equal(interpolateMonthlyNormal([...n.slice(0, 3), null, ...n.slice(4)], '2026-04-16'), null);
  });
}

// ---------------------------------------------------------------- freshness
async function statusTests() {
  console.log('\n[data status]');
  const now = Date.now();
  await test('fresh <= 90 min => VERIFIED; <= 6 h => STALE; older => NOT AVAILABLE', () => {
    assert.equal(freshnessStatus(now - 10 * 60000, now), 'VERIFIED');
    assert.equal(freshnessStatus(now - 3 * 3600000, now), 'STALE');
    assert.equal(freshnessStatus(now - 9 * 3600000, now), 'NOT AVAILABLE');
  });
}

// ---------------------------------------------------------------- weather service
const OFFSET = 19800; // IST
const pad = (n: number) => String(n).padStart(2, '0');
function localIso(utcMs: number, offsetSec: number, withMinutes = false): string {
  const d = new Date(utcMs + offsetSec * 1000);
  const base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}`;
  return withMinutes ? `${base}:${pad(Math.floor(d.getUTCMinutes() / 15) * 15)}` : `${base}:00`;
}

/** Builds an Open-Meteo-shaped response. dayMax(i) gives the max temp for day index i (0 = first returned day = today-3). */
function fixture(nowMs: number, dayMax: (i: number) => number, opts: { currentAgeMs?: number; dropHumidityAt?: number } = {}) {
  const startLocalMidnight = Date.parse(localIso(nowMs, OFFSET).slice(0, 10) + 'T00:00:00Z') - OFFSET * 1000 - 3 * 86400000;
  const times: string[] = [], temp: number[] = [], rh: (number | null)[] = [], wind: number[] = [], dni: number[] = [], app: number[] = [], uv: number[] = [];
  const dTime: string[] = [], dMax: number[] = [], dMin: number[] = [], dApp: number[] = [];
  const days = 19;
  for (let d = 0; d < days; d++) {
    const tMax = dayMax(d);
    dTime.push(localIso(startLocalMidnight + d * 86400000, OFFSET).slice(0, 10));
    dMax.push(tMax);
    dMin.push(tMax - 14);
    dApp.push(tMax + 3);
    for (let h = 0; h < 24; h++) {
      const ms = startLocalMidnight + (d * 24 + h) * 3600000;
      times.push(localIso(ms, OFFSET));
      const c = Math.cos(((h - 15) / 24) * 2 * Math.PI);
      const t = tMax - 7 + 7 * c; // peaks at tMax at 15:00
      temp.push(Math.round(t * 10) / 10);
      const hh = d * 24 + h;
      rh.push(opts.dropHumidityAt === hh ? null : Math.round(50 - 22 * c));
      wind.push(6 + 4 * Math.max(0, c));
      dni.push(h >= 6 && h <= 18 ? Math.round(900 * Math.sin(((h - 6) / 12) * Math.PI)) : 0);
      app.push(t + 2);
      uv.push(h >= 7 && h <= 17 ? 8 : 0);
    }
  }
  const cur = nowMs - (opts.currentAgeMs ?? 5 * 60000);
  const curH = Number(localIso(cur, OFFSET).slice(11, 13));
  return {
    latitude: 18.52,
    longitude: 73.85,
    utc_offset_seconds: OFFSET,
    elevation: 560,
    current: {
      time: localIso(cur, OFFSET, true),
      interval: 900,
      temperature_2m: 36.4,
      relative_humidity_2m: 31,
      apparent_temperature: 36,
      precipitation: 0,
      weather_code: 1,
      wind_speed_10m: 9.4,
      wind_direction_10m: 250,
      surface_pressure: 947.2,
      direct_normal_irradiance: curH >= 6 && curH <= 18 ? 780 : 0,
    },
    hourly: { time: times, temperature_2m: temp, relative_humidity_2m: rh, apparent_temperature: app, wind_speed_10m: wind, direct_normal_irradiance: dni, uv_index: uv },
    daily: { time: dTime, temperature_2m_max: dMax, temperature_2m_min: dMin, apparent_temperature_max: dApp },
  };
}

type FetchImpl = (url: any, init?: any) => Promise<Response>;
const realFetch = globalThis.fetch;
function mockFetch(handler: FetchImpl) {
  (globalThis as any).fetch = ((url: any, init?: any) => {
    const u = String(url);
    if (u.includes('power.larc.nasa.gov') || u.includes('nasa')) {
      // Climatology provider unreachable in these tests => departure criteria must be INDETERMINATE, never guessed
      return Promise.resolve(new Response('unavailable', { status: 503 }));
    }
    return handler(url, init);
  }) as any;
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

async function weatherTests() {
  console.log('\n[weatherService]');
  const now = Date.now();
  let lat = 10.0; // unique coordinates per test so the module cache never leaks between tests
  const nextLat = () => (lat += 1);

  await test('invalid coordinates => INVALID_COORDINATES, no network call', async () => {
    let called = 0;
    mockFetch(async () => { called++; return json({}); });
    await assert.rejects(() => fetchWeatherData(NaN, 73), (e: any) => e instanceof DataUnavailableError && e.code === 'INVALID_COORDINATES');
    await assert.rejects(() => fetchWeatherData(95, 73), (e: any) => e.code === 'INVALID_COORDINATES');
    assert.equal(called, 0);
  });

  await test('valid response: real values, provenance, derived (not fixed) daily fields', async () => {
    mockFetch(async () => json(fixture(now, (i) => 38 + (i === 8 ? 8 : 0)))); // day index 8 = today+5 => 46 C
    const w = await fetchWeatherData(nextLat(), 73.85);
    assert.equal(w.current.temp, 36.4);
    assert.equal(w.current.source, 'LIVE');
    assert.equal(w.current.provider, 'Open-Meteo');
    assert.equal(w.current.dataType, 'MODEL_ANALYSIS');
    assert.ok(w.current.observedAt && w.current.retrievedAt);
    assert.ok(Math.abs(Date.parse(w.current.observedAt!) - (now - 5 * 60000)) < 15 * 60000, 'observedAt must be provider time converted from local time + offset');
    assert.equal(w.current.pressure, 947);
    assert.equal(w.daily.length, 16, 'past days must not appear in the forecast list');
    assert.equal(w.daily[0].dayName, 'Today');
    assert.equal(w.daily[1].dayName, 'Tomorrow');
    // fixed legacy values must be gone
    assert.notEqual(w.daily[0].peakPeriod, '12:30 PM – 4:30 PM');
    assert.ok(w.daily.some((d) => d.humidityAvg !== 42), 'humidityAvg must be derived from hourly data');
    assert.ok(w.daily.every((d) => d.solarRadiationMax === 900 || d.solarRadiationMax < 900), 'irradiance max derived from hourly');
    assert.ok(typeof w.daily[0].wbgtMax === 'number' && typeof w.daily[0].utciMax === 'number');
    // heat-wave: 46 C on plains meets the absolute criterion with no normal available
    const hot = w.daily.find((d) => d.tempMax >= 45)!;
    assert.equal(hot.heatwaveStatus, 'Heatwave');
    // 38 C days cannot be evaluated for departure when normals are unavailable? (38 < 40 => NONE)
    assert.equal(w.daily[0].heatwaveStatus, 'None');
    assert.equal(w.heatwave.normalsAvailable, false);
    assert.equal(w.heatwave.episode?.upcoming?.leadDays, 5);
    assert.equal(w.hourly.length, 24);
  });

  await test('hours with a missing input are skipped, never defaulted', async () => {
    // drop humidity for hour index (3 days past * 24 + today's 10:00)
    mockFetch(async () => json(fixture(now, () => 37, { dropHumidityAt: 3 * 24 + 10 })));
    const w = await fetchWeatherData(nextLat(), 73.85);
    assert.equal(w.hourly.length, 23);
    assert.ok(!w.hourly.some((h) => h.hour === 10));
  });

  await test('missing required current field => INVALID_RESPONSE (no invented value)', async () => {
    const bad: any = fixture(now, () => 37);
    delete bad.current.direct_normal_irradiance;
    mockFetch(async () => json(bad));
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'INVALID_RESPONSE');
  });

  await test('implausible values => INVALID_RESPONSE', async () => {
    const bad: any = fixture(now, () => 37);
    bad.current.relative_humidity_2m = 180;
    mockFetch(async () => json(bad));
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'INVALID_RESPONSE');
  });

  await test('invalid JSON => INVALID_RESPONSE', async () => {
    mockFetch(async () => new Response('<html>nope</html>', { status: 200 }));
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'INVALID_RESPONSE');
  });

  await test('HTTP 500 => FAILED; errors are not cached as data', async () => {
    const l = nextLat();
    mockFetch(async () => new Response('x', { status: 500 }));
    await assert.rejects(() => fetchWeatherData(l, 73.85), (e: any) => e.code === 'FAILED');
    mockFetch(async () => json(fixture(now, () => 37)));
    const w = await fetchWeatherData(l, 73.85); // the very same coordinates now succeed => nothing bad was cached
    assert.equal(w.current.source, 'LIVE');
  });

  await test('HTTP 429 => RATE_LIMITED with Retry-After and shared cooldown (no further provider calls)', async () => {
    clearOpenMeteoCooldown();
    let calls = 0;
    mockFetch(async () => { calls++; return new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }); });
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'RATE_LIMITED' && e.retryAfterSec === 30);
    const before = calls;
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'RATE_LIMITED');
    assert.equal(calls, before, 'cooldown must prevent additional provider requests');
    clearOpenMeteoCooldown();
  });

  await test('refresh failure after a good fetch => STALE with ORIGINAL timestamp (never synthetic)', async () => {
    clearOpenMeteoCooldown();
    const l = nextLat();
    mockFetch(async () => json(fixture(now, () => 37)));
    const first = await fetchWeatherData(l, 73.85);
    const originalObserved = first.current.observedAt;
    const realNow = Date.now;
    (Date as any).now = () => realNow() + 10 * 60000; // past the 5-minute cache TTL
    try {
      mockFetch(async () => new Response('down', { status: 503 }));
      const second = await fetchWeatherData(l, 73.85);
      assert.equal(second.status, 'STALE');
      assert.equal(second.source, 'STALE');
      assert.equal(second.current.observedAt, originalObserved);
      assert.equal(second.current.temp, first.current.temp);
    } finally {
      (Date as any).now = realNow;
    }
  });

  await test('provider data older than the freshness limit => unavailable, not served', async () => {
    mockFetch(async () => json(fixture(now, () => 37, { currentAgeMs: 9 * 3600000 })));
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e instanceof DataUnavailableError);
  });

  await test('network failure with no cache => FAILED (no fallback weather)', async () => {
    mockFetch(async () => { throw new Error('ECONNRESET'); });
    await assert.rejects(() => fetchWeatherData(nextLat(), 73.85), (e: any) => e.code === 'FAILED');
  });
}

// ---------------------------------------------------------------- alerts & history
async function alertTests() {
  console.log('\n[alerts]');
  const ward: any = { id: 'w', name: 'Test Ward', zone: 'Z', city: 'Pune', center: [0, 0], bounds: [], population: 1, vulnerableCount: 1, treeCanopyPct: 20, builtDensityPct: 70, vulnerabilityIndex: 50, uhiOffsetDegC: 1.5, highRiskAreas: [], lowRiskAreas: [] };
  const ctx = { humidity: 30, solarIrradiance: 700, observedAt: new Date().toISOString(), provider: 'Open-Meteo' };

  await test('Low risk and no heat-wave => NO alerts (previously 4 fixed alerts always shown)', () => {
    assert.deepEqual(getCitizenAlerts('Low', ward, 28, { ...ctx, wbgt: 22, utci: 26 }), []);
  });
  await test('unavailable thermal inputs => NO alerts', () => {
    assert.deepEqual(getCitizenAlerts('Extreme', ward, 40, { ...ctx, wbgt: null, utci: null }), []);
  });
  await test('Extreme risk => alerts use real numbers, never claim IMD, no fabricated confidence', () => {
    const alerts = getCitizenAlerts('Extreme', ward, 44.2, { ...ctx, wbgt: 33.1, utci: 43.5 });
    assert.ok(alerts.length >= 2);
    const text = JSON.stringify(alerts);
    assert.ok(text.includes('33.1') && text.includes('43.5'));
    for (const a of alerts) {
      assert.equal(a.confidence, undefined);
      assert.ok(!/Updated \d+ (mins?|hour)/.test(a.issuedAt), 'no fabricated "updated N minutes ago"');
      assert.ok(!/^India Meteorological Department/.test(a.dataSource));
    }
    assert.ok(!text.includes('Sensor Array') && !text.includes('48.5°C') && !text.includes('34.0°C'));
  });
  await test('heat-wave alert states it is model-derived and not an IMD declaration', () => {
    const alerts = getCitizenAlerts('High', ward, 44, {
      ...ctx, wbgt: 30, utci: 39,
      heatwave: { todayCategory: 'HEATWAVE', basis: 'Tmax >= 40 C and departure >= 4.5 C', dayOfEpisode: 2, episodeLengthDays: 3, upcoming: null },
    });
    const hw = alerts.find((a) => a.id === 'alert-hw-1')!;
    assert.ok(hw.dataSource.includes('not an official IMD warning'));
  });
  await test('alert history returns only real stored records, ended ones only; empty stays empty', () => {
    assert.deepEqual(mapAlertHistoryRows([]), []);
    const rows = [
      { id: '1', severity: 'High', lifecycle_status: 'Active', what: 'a', where_location: 'x', why_reason: 'y' },
      { id: '2', severity: 'Critical', lifecycle_status: 'Resolved', what: 'b', where_location: 'x', why_reason: 'y', issuing_authority: 'PMC', dispatched_at: '2026-04-02T05:00:00Z' },
    ];
    const h = mapAlertHistoryRows(rows);
    assert.equal(h.length, 1);
    assert.equal(h[0].id, '2');
    assert.equal(h[0].dataSource, 'PMC');
  });
}

// ---------------------------------------------------------------- risk breakdown
async function riskTests() {
  console.log('\n[composite risk]');
  await test('risk drivers breakdown sums to the composite score (explanation is the real arithmetic)', () => {
    for (const [wbgt, vi, hr, uhi] of [[30.2, 62, 14, 1.8], [24, 40, 20, 0], [35, 90, 12, 2.4], [21, 10, 3, 1]] as const) {
      const b = compositeRiskBreakdown(wbgt, vi, hr, uhi);
      const sum = Math.round(b.components.reduce((a, c) => a + c.points, 0));
      const { score } = calculateCompositeRiskScore(wbgt, 30, vi, hr, uhi);
      assert.equal(score, Math.min(100, Math.max(5, sum)));
    }
  });
  await test('exposure scales multiplicatively with hazard: mild winter midday stays below High, extreme heat is Extreme', () => {
    const mild = calculateCompositeRiskScore(25.8, null, 58, 13, 1.8);
    assert.equal(mild.available, true);
    assert.ok(mild.score < 55 && mild.level !== 'High' && mild.level !== 'Extreme', `expected <55 / non-High, got ${mild.score} (${mild.level})`);
    const extreme = calculateCompositeRiskScore(34.5, null, 70, 14, 0);
    assert.equal(extreme.available, true);
    assert.equal(extreme.level, 'Extreme');
    assert.equal(extreme.score, 91);
    const coolPartial = compositeRiskBreakdown(22, null, 13, 0);
    const expPts = coolPartial.components.find((c) => c.key === 'exposure')?.points ?? -1;
    assert.equal(expPts, 0);
  });
}

async function engineTests() {
  console.log('\n[thermal engine integrity]');
  const te = await import('../server/thermalEngine.js');
  await test('composite score: missing thermal input is NOT a "Low" assessment', () => {
    const r = te.calculateCompositeRiskScore(null, null, 50, 14, 1);
    assert.equal(r.available, false);
  });
  await test('composite score: missing ward vulnerability gives a partial (re-normalised) score, not a borrowed value', () => {
    const full = te.calculateCompositeRiskScore(30, 36, 60, 13, 1.5);
    const part = te.calculateCompositeRiskScore(30, 36, null, 13, null);
    assert.equal(part.partial, true);
    assert.equal(full.partial, false);
    const b = te.compositeRiskBreakdown(30, null, 13, null);
    assert.ok(!b.components.some((c) => c.key === 'vulnerability'));
    assert.equal(part.score, Math.min(100, Math.max(5, Math.round(b.components.reduce((a, c) => a + c.points, 0)))));
  });
  await test('heat index matches NWS reference (90°F/70% RH ≈ 105.9°F ≈ 41.1°C) within 1°C', () => {
    const hi = te.calculateHeatIndex(32.2, 70) as unknown as number;
    assert.ok(Math.abs(hi - 41.1) <= 1.0, `got ${hi}`);
  });
  await test('WBGT rises with humidity and with solar load (monotonic sanity)', () => {
    const a = te.calculateWBGT(34, 30, 300, 2) as number;
    const b = te.calculateWBGT(34, 70, 300, 2) as number;
    const c = te.calculateWBGT(34, 30, 800, 2) as number;
    assert.ok(b > a && c > a);
  });
}

async function disasterTests() {
  console.log('\n[disaster registry sanitizer]');
  const { REGIONAL_JURISDICTIONS } = await import('../data/disasterData.js');
  const { ALL_INDIA_REGIONAL_JURISDICTIONS } = await import('../data/allIndiaDisasterService.js');
  await test('no jurisdiction exposes invented metrics, alerts, tasks or IMD attribution', () => {
    const all = [...REGIONAL_JURISDICTIONS, ...ALL_INDIA_REGIONAL_JURISDICTIONS];
    assert.ok(all.length > 0);
    for (const j of all) {
      assert.equal(j.alerts.length, 0);
      assert.equal(j.responseTasks.length, 0);
      assert.equal(j.coordinationStatus, null);
      assert.equal(j.summary.regionalHeatStatus.currentPeakTempC, null);
      assert.equal(j.summary.healthImpact, null);
      assert.ok(!/IMD/i.test(j.weatherSource), `weatherSource must not claim IMD: ${j.weatherSource}`);
      for (const a of j.areas) {
        assert.equal(a.temperatureC, null);
        assert.equal(a.wbgtC, null);
        assert.equal(a.healthImpact, null);
        assert.equal(a.protectionShortfall, null);
        assert.ok(Number.isFinite(a.geoCenter.lat) && Number.isFinite(a.geoCenter.lng));
      }
    }
  });
}

(async () => {
  try {
    await engineTests();
    await disasterTests();
    await classifierTests();
    await statusTests();
    await weatherTests();
    await alertTests();
    await riskTests();
  } finally {
    (globalThis as any).fetch = realFetch;
  }
  await Promise.all(pending);
  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
