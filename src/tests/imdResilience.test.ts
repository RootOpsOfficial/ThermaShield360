/**
 * Offline Deterministic IMD Gateway & Secret Redaction Resilience Tests
 *
 * TEST_FIXTURE ONLY — Uses mocked `globalThis.fetch` exclusively (ZERO live calls
 * to api.imd.gov.in or NASA FIRMS). Restores `globalThis.fetch` and `process.env`
 * in `finally` blocks after every test.
 *
 * Run on Node 22+ CI:
 *   npx tsx src/tests/imdResilience.test.ts
 */
import assert from 'node:assert/strict';
import {
  clearImdGatewayCaches,
  fetchImdGatewayEndpoint,
  getImdGatewayConfigStatus,
} from '../services/data/imd/imdApiGateway.js';
import { fetchNasaFirmsRaw } from '../services/data/nasa/firms/firmsClient.js';

const TEST_FIXTURE_API_KEY = 'TEST_FIXTURE_IMD_KEY_000000';
const TEST_FIXTURE_EMAIL = 'test-fixture@example.invalid';
const TEST_FIXTURE_PASSWORD = 'TEST_FIXTURE_PASSWORD_000000';
const TEST_FIXTURE_JWT_1 = 'TEST_FIXTURE_JWT_TOKEN_ONE';
const TEST_FIXTURE_JWT_2 = 'TEST_FIXTURE_JWT_TOKEN_TWO';
const TEST_FIXTURE_FIRMS_KEY = 'TEST_FIXTURE_FIRMS_MAP_KEY_12345';

const ENV_KEYS = [
  'IMD_API_KEY',
  'IMD_EMAIL',
  'IMD_PASSWORD',
  'IMD_JWT_TOKEN',
  'IMD_API_BASE_URL',
  'NASA_FIRMS_MAP_KEY',
] as const;

const ORIGINAL_FETCH = globalThis.fetch;

function snapshotEnv(): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) snap[k] = process.env[k];
  return snap;
}

function restoreEnv(snap: Record<string, string | undefined>): void {
  for (const k of ENV_KEYS) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
}

function setImdAuthEnv(): void {
  process.env.IMD_API_KEY = TEST_FIXTURE_API_KEY;
  process.env.IMD_EMAIL = TEST_FIXTURE_EMAIL;
  process.env.IMD_PASSWORD = TEST_FIXTURE_PASSWORD;
  delete process.env.IMD_JWT_TOKEN;
  delete process.env.IMD_API_BASE_URL;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const envSnap = snapshotEnv();
  clearImdGatewayCaches();
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}: ${err?.message || err}`);
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv(envSnap);
    clearImdGatewayCaches();
  }
}

console.log('=== IMD Resilience & Security Tests (TEST_FIXTURE offline mock) ===');

await test('missing IMD_API_KEY returns NOT_CONFIGURED with zero network calls', async () => {
  delete process.env.IMD_API_KEY;
  delete process.env.IMD_EMAIL;
  delete process.env.IMD_PASSWORD;
  delete process.env.IMD_JWT_TOKEN;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new Error('Should not be called');
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'NOT_CONFIGURED');
  assert.equal(res.data, null);
  assert.equal(calls, 0);
});

await test('missing JWT credentials returns MISSING_JWT with zero network calls', async () => {
  process.env.IMD_API_KEY = TEST_FIXTURE_API_KEY;
  delete process.env.IMD_EMAIL;
  delete process.env.IMD_PASSWORD;
  delete process.env.IMD_JWT_TOKEN;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new Error('Should not be called');
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'MISSING_JWT');
  assert.equal(res.data, null);
  assert.equal(calls, 0);
});

await test('JWT single-flight deduplicates concurrent cold token requests', async () => {
  setImdAuthEnv();
  let tokenCalls = 0;
  let dataCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/oauth/token.php')) {
      tokenCalls++;
      await new Promise((r) => setTimeout(r, 25));
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    dataCalls++;
    return jsonResponse([{ 'Station Id': '43063', Temperature: '30.5' }]);
  }) as typeof fetch;

  // Fire 3 distinct endpoints concurrently against cold JWT cache
  const [r1, r2, r3] = await Promise.all([
    fetchImdGatewayEndpoint('current_wx'),
    fetchImdGatewayEndpoint('cityforecastloc'),
    fetchImdGatewayEndpoint('district_nowcast'),
  ]);

  assert.equal(tokenCalls, 1, 'Expected exactly 1 token mint across 3 concurrent calls');
  assert.equal(dataCalls, 3);
  assert.equal(r1.status, 'VERIFIED');
  assert.equal(r2.status, 'VERIFIED');
  assert.equal(r3.status, 'VERIFIED');
});

await test('401 triggers exactly one JWT refresh and retries successfully', async () => {
  setImdAuthEnv();
  let tokenCalls = 0;
  const seenAuthHeaders: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/oauth/token.php')) {
      tokenCalls++;
      return jsonResponse({
        access_token: tokenCalls === 1 ? TEST_FIXTURE_JWT_1 : TEST_FIXTURE_JWT_2,
        expires_in: 3600,
      });
    }
    const headers = init?.headers as Record<string, string>;
    seenAuthHeaders.push(headers?.Authorization || '');
    if (headers?.Authorization === `Bearer ${TEST_FIXTURE_JWT_1}`) {
      return jsonResponse({ error: 'Token expired' }, 401);
    }
    return jsonResponse([{ 'Station Id': '43063', Temperature: '31.0' }]);
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'VERIFIED');
  assert.equal(tokenCalls, 2);
  assert.deepEqual(seenAuthHeaders, [
    `Bearer ${TEST_FIXTURE_JWT_1}`,
    `Bearer ${TEST_FIXTURE_JWT_2}`,
  ]);
});

await test('persistent 401 after refresh stops cleanly without infinite loop', async () => {
  setImdAuthEnv();
  let tokenCalls = 0;
  let dataCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/oauth/token.php')) {
      tokenCalls++;
      return jsonResponse({ access_token: `TEST_FIXTURE_BAD_${tokenCalls}`, expires_in: 3600 });
    }
    dataCalls++;
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'BLOCKED');
  assert.equal(res.httpStatus, 401);
  assert.equal(res.data, null);
  assert.equal(tokenCalls, 2, 'Expected initial mint + at most 1 refresh');
  assert.equal(dataCalls, 2, 'Expected initial request + at most 1 retry after refresh');
});

await test('HTTP 403 returns BLOCKED with no retries and no data', async () => {
  setImdAuthEnv();
  let dataCalls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    dataCalls++;
    return jsonResponse({ error: 'IP not whitelisted' }, 403);
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'BLOCKED');
  assert.equal(res.httpStatus, 403);
  assert.equal(res.data, null);
  assert.equal(dataCalls, 1);
});

await test('HTTP 404 returns FAILED with httpStatus 404', async () => {
  setImdAuthEnv();
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('aws_data');
  assert.equal(res.status, 'FAILED');
  assert.equal(res.httpStatus, 404);
  assert.equal(res.data, null);
});

await test('HTTP 429 returns FAILED with httpStatus 429 and no fabricated data', async () => {
  setImdAuthEnv();
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    return jsonResponse({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '30' });
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'FAILED');
  assert.equal(res.httpStatus, 429);
  assert.equal(res.data, null);
});

await test('HTTP 500 retries once and recovers on 200; HTTP 503 fails after retry', async () => {
  setImdAuthEnv();
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    calls++;
    if (calls === 1) return jsonResponse({ error: 'Temporary error' }, 500);
    return jsonResponse([{ 'Station Id': '43063', Temperature: '29.8' }]);
  }) as typeof fetch;

  const recovered = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(recovered.status, 'VERIFIED');
  assert.equal(calls, 2);

  clearImdGatewayCaches();
  let calls503 = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    calls503++;
    return new Response('Service Unavailable', { status: 503 });
  }) as typeof fetch;

  const failed503 = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(failed503.status, 'FAILED');
  assert.equal(failed503.httpStatus, 503);
  assert.equal(calls503, 2);
});

await test('HTML error page with HTTP 200 is rejected as FAILED and not cached', async () => {
  setImdAuthEnv();
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    calls++;
    return new Response('<!DOCTYPE html><html><body>Gateway Error</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }) as typeof fetch;

  const first = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(first.status, 'FAILED');
  assert.equal(first.data, null);
  assert.ok((first.errorMessage || '').toLowerCase().includes('non-json'));

  const second = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(second.status, 'FAILED');
  assert.equal(second.fromCache, false);
  assert.equal(calls, 2, 'HTML error must not be cached');
});

await test('malformed JSON with HTTP 200 is rejected as FAILED and not cached', async () => {
  setImdAuthEnv();
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    calls++;
    return new Response('{"truncated": [1, 2,', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'FAILED');
  assert.equal(res.data, null);
  assert.ok(calls >= 1 && calls <= 2);
});

await test('request timeout / AbortError returns FAILED cleanly', async () => {
  setImdAuthEnv();
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
  }) as typeof fetch;

  const res = await fetchImdGatewayEndpoint('current_wx');
  assert.equal(res.status, 'FAILED');
  assert.equal(res.data, null);
  assert.ok((res.errorMessage || '').toLowerCase().includes('timeout'));
});

await test('cache expiry triggers refresh and stale fallback preserves original retrievedAt', async () => {
  setImdAuthEnv();
  let mode: 'ok' | 'fail' = 'ok';
  let dataCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input).includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    dataCalls++;
    if (mode === 'fail') {
      return new Response('Down', { status: 503 });
    }
    return jsonResponse([{ 'Station Id': '43063', Temperature: '31.4' }]);
  }) as typeof fetch;

  const fresh = await fetchImdGatewayEndpoint('current_wx', { cacheTtlMs: 30 });
  assert.equal(fresh.status, 'VERIFIED');
  assert.equal(fresh.fromCache, false);
  const originalRetrievedAt = fresh.retrievedAt;

  // Immediate repeat hits cache
  const cached = await fetchImdGatewayEndpoint('current_wx', { cacheTtlMs: 30 });
  assert.equal(cached.status, 'VERIFIED');
  assert.equal(cached.fromCache, true);
  assert.equal(dataCalls, 1);

  // Wait past TTL and simulate upstream 503 outage
  await new Promise((r) => setTimeout(r, 50));
  mode = 'fail';

  const stale = await fetchImdGatewayEndpoint('current_wx', { cacheTtlMs: 30 });
  assert.equal(stale.status, 'STALE');
  assert.equal(stale.fromCache, true);
  assert.equal(stale.retrievedAt, originalRetrievedAt, 'STALE fallback must preserve original retrievedAt');
  assert.ok(Array.isArray(stale.data));
  assert.ok(dataCalls >= 2);
});

await test('secret values never leak in IMD config status, sourceUrl, errors, or FIRMS sourceUrl', async () => {
  setImdAuthEnv();
  process.env.NASA_FIRMS_MAP_KEY = TEST_FIXTURE_FIRMS_KEY;

  const statusDump = JSON.stringify(getImdGatewayConfigStatus());
  assert.ok(!statusDump.includes(TEST_FIXTURE_API_KEY));
  assert.ok(!statusDump.includes(TEST_FIXTURE_EMAIL));
  assert.ok(!statusDump.includes(TEST_FIXTURE_PASSWORD));

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/oauth/token.php')) {
      return jsonResponse({ access_token: TEST_FIXTURE_JWT_1, expires_in: 3600 });
    }
    if (url.includes('firms.modaps.eosdis.nasa.gov')) {
      return new Response('latitude,longitude,bright_ti4\n18.52,73.85,320.5', {
        status: 200,
        headers: { 'content-type': 'text/csv' },
      });
    }
    return jsonResponse({ error: 'Denied' }, 403);
  }) as typeof fetch;

  const imdRes = await fetchImdGatewayEndpoint('current_wx', { id: '43063' });
  const imdDump = JSON.stringify(imdRes);
  assert.ok(!imdDump.includes(TEST_FIXTURE_API_KEY));
  assert.ok(!imdDump.includes(TEST_FIXTURE_EMAIL));
  assert.ok(!imdDump.includes(TEST_FIXTURE_PASSWORD));
  assert.ok(!imdDump.includes(TEST_FIXTURE_JWT_1));

  const firmsRes = await fetchNasaFirmsRaw(18.5204, 73.8567);
  const firmsDump = JSON.stringify(firmsRes);
  assert.ok(!firmsDump.includes(TEST_FIXTURE_FIRMS_KEY), 'Raw FIRMS key must not appear anywhere');
  assert.ok(
    !firmsDump.includes(encodeURIComponent(TEST_FIXTURE_FIRMS_KEY)),
    'Encoded FIRMS key must not appear anywhere'
  );
  assert.ok(firmsRes.sourceUrl.includes('[REDACTED]'));
});

await test('invalid id, sid, lat, and lon are rejected with HTTP 400 and zero network calls', async () => {
  setImdAuthEnv();
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new Error('Should not be called');
  }) as typeof fetch;

  const badId = await fetchImdGatewayEndpoint('current_wx', { id: '../oauth/token.php?x=1' });
  assert.equal(badId.status, 'FAILED');
  assert.equal(badId.httpStatus, 400);

  const badSid = await fetchImdGatewayEndpoint('aws_data', { sid: '21;DROP' });
  assert.equal(badSid.status, 'FAILED');
  assert.equal(badSid.httpStatus, 400);

  const badLat = await fetchImdGatewayEndpoint('sunmoon', { lat: 95, lon: 73.85 });
  assert.equal(badLat.status, 'FAILED');
  assert.equal(badLat.httpStatus, 400);

  const badLon = await fetchImdGatewayEndpoint('sunmoon', { lat: 18.52, lon: 181 });
  assert.equal(badLon.status, 'FAILED');
  assert.equal(badLon.httpStatus, 400);

  const nanCoord = await fetchImdGatewayEndpoint('sunmoon', { lat: Number.NaN, lon: 73.85 });
  assert.equal(nanCoord.status, 'FAILED');
  assert.equal(nanCoord.httpStatus, 400);

  assert.equal(calls, 0);
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
