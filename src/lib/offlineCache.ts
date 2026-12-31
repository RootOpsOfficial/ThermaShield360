/**
 * Safe offline last-known cache utility for PUBLIC non-sensitive telemetry & emergency contacts.
 *
 * Strict rules:
 * - ONLY allowlisted public namespaces may be stored (no auth tokens, profiles, health conditions,
 *   private phone numbers, or facility secrets).
 * - Every entry stores `cachedAtMs` and displays an explicit "Cached at HH:MM IST" badge.
 * - Expired entries are evicted on read and return null (never silently served indefinitely).
 */

export type AllowedOfflineNamespace =
  | 'weather_public'
  | 'thermal_public'
  | 'emergency_contacts'
  | 'official_alerts_public';

const ALLOWED_NAMESPACES = new Set<string>([
  'weather_public',
  'thermal_public',
  'emergency_contacts',
  'official_alerts_public',
]);

const FORBIDDEN_KEY_PATTERN = /token|password|secret|auth|session|email|phone|healthCondition|medical|supabase|apikey/i;

export const DEFAULT_OFFLINE_TTL_MS = 60 * 60 * 1000; // 1 hour max staleness

export interface OfflineCacheEnvelope<T> {
  namespace: AllowedOfflineNamespace;
  cachedAtMs: number;
  cachedAtIso: string;
  cachedLabel: string;
  expiresAtMs: number;
  data: T;
}

function formatIstTimeBadge(ms: number): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date(ms));
    return `Cached at ${formatted} IST`;
  } catch {
    return `Cached at ${new Date(ms).toISOString().slice(11, 16)} UTC`;
  }
}

function containsForbiddenKeys(value: unknown, depth = 0): boolean {
  if (depth > 5 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenKeys(item, depth + 1));
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY_PATTERN.test(k)) return true;
    if (containsForbiddenKeys(v, depth + 1)) return true;
  }
  return false;
}

function buildKey(namespace: AllowedOfflineNamespace, key: string): string {
  return `ts360_offline:${namespace}:${key}`;
}

export function writeOfflineCache<T>(
  namespace: AllowedOfflineNamespace,
  key: string,
  data: T,
  ttlMs: number = DEFAULT_OFFLINE_TTL_MS,
  nowMs: number = Date.now()
): OfflineCacheEnvelope<T> | null {
  if (!ALLOWED_NAMESPACES.has(namespace)) return null;
  if (containsForbiddenKeys(data)) return null;

  const envelope: OfflineCacheEnvelope<T> = {
    namespace,
    cachedAtMs: nowMs,
    cachedAtIso: new Date(nowMs).toISOString(),
    cachedLabel: formatIstTimeBadge(nowMs),
    expiresAtMs: nowMs + Math.max(1000, ttlMs),
    data,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(buildKey(namespace, key), JSON.stringify(envelope));
    }
  } catch {
    // Storage unavailable or quota exceeded — ignore gracefully
  }
  return envelope;
}

export function readOfflineCache<T>(
  namespace: AllowedOfflineNamespace,
  key: string,
  nowMs: number = Date.now()
): OfflineCacheEnvelope<T> | null {
  if (!ALLOWED_NAMESPACES.has(namespace)) return null;
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(buildKey(namespace, key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineCacheEnvelope<T>;
    if (!parsed || typeof parsed.expiresAtMs !== 'number' || nowMs >= parsed.expiresAtMs) {
      localStorage.removeItem(buildKey(namespace, key));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearExpiredOfflineCache(nowMs: number = Date.now()): number {
  let removed = 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ts360_offline:')) keys.push(k);
    }
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        const parsed = raw ? (JSON.parse(raw) as { expiresAtMs?: number }) : null;
        if (!parsed || typeof parsed.expiresAtMs !== 'number' || nowMs >= parsed.expiresAtMs) {
          localStorage.removeItem(k);
          removed++;
        }
      } catch {
        localStorage.removeItem(k);
        removed++;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return removed;
}
