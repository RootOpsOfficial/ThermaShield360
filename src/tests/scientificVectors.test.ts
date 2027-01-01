/**
 * Offline Scientific Reference-Vector Test Suite (zero network calls).
 *
 * Verifies exact formulas, validity bounds, unit adjustments, timezone indexing,
 * and single-source fusion semantics introduced in Wave 1 (`e2f3352`).
 *
 * Run (requires Node 22+ and tsx):
 *   npx tsx src/tests/scientificVectors.test.ts
 */
import assert from 'node:assert/strict';
import {
  calculateWetBulbTemp,
  calculateHeatIndex,
  calculateSaturationVapourPressureHpa,
  calculateUTCIPolynomial,
  evaluateUTCIWithStatus,
  calculateTraceableUTCI,
  calculateTraceableWBGT,
  calculateTraceableHeatIndex,
  calculateWBGT,
  wind10mTo2m,
  categorizeThermalStress,
} from '../server/thermalEngine.js';
import {
  calculateDewPoint,
  calculateRhFromDewPoint,
  kmhToMs,
} from '../services/normalization/unitConverter.js';
import {
  parseLocalWallTimeToUtcIso,
  findCurrentLocalHourIndex,
} from '../services/data/openMeteoLimiter.js';
import { fuseMultiSourceRecords } from '../services/fusion/multiSourceFusionEngine.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${err?.message}`);
  }
}

function approx(actual: number | null, expected: number, tol: number, label: string) {
  assert.ok(actual !== null && Number.isFinite(actual), `${label}: expected number ≈ ${expected}, got ${actual}`);
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

console.log('\n[Stull 2011 wet-bulb temperature]');
test('reference values inside valid domain', () => {
  approx(calculateWetBulbTemp(20, 50), 13.7, 0.1, 'Tw(20,50)');
  approx(calculateWetBulbTemp(35, 50), 26.6, 0.1, 'Tw(35,50)');
});
test('out-of-domain inputs return null (RH outside [5,99], T outside [-20,50])', () => {
  assert.equal(calculateWetBulbTemp(45, 100), null);
  assert.equal(calculateWetBulbTemp(45, 2), null);
  assert.equal(calculateWetBulbTemp(-25, 50), null);
  assert.equal(calculateWetBulbTemp(55, 50), null);
});

console.log('\n[NOAA/NWS two-step Heat Index]');
test('matches NWS Steadman-average gate and Rothfusz reference vectors', () => {
  approx(calculateHeatIndex(26.6, 90), 29.6, 0.1, 'HI(26.6,90)');
  approx(calculateHeatIndex(27.0, 0), 26.4, 0.1, 'HI(27.0,0)');
  approx(calculateHeatIndex(32.2, 70), 41.0, 0.1, 'HI(32.2,70)');
  approx(calculateHeatIndex(40.0, 10), 36.7, 0.1, 'HI(40.0,10)');
});
test('invalid humidity returns null and traceable wrapper marks OUT_OF_BOUNDS', () => {
  assert.equal(calculateHeatIndex(35, 105), null);
  assert.equal(calculateHeatIndex(35, -5), null);
  const tr = calculateTraceableHeatIndex(35, 105);
  assert.equal(tr.output, null);
  assert.equal(tr.validationStatus, 'OUT_OF_BOUNDS');
});

console.log('\n[ITS-90 saturation vapour pressure (Hardy 1998)]');
test('matches published saturation vapour pressure points in hPa', () => {
  approx(calculateSaturationVapourPressureHpa(0), 6.112, 0.01, 'es(0)');
  approx(calculateSaturationVapourPressureHpa(30), 42.470, 0.02, 'es(30)');
  approx(calculateSaturationVapourPressureHpa(40), 73.853, 0.02, 'es(40)');
  approx(calculateSaturationVapourPressureHpa(100), 1014.18, 0.5, 'es(100)');
});

console.log('\n[UTCI polynomial (Bröde et al. 2012 / COST Action 730)]');
test('reference vectors inside valid domain match within 0.06°C (rounded to 0.1°C) and poly within 0.05°C', () => {
  approx(evaluateUTCIWithStatus(20, 50, 0.5, 20, true).value, 19.85, 0.06, 'UTCI(20,20,0.5,50%)');
  approx(evaluateUTCIWithStatus(30, 50, 1.0, 30, true).value, 30.31, 0.06, 'UTCI(30,30,1.0,50%)');
  approx(evaluateUTCIWithStatus(30, 50, 1.0, 60, true).value, 37.92, 0.06, 'UTCI(30,60,1.0,50%)');
  approx(evaluateUTCIWithStatus(40, 50, 2.0, 60, true).value, 47.69, 0.06, 'UTCI(40,60,2.0,50%)');
  // Direct unrounded polynomial checks (wvp in kPa)
  const wvp20 = (calculateSaturationVapourPressureHpa(20) * 0.5) / 10;
  approx(calculateUTCIPolynomial(20, 20, 0.5, wvp20), 19.85, 0.05, 'poly(20,20,0.5,50%)');
  const wvp30 = (calculateSaturationVapourPressureHpa(30) * 0.5) / 10;
  approx(calculateUTCIPolynomial(30, 30, 1.0, wvp30), 30.31, 0.05, 'poly(30,30,1,50%)');
});
test('out-of-bounds inputs emit OUT_OF_BOUNDS and null instead of exploding', () => {
  assert.deepEqual(
    { v: evaluateUTCIWithStatus(35, 50, 40, 35, true).value, s: evaluateUTCIWithStatus(35, 50, 40, 35, true).status },
    { v: null, s: 'OUT_OF_BOUNDS' }
  );
  assert.deepEqual(
    { v: evaluateUTCIWithStatus(35, 50, 0, 35, true).value, s: evaluateUTCIWithStatus(35, 50, 0, 35, true).status },
    { v: null, s: 'OUT_OF_BOUNDS' }
  );
  // 42°C / 80% RH => wvp ≈ 6.57 kPa > 5.0 kPa limit
  assert.deepEqual(
    { v: evaluateUTCIWithStatus(42, 80, 1.0, 52, true).value, s: evaluateUTCIWithStatus(42, 80, 1.0, 52, true).status },
    { v: null, s: 'OUT_OF_BOUNDS' }
  );
  assert.deepEqual(
    { v: evaluateUTCIWithStatus(55, 20, 2.0, 55, true).value, s: evaluateUTCIWithStatus(55, 20, 2.0, 55, true).status },
    { v: null, s: 'OUT_OF_BOUNDS' }
  );
  const tr = calculateTraceableUTCI(42, 80, 1.0, 52, [], true);
  assert.equal(tr.output, null);
  assert.equal(tr.validationStatus, 'OUT_OF_BOUNDS');
});
test('dusk solar irradiance equal to air temp (Ta=35, GHI=35) is VALID and uses GHI, not shortcut MRT=Ta', () => {
  const res = evaluateUTCIWithStatus(35, 50, 2.0, 35, false);
  assert.equal(res.status, 'VALID');
  assert.ok(res.value !== null && res.value > 36.0);
});

console.log('\n[wind10mTo2m & WBGT]');
test('logarithmic 10m -> 2m wind ratio decreases monotonically with roughness z0', () => {
  const r003 = wind10mTo2m(5.0, 0.03);
  const r01 = wind10mTo2m(5.0, 0.1);
  const r05 = wind10mTo2m(5.0, 0.5);
  const r10 = wind10mTo2m(5.0, 1.0);
  assert.ok(r003 > r01 && r01 > r05 && r05 > r10 && r10 > 0);
  approx(r01, 3.253, 0.01, 'u2m(5.0, z0=0.1)');
  assert.equal(wind10mTo2m(0, 0.1), 0);
});
test('WBGT returns null/OUT_OF_BOUNDS on invalid RH and omits Liljegren label', () => {
  assert.equal(calculateWBGT(42, 100, 800, 2.5), null);
  const tr = calculateTraceableWBGT(42, 100, 800, 2.5);
  assert.equal(tr.output, null);
  assert.equal(tr.validationStatus, 'OUT_OF_BOUNDS');
  assert.ok(tr.method.includes('NOT Liljegren 2008'));
});

console.log('\n[categorizeThermalStress]');
test('returns UNKNOWN when both indices are null; COST 730 Extreme requires UTCI > 46°C', () => {
  assert.equal(categorizeThermalStress(null, null), 'UNKNOWN');
  // UTCI=43 with moderate WBGT=25 must NOT be labelled Extreme under COST 730 (>46°C)
  assert.equal(categorizeThermalStress(25, 43, 35), 'High');
  assert.equal(categorizeThermalStress(25, 47, 35), 'Extreme');
  // Valid WBGT still classifies when UTCI is null (e.g. wvp > 5 kPa extreme humid heat)
  assert.equal(categorizeThermalStress(33.5, null, 41), 'Extreme');
});

console.log('\n[unitConverter]');
test('calculateDewPoint validates bounds and kmhToMs keeps full precision', () => {
  approx(calculateDewPoint(30, 50), 18.4, 0.1, 'Td(30,50)');
  assert.equal(calculateDewPoint(30, 0), null);
  assert.equal(calculateDewPoint(30, -10), null);
  assert.equal(calculateDewPoint(30, 105), null);
  assert.equal(calculateDewPoint(65, 50), null);
  approx(calculateRhFromDewPoint(30, 18.4), 50, 1, 'RH(30,18.4)');
  assert.ok(Math.abs(kmhToMs(10) - 10 / 3.6) < 1e-12);
});

console.log('\n[timezone helpers (openMeteoLimiter)]');
test('parseLocalWallTimeToUtcIso converts IST (+19800s) including midnight rollover', () => {
  assert.equal(parseLocalWallTimeToUtcIso('2026-04-15T12:00', 19800), '2026-04-15T06:30:00.000Z');
  // 02:30 IST on Apr 16 => 21:00 UTC on Apr 15
  assert.equal(parseLocalWallTimeToUtcIso('2026-04-16T02:30', 19800), '2026-04-15T21:00:00.000Z');
  assert.equal(parseLocalWallTimeToUtcIso('2026-04-15T06:30:00Z', 19800), '2026-04-15T06:30:00.000Z');
});
test('findCurrentLocalHourIndex matches grid-cell IST hour including UTC/IST day boundary', () => {
  const times = ['2026-04-15T23:00', '2026-04-16T00:00', '2026-04-16T01:00', '2026-04-16T02:00'];
  // 2026-04-15T19:00:00Z + 5h30m = 2026-04-16T00:30 IST => index 1
  const nowMs = Date.parse('2026-04-15T19:00:00Z');
  assert.equal(findCurrentLocalHourIndex(times, 19800, nowMs), 1);
});

console.log('\n[single-source fusion semantics]');
test('single active model yields SINGLE_SOURCE and null confidenceScorePct (never 80%)', () => {
  const single: any = {
    recordId: 's1',
    id: 's1',
    timestamp: '2026-04-15T06:00:00Z',
    latitude: 18.52,
    longitude: 73.85,
    temperatureC: 35.2,
    relativeHumidityPercent: 38,
    windSpeedMs: 3.1,
    solarRadiationWm2: 720,
    dewPointC: 18.8,
    surfacePressureHpa: 948,
    source: 'ECMWF IFS',
    provider: 'ECMWF',
    dataset: 'IFS',
    model: 'IFS-0.25',
    run: '2026-04-15T00:00:00Z',
    issuedAt: '2026-04-15T00:00:00Z',
    validTime: '2026-04-15T06:00:00Z',
    forecastLeadHours: 0,
    sourceLatitude: 18.5,
    sourceLongitude: 73.75,
    spatialMethod: 'BILINEAR',
    spatialDistanceKm: 5,
    resolution: '0.25 deg',
    dataType: 'FORECAST',
    sourceRole: 'OPERATIONAL_FORECAST',
    retrievedAt: '2026-04-15T06:00:00Z',
    qualityStatus: 'VALID',
    validationStatus: 'VERIFIED',
    availability: 'LIVE',
    errorCode: null,
  };
  const fused = fuseMultiSourceRecords([single]);
  assert.equal(fused.agreementMatrix.agreementLevel, 'SINGLE_SOURCE');
  assert.equal(fused.agreementMatrix.agreementScorePct, null);
  assert.equal(fused.agreementMatrix.confidenceScorePct, null);
});

test('MAD outlier rejection drops extreme outlier only when 3+ operational models are present', () => {
  const makeRec = (id: string, source: string, temp: number): any => ({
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
    dataType: 'FORECAST',
    sourceRole: 'OPERATIONAL_FORECAST',
    retrievedAt: '2026-04-15T06:00:00Z',
    qualityStatus: 'VALID',
    validationStatus: 'VERIFIED',
    availability: 'LIVE',
    errorCode: null,
  });

  const fused = fuseMultiSourceRecords([
    makeRec('m1', 'ECMWF IFS', 35.0),
    makeRec('m2', 'NOAA GFS', 35.4),
    makeRec('m3', 'Test Outlier', 49.0),
  ]);
  assert.equal(fused.agreementMatrix.outliersRejected?.length, 1);
  assert.equal(fused.agreementMatrix.outliersRejected?.[0].source, 'Test Outlier');
  assert.equal(fused.agreementMatrix.agreementScorePct, fused.agreementMatrix.confidenceScorePct);
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
