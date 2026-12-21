/**
 * Shared data-status vocabulary and error type for live meteorological data.
 *
 * Status meanings:
 *   VERIFIED      - parsed, validated (required fields present, plausible ranges) AND fresh
 *   PARTIAL       - valid but some optional variables are missing
 *   STALE         - last valid real data, served after a refresh failed; original timestamp preserved
 *   FAILED        - provider request failed (never rendered as data)
 *   NOT AVAILABLE - no valid real data exists for this request
 *
 * An HTTP 200 alone never yields VERIFIED.
 */
export type DataStatus = 'VERIFIED' | 'PARTIAL' | 'STALE' | 'FAILED' | 'NOT AVAILABLE';

export type UnavailableCode =
  | 'NOT_AVAILABLE'
  | 'FAILED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE'
  | 'INVALID_COORDINATES';

export class DataUnavailableError extends Error {
  readonly code: UnavailableCode;
  readonly provider: string;
  readonly retryAfterSec: number | null;

  constructor(provider: string, code: UnavailableCode, message: string, retryAfterSec: number | null = null) {
    super(message);
    this.name = 'DataUnavailableError';
    this.provider = provider;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

/** Observation/model-analysis age limits. */
export const FRESH_MAX_AGE_MS = 90 * 60 * 1000; // 90 min (provider "current" interval is 15 min)
export const STALE_MAX_AGE_MS = 6 * 60 * 60 * 1000; // beyond 6 h a value is no longer served

export function freshnessStatus(
  observedAtMs: number,
  nowMs: number,
  freshMaxAgeMs: number = FRESH_MAX_AGE_MS,
  staleMaxAgeMs: number = STALE_MAX_AGE_MS
): 'VERIFIED' | 'STALE' | 'NOT AVAILABLE' {
  const age = nowMs - observedAtMs;
  if (!Number.isFinite(age)) return 'NOT AVAILABLE';
  if (age <= freshMaxAgeMs) return 'VERIFIED';
  if (age <= staleMaxAgeMs) return 'STALE';
  return 'NOT AVAILABLE';
}

/** Structured body for HTTP 503 responses. Contains no values, only the reason. */
export function unavailableBody(err: DataUnavailableError) {
  return {
    status: 'NOT AVAILABLE' as DataStatus,
    available: false,
    provider: err.provider,
    code: err.code,
    message: err.message,
    retryAfterSec: err.retryAfterSec,
    timestamp: new Date().toISOString(),
  };
}
