/**
 * Open-Meteo Domain Rate Limiter & Single-Flight Cooldown Coordinator
 *
 * Prevents IP-level 429 burst lockouts on api.open-meteo.com across all
 * dependent models (Open-Meteo NWP, ECMWF IFS, NOAA GFS, NOAA GEFS).
 *
 * IMPORTANT: The cooldown is domain-level (not per-location) because Open-Meteo
 * rate limits by IP address. However, we stagger requests across providers
 * using per-provider minimum intervals to avoid burst-triggering 429s on
 * location changes.
 */

interface CacheEntry<T> {
  payload: T;
  timestamp: number;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 500;
const NEGATIVE_CACHE_TTL_MS = 10_000; // Cap failed/429/timeout caching to 10s max

const clientCaches = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();
let openMeteoCooldownUntil = 0;

// Per-provider staggering to prevent burst requests on location change
// Each provider tracks when it last successfully made a request
const providerLastRequestTime = new Map<string, number>();
const PROVIDER_MIN_INTERVAL_MS = 800; // Minimum 800ms between requests from different providers

/**
 * Returns true if a payload represents a failed/non-operational response
 * (so we never overwrite valid stale data or cache outages for the full TTL).
 */
function isOperationalPayload(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (!('availability' in value)) return true;
  const avail = (value as { availability?: unknown }).availability;
  return avail === 'LIVE' || avail === 'DEGRADED';
}

/**
 * Convert a location-local wall-clock ISO string returned by Open-Meteo
 * (when `timezone=auto`) into a true UTC ISO-8601 string using `utc_offset_seconds`.
 * Handles strings that already include a timezone suffix (`Z` or `±HH:MM`).
 */
export function parseLocalWallTimeToUtcIso(
  localTime: string | null | undefined,
  utcOffsetSeconds: number | null | undefined
): string | null {
  if (typeof localTime !== 'string' || !localTime.trim()) return null;
  const trimmed = localTime.trim();

  // Already has explicit timezone designator (Z or +HH:MM / -HH:MM / +HHMM / -HHMM)
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  // Open-Meteo local wall-clock format: YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/);
  if (!match || typeof utcOffsetSeconds !== 'number' || !Number.isFinite(utcOffsetSeconds)) {
    return null;
  }
  const isoAsUtc = `${match[1]}${match[2] ?? ':00'}Z`;
  const ms = Date.parse(isoAsUtc) - utcOffsetSeconds * 1000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Find the index in an Open-Meteo `hourly.time` array (`timezone=auto`) that
 * matches the current hour in the GRID CELL's own timezone, NOT the server's timezone.
 */
export function findCurrentLocalHourIndex(
  times: unknown,
  utcOffsetSeconds: number | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!Array.isArray(times) || typeof utcOffsetSeconds !== 'number' || !Number.isFinite(utcOffsetSeconds)) {
    return -1;
  }
  const nowLocalHourKey = new Date(nowMs + utcOffsetSeconds * 1000).toISOString().slice(0, 13); // YYYY-MM-DDTHH
  return times.findIndex((t) => typeof t === 'string' && t.startsWith(nowLocalHourKey));
}

function evictOldestIfNeeded(): void {
  while (clientCaches.size > MAX_CACHE_ENTRIES) {
    const oldestKey = clientCaches.keys().next().value;
    if (oldestKey === undefined) break;
    clientCaches.delete(oldestKey);
  }
}

/**
 * Check if the Open-Meteo domain is currently in a 429 backoff cooldown
 */
export function isOpenMeteoInCooldown(): boolean {
  return Date.now() < openMeteoCooldownUntil;
}

/**
 * Returns remaining cooldown seconds, or 0 if active
 */
export function getOpenMeteoCooldownRemainingSeconds(): number {
  const diff = openMeteoCooldownUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

/**
 * Activate a short cooldown period across all Open-Meteo domain endpoints.
 * Default is 25 seconds (respects Open-Meteo 20-30s window without punitive 15-minute lockouts).
 */
export function setOpenMeteoCooldown(seconds: number = 25): void {
  openMeteoCooldownUntil = Date.now() + seconds * 1000;
  console.warn(`[OpenMeteoLimiter] Cooldown activated for ${seconds}s across all open-meteo domain endpoints.`);
}

/**
 * Reset the cooldown (useful when cache is cleared on location change)
 * This allows fresh requests to be made for a new location without
 * being blocked by a cooldown from the previous location's request.
 */
export function clearOpenMeteoCooldown(): void {
  openMeteoCooldownUntil = 0;
}

/**
 * Retrieve cached operational entry if available (even if expired, for stale-fallback purposes).
 * Non-operational error payloads are never returned as stale fallback data.
 */
export function getStaleCache<T>(key: string): T | null {
  const entry = clientCaches.get(key);
  if (!entry || !isOperationalPayload(entry.payload)) return null;
  // Refresh LRU position
  clientCaches.delete(key);
  clientCaches.set(key, entry);
  return entry.payload as T;
}

/**
 * Set an item in cache with LRU bound enforcement.
 */
export function setCacheItem<T>(key: string, payload: T, ttlMs: number = 120_000): void {
  const now = Date.now();
  const effectiveTtl = isOperationalPayload(payload) ? ttlMs : Math.min(ttlMs, NEGATIVE_CACHE_TTL_MS);
  clientCaches.delete(key);
  clientCaches.set(key, { payload, timestamp: now, expiresAt: now + effectiveTtl });
  evictOldestIfNeeded();
}

/**
 * Get a delay in ms that a specific provider should wait before making
 * its request, to stagger requests and prevent burst 429s.
 * Returns 0 if no delay needed.
 */
export function getProviderStaggerDelayMs(providerId: string): number {
  const now = Date.now();
  const lastRequest = providerLastRequestTime.get(providerId) || 0;
  const elapsed = now - lastRequest;
  if (elapsed < PROVIDER_MIN_INTERVAL_MS) {
    return PROVIDER_MIN_INTERVAL_MS - elapsed;
  }
  return 0;
}

/**
 * Record that a provider just made a request
 */
export function recordProviderRequest(providerId: string): void {
  providerLastRequestTime.set(providerId, Date.now());
}

/**
 * Executes an async fetch operation with single-flight promise de-duplication,
 * LRU-bounded TTL caching, and short negative caching (never overwriting valid stale data).
 */
export async function fetchWithSingleFlightAndCache<T>(
  key: string,
  ttlMs: number,
  fetchFn: () => Promise<T>,
  force = false
): Promise<T> {
  const now = Date.now();
  if (!force) {
    const cached = clientCaches.get(key);
    if (cached && now < cached.expiresAt) {
      // Refresh LRU position
      clientCaches.delete(key);
      clientCaches.set(key, cached);
      return cached.payload as T;
    }
  }

  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return existingInFlight as Promise<T>;
  }

  const promise = (async () => {
    try {
      const result = await fetchFn();
      const finishedAt = Date.now();
      if (isOperationalPayload(result)) {
        clientCaches.delete(key);
        clientCaches.set(key, { payload: result, timestamp: finishedAt, expiresAt: finishedAt + ttlMs });
        evictOldestIfNeeded();
      } else {
        // Do NOT overwrite a previously cached operational payload with a transient failure
        const existing = clientCaches.get(key);
        if (!existing || !isOperationalPayload(existing.payload)) {
          clientCaches.delete(key);
          clientCaches.set(key, {
            payload: result,
            timestamp: finishedAt,
            expiresAt: finishedAt + Math.min(ttlMs, NEGATIVE_CACHE_TTL_MS),
          });
          evictOldestIfNeeded();
        }
      }
      return result;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}
