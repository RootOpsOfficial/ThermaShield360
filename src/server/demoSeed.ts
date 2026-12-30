/**
 * Demo rows inserted by the legacy `supabase-schema.sql` seed block.
 *
 * Those rows contain invented figures (e.g. "4,380 citizen protection gap", "Critical WBGT 31.8 C",
 * fictional cooling pavilions and capacities) and were flagged DEMO_IMPORT / unverified. If a live database was
 * initialised from that script they are still present, so every read path filters them out. They are NOT
 * deleted by the application (no destructive DB operations); see docs/THERMASHIELD_PRE_DEPLOYMENT_CHECKLIST.md
 * for the optional manual cleanup SQL.
 */
export const DEMO_SEED_ALERT_IDS: ReadonlySet<string> = new Set(['al-1', 'al-2', 'al-3']);
export const DEMO_SEED_ACTION_IDS: ReadonlySet<string> = new Set(['act-1', 'act-2', 'act-3', 'act-4']);
const DEMO_SEED_ASSET_LEGACY_IDS = /^(cw|demo)-\d+$/i;

interface ProvenanceLike {
  source_type?: string | null;
  provenance_type?: string | null;
  verified_status?: boolean | null;
}

const isDemoOrUnverifiedRow = (r: ProvenanceLike): boolean =>
  r.source_type === 'DEMO_IMPORT' ||
  r.provenance_type === 'DEMO_IMPORT' ||
  r.verified_status === false;

export const isDemoAlertRow = (r: { id?: string | null } & ProvenanceLike): boolean =>
  (!!r.id && DEMO_SEED_ALERT_IDS.has(r.id)) || isDemoOrUnverifiedRow(r);

export const isDemoActionRow = (r: { id?: string | null } & ProvenanceLike): boolean =>
  (!!r.id && DEMO_SEED_ACTION_IDS.has(r.id)) || isDemoOrUnverifiedRow(r);

export const isDemoAssetRow = (r: { legacy_id?: string | null } & ProvenanceLike): boolean =>
  (!!r.legacy_id && DEMO_SEED_ASSET_LEGACY_IDS.test(r.legacy_id)) || isDemoOrUnverifiedRow(r);

export const isDemoDemographicsRow = (r: ProvenanceLike): boolean =>
  isDemoOrUnverifiedRow(r);

export const isDemoWardRow = (r: ProvenanceLike): boolean =>
  isDemoOrUnverifiedRow(r);
