import assert from 'node:assert/strict';
import {
  clearAiRouterStateForTests,
  getAiConfigStatus,
  isValidPublicGatewayUrl,
  runAiChat,
  runAiInsight,
} from '../server/aiProviderRouter.js';
import { GroundedHeatContext } from '../server/aiTypes.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ✗ ${name}:`, err?.message || err);
  }
}

const sampleCtx: GroundedHeatContext = {
  location: {
    hasCoordinates: true,
    lat: 18.5314,
    lng: 73.8446,
    name: 'Ward 14: Shivajinagar, Pune',
    city: 'Pune',
    state: 'Maharashtra',
    profileAvailable: true,
    curatedWardNote: 'Curated ward estimate.',
    builtDensityPct: 68,
    treeCanopyPct: 32,
    uhiOffsetDegC: 1.8,
    vulnerabilityIndex: 58,
  },
  current: {
    available: true,
    tempC: 34.2,
    humidityPct: 40,
    windSpeedKmh: 10,
    solarIrradianceWm2: 720,
    pressureHpa: 948,
    feelsLikeC: 35.4,
    wbgtC: 27.1,
    utciC: 34.8,
    heatIndexC: 34.0,
    thermalCategory: 'Moderate',
    riskScore: 52,
    peakPeriod: '12 PM – 4 PM',
    observedOrValidAt: '2026-12-31T10:00:00Z',
    source: 'Open-Meteo (model analysis)',
  },
  forecast: {
    daysLoaded: 16,
    maxTempNext5DaysC: 36.1,
    heatwaveDaysNext5: 0,
    heatwaveSummary: 'No heatwave threshold breach projected in next 5 days (model-derived).',
  },
  historical: {
    climatologyAvailable: true,
    climatologySource: 'NASA POWER 2001–2020 MERRA-2',
    currentMonthNormalMaxC: 30.8,
    currentMonthNormalMinC: 14.2,
    annualPeakMonth: 'April',
    annualPeakMaxC: 39.2,
    departureFromNormalC: 3.4,
    era5RecentDate: '2026-12-24',
    era5RecentMeanTempC: 23.1,
    era5Note: 'Single-day T-7d ERA5 sample via Open-Meteo archive proxy.',
  },
  officialWarnings: {
    sachetStatus: 'LIVE',
    sachetMatchedCount: 0,
    sachetHeadlines: [],
    imdConfigured: false,
    imdStatusNote: 'IMD gateway not configured.',
  },
  nearbyHealthcare: [{ name: 'Sassoon General Hospital', distanceKm: 2.1, type: 'Hospital' }],
  roleSummary: { role: 'citizen', summaryLine: 'Citizen mode.', notes: [] },
  sourcesCited: ['Open-Meteo', 'NASA POWER'],
  missingData: [],
  assembledAtIso: '2026-12-31T10:00:00Z',
};

const ENV_KEYS = [
  'GEMINI_API_KEYS',
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEYS',
  'OPENROUTER_API_KEY',
  'FREELLMAPI_BASE_URL',
  'FREELLMAPI_API_KEY',
];

function saveEnv() {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

async function main() {
  console.log('\n[AI Provider Router & Failover Tests]');

  await test('Gemini key 1 returns 429 -> cools down and rotates to Gemini key 2', async () => {
    clearAiRouterStateForTests();
    const saved = saveEnv();
    try {
      process.env.GEMINI_API_KEYS = 'key-one,key-two';
      delete process.env.OPENROUTER_API_KEYS;
      delete process.env.OPENROUTER_API_KEY;
      delete process.env.FREELLMAPI_BASE_URL;

      const called: string[] = [];
      const res = await runAiChat({
        message: 'Is it safe to walk?',
        history: [],
        context: sampleCtx,
        requestedModel: 'auto',
        language: 'en',
        deps: {
          callGemini: async ({ apiKey }) => {
            called.push(apiKey);
            if (apiKey === 'key-one') {
              const e: any = new Error('429 RESOURCE_EXHAUSTED');
              e.httpStatus = 429;
              throw e;
            }
            return 'Moderate thermal stress right now (WBGT 27.1°C).';
          },
        },
      });
      assert.deepEqual(called, ['key-one', 'key-two']);
      assert.equal(res.providerUsed, 'gemini');
      assert.equal(res.fallbackUsed, false);
      assert.equal(getAiConfigStatus().providers.gemini.cooldownKeys, 1);
    } finally {
      restoreEnv(saved);
    }
  });

  await test('All Gemini keys fail -> fails over cleanly to OpenRouter free pool', async () => {
    clearAiRouterStateForTests();
    const saved = saveEnv();
    try {
      process.env.GEMINI_API_KEYS = 'gem-a';
      process.env.OPENROUTER_API_KEYS = 'or-a';
      delete process.env.FREELLMAPI_BASE_URL;

      const res = await runAiChat({
        message: 'Compare today to normal',
        history: [],
        context: sampleCtx,
        requestedModel: 'auto',
        language: 'en',
        deps: {
          callGemini: async () => {
            const e: any = new Error('429 quota exceeded');
            e.httpStatus = 429;
            throw e;
          },
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                choices: [{ message: { content: 'Today is +3.4°C above the 20-year NASA POWER normal.' } }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            ),
        },
      });
      assert.equal(res.providerUsed, 'openrouter');
      assert.equal(res.modelUsed, 'openrouter/free');
      assert.ok(res.reply.includes('+3.4°C'));
    } finally {
      restoreEnv(saved);
    }
  });

  await test('Localhost FreeLLMAPI URL skipped -> deterministic grounded fallback in EN, HI, MR', async () => {
    clearAiRouterStateForTests();
    const saved = saveEnv();
    try {
      delete process.env.GEMINI_API_KEYS;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENROUTER_API_KEYS;
      delete process.env.OPENROUTER_API_KEY;
      process.env.FREELLMAPI_BASE_URL = 'http://localhost:8080';

      assert.equal(isValidPublicGatewayUrl('http://localhost:8080'), false);
      assert.equal(isValidPublicGatewayUrl('https://llm.example.org'), true);

      const en = await runAiChat({
        message: 'Emergency dizziness heatstroke',
        history: [],
        context: sampleCtx,
        requestedModel: 'auto',
        language: 'en',
      });
      assert.equal(en.providerUsed, 'fallback');
      assert.equal(en.fallbackUsed, true);
      assert.equal(en.emergencyReferral, true);
      assert.ok(en.reply.includes('108') && en.reply.includes('34.2°C'));

      const hi = await runAiInsight({ surface: 'citizen_home', context: sampleCtx, requestedModel: 'auto', language: 'hi' });
      const mr = await runAiInsight({ surface: 'citizen_home', context: sampleCtx, requestedModel: 'auto', language: 'mr' });
      assert.ok(hi.summary.includes('34.2°C'));
      assert.ok(mr.summary.includes('34.2°C'));
    } finally {
      restoreEnv(saved);
    }
  });

  await test('GET /api/ai/status never leaks secret key strings or prefixes', () => {
    clearAiRouterStateForTests();
    const saved = saveEnv();
    try {
      process.env.GEMINI_API_KEYS = 'SUPERSECRET_GEMINI_KEY_123,SUPERSECRET_GEMINI_KEY_456';
      process.env.OPENROUTER_API_KEYS = 'sk-or-SECRET-999';
      const serialized = JSON.stringify(getAiConfigStatus());
      assert.equal(serialized.includes('SUPERSECRET'), false);
      assert.equal(serialized.includes('sk-or-SECRET'), false);
      assert.equal(getAiConfigStatus().providers.gemini.keyCount, 2);
      assert.equal(getAiConfigStatus().providers.openrouter.keyCount, 1);
    } finally {
      restoreEnv(saved);
    }
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
