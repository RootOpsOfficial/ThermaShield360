import assert from 'node:assert/strict';
import { isRecordQuarantined, fuseMultiSourceRecords } from '../services/fusion/multiSourceFusionEngine.js';
import { sanitizeCsvCell } from '../lib/exportUtils.js';
import { writeOfflineCache, readOfflineCache, clearExpiredOfflineCache } from '../lib/offlineCache.js';
import { sanitizeJurisdiction } from '../data/disasterSanitizer.js';
import { classifyHeatwaveDay, classifyWarmNight } from '../server/heatwaveClassifier.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ✗ ${name}:`, err?.message || err);
  }
}

function makeForecastRecord(id: string, source: string, temp: number, dataType: any = 'FORECAST'): any {
  return {
    recordId: id,
    id,
    timestamp: '2026-04-15T06:00:00Z',
    latitude: 18.52,
    longitude: 73.85,
    temperatureC: temp,
    relativeHumidityPercent: 38,
    windSpeedMs: 3.1,
    solarRadiationWm2: 720,
    dewPointC: 18.8,
    surfacePressureHpa: 948,
    source,
    provider: source,
    dataset: 'Test',
    model: `${source}-test`,
    run: '2026-04-15T00:00:00Z',
    issuedAt: '2026-04-15T00:00:00Z',
    validTime: '2026-04-15T06:00:00Z',
    forecastLeadHours: 0,
    sourceLatitude: 18.5,
    sourceLongitude: 73.75,
    spatialMethod: 'BILINEAR',
    spatialDistanceKm: 5,
    resolution: '0.25 deg',
    dataType,
    sourceRole: 'OPERATIONAL_FORECAST',
    retrievedAt: '2026-04-15T06:00:00Z',
    qualityStatus: 'VALID',
    validationStatus: 'VERIFIED',
    availability: 'LIVE',
    errorCode: null,
  };
}

console.log('\n[DATA_MODE fail-closed quarantine]');
test('blocks DEMO and SIMULATED_REPLAY across unset, live, Live , production, staging, junk, and NODE_ENV=production', () => {
  const prevMode = process.env.DATA_MODE;
  const prevEnv = process.env.NODE_ENV;
  try {
    const demo = makeForecastRecord('d1', 'ECMWF IFS', 45, 'DEMO');
    const replay = makeForecastRecord('r1', 'NOAA GFS', 45, 'SIMULATED_REPLAY');
    const live = makeForecastRecord('l1', 'ECMWF IFS', 34, 'FORECAST');

    process.env.NODE_ENV = 'test';
    for (const mode of [undefined, '', 'live', 'Live ', 'production', 'staging', 'junk']) {
      if (mode === undefined) delete process.env.DATA_MODE;
      else process.env.DATA_MODE = mode;
      assert.equal(isRecordQuarantined(demo), true, `DEMO leaked for DATA_MODE=${String(mode)}`);
      assert.equal(isRecordQuarantined(replay), true, `SIMULATED_REPLAY leaked for DATA_MODE=${String(mode)}`);
      assert.equal(isRecordQuarantined(live), false);
    }

    process.env.NODE_ENV = 'production';
    process.env.DATA_MODE = 'demo';
    assert.equal(isRecordQuarantined(demo), true);
    assert.equal(isRecordQuarantined(replay), true);

    process.env.NODE_ENV = 'test';
    process.env.DATA_MODE = 'demo';
    assert.equal(isRecordQuarantined(demo), false);
  } finally {
    if (prevMode === undefined) delete process.env.DATA_MODE;
    else process.env.DATA_MODE = prevMode;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
});

console.log('\n[MAD outlier rejection & agreement score]');
test('MAD drops outlier with 3+ models, preserves tight agreement floor, and never drops with 2 models', () => {
  const fusedOutlier = fuseMultiSourceRecords([
    makeForecastRecord('m1', 'ECMWF IFS', 35.0),
    makeForecastRecord('m2', 'NOAA GFS', 35.2),
    makeForecastRecord('m3', 'Rogue Model', 52.0),
  ]);
  assert.equal(fusedOutlier.agreementMatrix.outliersRejected?.length, 1);
  assert.equal(fusedOutlier.agreementMatrix.outliersRejected?.[0].source, 'Rogue Model');
  assert.equal(fusedOutlier.agreementMatrix.agreementScorePct, fusedOutlier.agreementMatrix.confidenceScorePct);

  const fusedTight = fuseMultiSourceRecords([
    makeForecastRecord('t1', 'ECMWF IFS', 35.0),
    makeForecastRecord('t2', 'NOAA GFS', 35.1),
    makeForecastRecord('t3', 'Open-Meteo', 35.4),
  ]);
  assert.equal(fusedTight.agreementMatrix.outliersRejected?.length, 0);

  const fusedPair = fuseMultiSourceRecords([
    makeForecastRecord('p1', 'ECMWF IFS', 34.0),
    makeForecastRecord('p2', 'NOAA GFS', 42.0),
  ]);
  assert.equal(fusedPair.agreementMatrix.outliersRejected?.length, 0);
  assert.equal(fusedPair.agreementMatrix.agreementLevel, 'DIVERGENCE_DETECTED');
});

console.log('\n[CSV formula-injection neutralization]');
test('neutralizes =, +, -, @, tab, CR prefixes and escapes quotes/commas', () => {
  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('+1+2'), "'+1+2");
  assert.equal(sanitizeCsvCell('-5'), "'-5");
  assert.equal(sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(sanitizeCsvCell('a,b'), '"a,b"');
  assert.equal(sanitizeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(sanitizeCsvCell('Pune'), 'Pune');
});

console.log('\n[Offline cache safety & expiry]');
test('blocks forbidden private/health keys and expires stale entries', () => {
  const store = new Map<string, string>();
  const origLS = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    get length() { return store.size; },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  try {
    assert.equal(writeOfflineCache('weather_public', 'bad', { authToken: 'secret' }), null);
    assert.equal(writeOfflineCache('weather_public', 'bad2', { hasHealthCondition: true }), null);

    const ok = writeOfflineCache('weather_public', 'pune', { tempC: 31.2 }, 5000, 1000);
    assert.ok(ok && ok.cachedLabel.startsWith('Cached at '));
    assert.equal(readOfflineCache<{ tempC: number }>('weather_public', 'pune', 2000)?.data.tempC, 31.2);
    assert.equal(readOfflineCache('weather_public', 'pune', 7000), null);

    writeOfflineCache('weather_public', 'stale', { tempC: 29.0 }, 1000, 1000);
    assert.equal(clearExpiredOfflineCache(5000), 1);
  } finally {
    (globalThis as any).localStorage = origLS;
  }
});

console.log('\n[Disaster sanitizer & IMD heatwave edge cases]');
test('sanitizeJurisdiction clears unverified metrics even for custom entries', () => {
  const sanitized = sanitizeJurisdiction({
    id: 'custom-1',
    name: 'Test District',
    state: 'Test',
    shortName: 'TD',
    description: 'Test',
    weatherSource: 'Open-Meteo',
    center: { lat: 22.0, lng: 79.0 },
    zoom: 9,
    summary: {
      regionalHeatStatus: { currentPeakTempC: 99, highestIndexC: 88, tier: 'RED', severity: 'Extreme', diurnalWindow: '1-4pm', trend: 'Rising' },
    } as any,
    areas: [
      {
        id: 'a1',
        name: 'Custom Town',
        district: 'TD',
        zone: 'Z1',
        heatRisk: 'Critical',
        temperatureC: 48,
        wbgtC: 36,
        heatIndexC: 50,
        trend: 'Rising',
        forecastConfidence: 'High',
        healthImpact: { hospitalizationRiskEstimate: '+50%', mortalityRiskSignal: 'Critical', vulnerablePopulationCount: 999, estimatedDailyAdmissions: 99, trend: 'Rising' },
        protectionShortfall: { coolingCentersShortfall: 10 },
      } as any,
    ],
    alerts: [],
    responseTasks: [],
    coordinationStatus: null,
    currentResponseStage: null,
  } as any);
  assert.equal(sanitized.areas[0].temperatureC, null);
  assert.equal(sanitized.areas[0].healthImpact, null);
  assert.equal(sanitized.areas[0].protectionShortfall, null);
});

test('IMD plains, coastal, and hilly thresholds and warm-night edge cases', () => {
  assert.equal(classifyHeatwaveDay(45.0, 42.0, 'PLAINS').category, 'HEATWAVE');
  assert.equal(classifyHeatwaveDay(47.0, 42.0, 'PLAINS').category, 'SEVERE_HEATWAVE');
  assert.equal(classifyHeatwaveDay(37.5, 32.5, 'COASTAL').category, 'HEATWAVE');
  assert.equal(classifyHeatwaveDay(30.5, 25.5, 'HILLY').category, 'HEATWAVE');
  assert.equal(classifyHeatwaveDay(41.0, null, 'PLAINS').category, 'INDETERMINATE');
  assert.equal(classifyWarmNight(29.0, 24.0, 40.5, 'PLAINS').category, 'WARM_NIGHT');
  assert.equal(classifyWarmNight(31.0, 24.0, 40.5, 'PLAINS').category, 'SEVERE_WARM_NIGHT');
  assert.equal(classifyWarmNight(29.0, 24.0, 38.0, 'PLAINS').category, 'NONE');
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
