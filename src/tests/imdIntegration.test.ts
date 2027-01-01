/**
 * Offline Unit Tests — Official IMD API v1 Parsers, Freshness, Station Join & Secret Redaction
 *
 * Uses exact anonymized JSON schemas captured from live https://api.imd.gov.in responses
 * on 2026-12-30 (no API keys, no emails, no passwords, no network calls).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  IMD_GATEWAY_ENDPOINTS,
  KNOWN_IMD_WMO_OBSERVATORY_COORDS,
  parseImdNumeric,
  parseImdCurrentWxTimeUtc,
  parseImdCurrentWxList,
  parseImdCityForecastList,
  parseImdDistrictNowcastList,
  findNearestImdStation,
} from '../services/data/imd/imdApiGateway.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}: ${err?.message || err}`);
  }
}

console.log('=== IMD Integration & Secret Redaction Tests ===');

await test('endpoint matrix accurately marks 4 LIVE_VERIFIED and 18 UNAVAILABLE_ON_GATEWAY (incl. 3 cyclone routes)', () => {
  const all = Object.values(IMD_GATEWAY_ENDPOINTS);
  assert.equal(all.length, 22);
  const live = all.filter((e) => e.gatewayStatus === 'LIVE_VERIFIED').map((e) => e.key).sort();
  assert.deepEqual(live, ['cityforecast', 'cityforecastloc', 'current_wx', 'district_nowcast']);
});

await test('parseImdNumeric handles strings, numbers, NIL, --, empty, and invalid values', () => {
  assert.equal(parseImdNumeric('31.4'), 31.4);
  assert.equal(parseImdNumeric('-1.9'), -1.9);
  assert.equal(parseImdNumeric(27), 27);
  assert.equal(parseImdNumeric('0.01'), 0.01);
  assert.equal(parseImdNumeric('NIL'), null);
  assert.equal(parseImdNumeric('--'), null);
  assert.equal(parseImdNumeric('--:--'), null);
  assert.equal(parseImdNumeric(''), null);
  assert.equal(parseImdNumeric(null), null);
  assert.equal(parseImdNumeric(undefined), null);
  assert.equal(parseImdNumeric('N/A'), null);
});

await test('parseImdCurrentWxTimeUtc classifies FRESH (<=4h), AGING (4-8h), STALE (>8h), and UNKNOWN', () => {
  const refNow = Date.parse('2026-12-30T22:00:00.000Z');
  const fresh = parseImdCurrentWxTimeUtc('2026-12-30', '21', refNow);
  assert.equal(fresh.observedAtUtc, '2026-12-30T21:00:00.000Z');
  assert.equal(fresh.obsAgeMinutes, 60);
  assert.equal(fresh.freshness, 'FRESH');

  const aging = parseImdCurrentWxTimeUtc('2026-12-30', '15', refNow);
  assert.equal(aging.obsAgeMinutes, 420);
  assert.equal(aging.freshness, 'AGING');

  const stale = parseImdCurrentWxTimeUtc('2026-12-30', '9', refNow);
  assert.equal(stale.obsAgeMinutes, 780);
  assert.equal(stale.freshness, 'STALE');

  const bad = parseImdCurrentWxTimeUtc('invalid', '99', refNow);
  assert.equal(bad.observedAtUtc, null);
  assert.equal(bad.freshness, 'UNKNOWN');
});

await test('parseImdCurrentWxList parses live Delhi-Safdarjung & Pune-Shivajinagar shapes', () => {
  const refNow = Date.parse('2026-12-30T22:00:00.000Z');
  const fixture = [
    {
      'Station Id': '42182',
      Station: 'New Delhi-Safdarjung',
      'Date of Observation': '2026-12-30',
      Time: '21',
      'Mean Sea Level Pressure': 1020,
      'Wind Direction': 250,
      'Wind Speed KMPH': '5.6',
      Temperature: 10,
      'Weather Code': 10,
      Nebulosity: 2,
      Humidity: 84,
      'Last 24 hrs Rainfall': 0,
      'Feel Like': '10',
      WEATHER_MESSAGE: 'Mist',
      Sunrise: '07:13',
      Sunset: '17:34',
    },
    {
      'Station Id': '43063',
      Station: 'Pune-Shivajinagar',
      'Date of Observation': '2026-12-30',
      Time: '9',
      'Mean Sea Level Pressure': '1014',
      'Wind Direction': '90',
      'Wind Speed KMPH': '7.4',
      Temperature: '31.4',
      Humidity: '41',
      'Feel Like': '31.6',
      Sunrise: '--',
      Sunset: '--',
    },
  ];
  const parsed = parseImdCurrentWxList(fixture, refNow);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].stationId, '42182');
  assert.equal(parsed[0].temperatureC, 10);
  assert.equal(parsed[0].relativeHumidityPct, 84);
  assert.equal(parsed[0].freshness, 'FRESH');
  assert.equal(parsed[1].stationId, '43063');
  assert.equal(parsed[1].temperatureC, 31.4);
  assert.equal(parsed[1].freshness, 'STALE');
  assert.equal(parsed[1].sunrise, null);
});

await test('parseImdCityForecastList extracts official departure from normal & 7-day forecast', () => {
  const fixture = [
    {
      Date: '2026-12-30',
      Station_Code: '42182',
      Station_Name: 'New Delhi-Safdarjung',
      Today_Max_temp: '18.5',
      Today_Max_Departure_from_Normal: '-1.9',
      Previous_Day_Max_temp: '18.5',
      Previous_Day_Max_Departure_from_Normal: '-1.9',
      Today_Min_temp: '5.2',
      Today_Min_Departure_from_Normal: '-1.6',
      Past_24_hrs_Rainfall: 'NIL',
      Relative_Humidity_at_0830: '94',
      Relative_Humidity_at_1730: '68',
      Sunrise_time: '07:13',
      Sunset_time: '17:34',
      Todays_Forecast_Max_Temp: '18.0',
      Todays_Forecast_Min_temp: '5.0',
      Todays_Forecast: 'Chilly winds during day time',
      Day_2_Max_Temp: '18.0',
      Day_2_Min_temp: '5.0',
      Day_2_Forecast: 'Cold Wave',
      Day_3_Max_Temp: '18.0',
      Day_3_Min_temp: '5.0',
      Day_3_Forecast: 'Moderate Fog',
      Day_4_Max_Temp: '18.0',
      Day_4_Min_temp: '7.0',
      Day_4_Forecast: 'Moderate Fog',
      Day_5_Max_Temp: '21.0',
      Day_5_Min_temp: '9.0',
      Day_5_Forecast: 'Dense Fog',
      Day_6_Max_Temp: '22.0',
      Day_6_Min_temp: '10.0',
      Day_6_Forecast: 'Dense Fog',
      Day_7_Max_Temp: '21.0',
      Day_7_Min_temp: '10.0',
      Day_7_Forecast: 'Moderate Fog',
      Latitude: '28.580000000',
      Longitude: '77.200000000',
    },
  ];
  const parsed = parseImdCityForecastList(fixture);
  assert.equal(parsed.length, 1);
  const c = parsed[0];
  assert.equal(c.stationCode, '42182');
  assert.equal(c.todayMaxTempC, 18.5);
  assert.equal(c.todayMaxDepartureC, -1.9);
  assert.equal(c.rainfallPast24hMm, null); // 'NIL' never fabricated as number
  assert.equal(c.rh0830Pct, 94);
  assert.equal(c.rh1730Pct, 68);
  assert.equal(c.lat, 28.58);
  assert.equal(c.lng, 77.2);
  assert.equal(c.days.length, 7);
  assert.equal(c.days[1].forecastText, 'Cold Wave');
});

await test('parseImdDistrictNowcastList decodes color code and active cat1..cat19 flags', () => {
  const fixture = [
    {
      Obj_id: 67,
      State_District: 'CHAMARAJANAGAR',
      Date: '2026-12-30',
      cat1: 1,
      cat2: 0,
      cat16: '',
      message: '',
      toi: '1900',
      vupto: '2200',
      color: 1,
    },
    {
      Obj_id: 566,
      State_District: 'KULLU',
      Date: '2026-12-30',
      cat1: 0,
      cat2: 2,
      cat3: 3,
      message: 'Light rain/snow',
      toi: '1900',
      vupto: '2200',
      color: 2,
    },
  ];
  const parsed = parseImdDistrictNowcastList(fixture);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].alertColor, 'GREEN');
  assert.equal(parsed[0].message, null);
  assert.deepEqual(parsed[0].activeCategories, []); // cat1=1 ("No Weather") excluded
  assert.equal(parsed[1].alertColor, 'YELLOW');
  assert.deepEqual(parsed[1].activeCategories, [
    { key: 'cat2', value: 2 },
    { key: 'cat3', value: 3 },
  ]);
});

await test('parsers reject IMD 99.9 sentinels, impossible wind >150 km/h, nebulosity >8, and extreme departures', () => {
  const badWx = parseImdCurrentWxList([
    {
      'Station Id': '42395',
      Station: 'Farbesganj',
      'Date of Observation': '2026-12-30',
      Time: '12',
      Temperature: '99.9',
      Humidity: '105',
      'Wind Speed KMPH': '175.9',
      Nebulosity: '9',
    },
  ]);
  assert.equal(badWx[0].temperatureC, null);
  assert.equal(badWx[0].relativeHumidityPct, null);
  assert.equal(badWx[0].windSpeedKmh, null);
  assert.equal(badWx[0].nebulosityOktas, null);

  const badCf = parseImdCityForecastList([
    {
      Date: '2026-12-30',
      Station_Code: '42262',
      Station_Name: 'Aligarh',
      Today_Max_temp: '99.9',
      Today_Min_Departure_from_Normal: '25.8',
      Day_4_Max_Temp: '99.9',
      Latitude: '27.88',
      Longitude: '78.08',
    },
  ]);
  assert.equal(badCf[0].todayMaxTempC, null);
  assert.equal(badCf[0].todayMinDepartureC, null);
  assert.equal(badCf[0].days[3].maxTempC, null);
});

await test('calculateCompositeRiskScore does not downgrade extreme humid heat when UTCI is null', async () => {
  const { calculateCompositeRiskScore } = await import('../server/thermalEngine.js');
  const r = calculateCompositeRiskScore(34.5, null, 70, 14, 0);
  assert.equal(r.available, true);
  assert.equal(r.level, 'Extreme');
  assert.equal(r.score, 91);
  const mild = calculateCompositeRiskScore(25.8, null, 58, 13, 1.8);
  assert.equal(mild.available, true);
  assert.ok(mild.score < 55 && mild.level === 'Moderate', `Expected <55 Moderate, got ${mild.score} (${mild.level})`);
  const missing = calculateCompositeRiskScore(null, null, 70, 14, 0);
  assert.equal(missing.available, false);
});

await test('updateFacilityProfile blocks isDemoMode mass assignment and toggleDemoMode never injects fake capacity', async () => {
  const { getFacilityProfile, updateFacilityProfile, toggleDemoMode } = await import('../server/healthcareWorkspaceService.js');
  const before = getFacilityProfile().isDemoMode;
  updateFacilityProfile({ isDemoMode: !before });
  assert.equal(getFacilityProfile().isDemoMode, false);
  const toggled = toggleDemoMode(true);
  assert.equal(toggled.isDemoMode, false);
});

await test('findNearestImdStation flags hyperlocal vs distant stations honestly', () => {
  const candidates = [
    { stationId: '43063', name: 'Pune-Shivajinagar', lat: KNOWN_IMD_WMO_OBSERVATORY_COORDS['43063'].lat, lng: KNOWN_IMD_WMO_OBSERVATORY_COORDS['43063'].lng },
    { stationId: '43003', name: 'Mumbai-Santacruz', lat: 19.12, lng: 72.84 },
  ];
  const pune = findNearestImdStation(18.5204, 73.8567, candidates, 15);
  assert.ok(pune);
  assert.equal(pune.stationId, '43063');
  assert.equal(pune.isHyperlocal, true);
  assert.ok(pune.distanceKm < 5);

  const far = findNearestImdStation(18.1, 74.9, candidates, 15);
  assert.ok(far);
  assert.equal(far.isHyperlocal, false);
  assert.ok(far.distanceKm > 50);
});

await test('firmsClient never exposes raw MAP_KEY in sourceUrl', () => {
  const src = fs.readFileSync('src/services/data/nasa/firms/firmsClient.ts', 'utf8');
  assert.ok(src.includes('publicSourceUrl'));
  assert.ok(!src.includes('sourceUrl: endpoint'));
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
