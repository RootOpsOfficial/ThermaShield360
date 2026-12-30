/** Offline tests: env validation and demo-seed filters. Run: npx tsx src/tests/deploymentReadiness.test.ts */
import assert from 'node:assert/strict';
import { checkServerEnv } from '../server/envCheck.js';
import {
  isDemoAlertRow,
  isDemoActionRow,
  isDemoAssetRow,
  isDemoDemographicsRow,
  isDemoWardRow,
} from '../server/demoSeed.js';

let passed = 0, failed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e: any) { failed++; console.log(`  FAIL  ${name}\n        ${e?.message}`); }
}

test('missing required Supabase vars are reported by name only', () => {
  const r = checkServerEnv({});
  assert.equal(r.ok, false);
  assert.deepEqual(r.missingRequired.sort(), ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL']);
});
test('required vars present => ok, values never in report', () => {
  const r = checkServerEnv({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'SECRETVALUE' });
  assert.equal(r.ok, true);
  assert.ok(!JSON.stringify(r).includes('SECRETVALUE'));
});
test('demo data in production and VITE_ secret names are flagged', () => {
  const r = checkServerEnv({ NODE_ENV: 'production', ALLOW_DEMO_DATA: 'true', VITE_IMD_API_KEY: 'x' });
  assert.ok(r.warnings.some((w) => w.includes('ALLOW_DEMO_DATA')));
  assert.ok(r.warnings.some((w) => w.includes('VITE_IMD_API_KEY')));
});
test('legacy seed rows are recognised; real rows are not', () => {
  assert.equal(isDemoAlertRow({ id: 'al-1' }), true);
  assert.equal(isDemoAlertRow({ id: 'real-123' }), false);
  assert.equal(isDemoAlertRow({ id: 'real-124', provenance_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoActionRow({ id: 'act-3' }), true);
  assert.equal(isDemoActionRow({ id: 'uuid-9' }), false);
  assert.equal(isDemoActionRow({ id: 'uuid-10', provenance_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoAssetRow({ legacy_id: 'cw-01' }), true);
  assert.equal(isDemoAssetRow({ legacy_id: 'cw-09' }), true);
  assert.equal(isDemoAssetRow({ legacy_id: 'demo-1' }), true);
  assert.equal(isDemoAssetRow({ legacy_id: 'pmc-asset-42', provenance_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoAssetRow({ legacy_id: 'pmc-asset-42', verified_status: true }), false);
  assert.equal(isDemoDemographicsRow({ source_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoDemographicsRow({ provenance_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoDemographicsRow({ source_type: 'CENSUS', verified_status: true }), false);
  assert.equal(isDemoWardRow({ verified_status: false }), true);
  assert.equal(isDemoWardRow({ provenance_type: 'DEMO_IMPORT' }), true);
  assert.equal(isDemoWardRow({ source_type: 'MUNICIPAL_GIS', verified_status: true }), false);
});
console.log(`\nResult: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
