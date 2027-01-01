/**
 * NDMA SACHET CAP v1.2 Public Alert Client (Zero External Dependencies)
 *
 * Consumes India's official Common Alerting Protocol (CAP) v1.2 feeds published by the
 * National Disaster Management Authority (NDMA) SACHET platform, which distributes
 * official alerts issued by the India Meteorological Department (IMD) and State Disaster
 * Management Authorities (SDMAs).
 *
 * Endpoints:
 *   - All-India feed : https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml
 *   - State feed     : https://sachet.ndma.gov.in/cap_public_website/rss/rss_<state>.xml
 *   - Alert detail   : https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=<ID>
 *   - Alert polygon  : https://sachet.ndma.gov.in/cap_public_website/FetchPolygonXMLFile?identifier=<ID>
 *
 * Observed live format note (verified 2026-12-30):
 *   GET rss_india.xml with standard User-Agent returned HTTP 200 with Content-Type
 *   `text/html;charset=UTF-8` containing `<dd><a href="...FetchXMLFile?identifier=...">...</a></dd>`
 *   entries and `<span class="comments">...</span>` timestamps (rather than raw RSS XML).
 *   This parser supports BOTH standard RSS 2.0 XML `<item>` entries and the observed
 *   HTML-rendered feed structure without bypassing any access controls.
 *
 * Data semantics:
 *   - Every alert returned with status LIVE or NOT_MODIFIED_CACHED is an OFFICIAL government
 *     warning/bulletin — never a ThermaShield-calculated risk score.
 *   - On HTTP 403/WAF block, timeout, malformed XML, or network failure, this client returns
 *     an explicit honest status (`BLOCKED`, `UNAVAILABLE`, or `ERROR`) and an empty alerts array.
 *     It never fabricates fallback alerts.
 */

export const SACHET_BASE_URL = 'https://sachet.ndma.gov.in/cap_public_website';
export const SACHET_INDIA_RSS_URL = `${SACHET_BASE_URL}/rss/rss_india.xml`;
export const SACHET_USER_AGENT = 'ThermaShield360/1.0 (Heatwave Early Warning Research)';

export const SACHET_FETCH_TIMEOUT_MS = 8000;
export const DEFAULT_SACHET_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
export const MIN_SACHET_CACHE_TTL_MS = 15 * 60 * 1000;     // 15 minutes
export const MAX_SACHET_CACHE_TTL_MS = 30 * 60 * 1000;     // 30 minutes
const MAX_CACHE_ENTRIES = 64;
const MAX_FEED_BYTES = 2 * 1024 * 1024;                    // 2 MB safety ceiling
const MAX_XML_BYTES = 1 * 1024 * 1024;                     // 1 MB safety ceiling

const SAFE_IDENTIFIER_RE = /^[A-Za-z0-9._:-]+$/;
const SAFE_STATE_SLUG_RE = /^[a-z0-9_]+$/;
const UNSAFE_XML_DECL_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

/**
 * Case-insensitive heat-hazard matcher. Uses word boundaries for `loo` so words such as
 * `flood`, `outlook`, `bloom`, or `gloom` never produce false positives.
 */
export const HEATWAVE_KEYWORD_REGEX = /\b(?:heat\s*waves?|severe\s+heat|warm\s+nights?|extreme\s+heat|loo)\b/i;

export type SachetFetchStatus =
  | 'LIVE'
  | 'NOT_MODIFIED_CACHED'
  | 'BLOCKED'
  | 'UNAVAILABLE'
  | 'ERROR';

export type SachetIssuingAuthorityType = 'IMD' | 'SDMA' | 'OTHER';

export type LatLngTuple = [number, number]; // [latitude, longitude]

export interface SachetFeedEntry {
  identifier: string;
  title: string;
  link: string;
  pubDate: string | null;
  category: string | null;
  author: string | null;
}

export interface SachetGeocode {
  valueName: string;
  value: string;
}

export interface SachetCapAlert {
  identifier: string;
  sourceType: 'OFFICIAL_CAP_BULLETIN';
  isOfficialWarning: true;
  issuingAuthorityType: SachetIssuingAuthorityType;
  sender: string | null;
  senderName: string | null;
  sent: string | null;
  status: string | null;
  msgType: string | null;
  event: string | null;
  category: string | null;
  urgency: string | null;
  severity: string | null;
  certainty: string | null;
  effective: string | null;
  onset: string | null;
  expires: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  areaDesc: string | null;
  geocodes: SachetGeocode[];
  /** Validated [lat, lng] polygon rings parsed from `<cap:polygon>` / FetchPolygonXMLFile. */
  polygons: LatLngTuple[][];
  isHeatRelated: boolean;
  detailUrl: string;
  polygonUrl: string;
  pubDate: string | null;
  etag: string | null;
  retrievedAt: string;
}

export interface SachetFetchResult {
  status: SachetFetchStatus;
  feedUrl: string;
  httpStatus: number;
  etag: string | null;
  fromCache: boolean;
  retrievedAt: string;
  isOfficialFeed: true;
  alerts: SachetCapAlert[];
  /** Lightweight feed entries discovered before filtering/detail fetch. */
  feedEntryCount: number;
  /** Number of duplicate identifiers skipped. */
  duplicatesSkipped: number;
  /** Error/block explanation when status is not LIVE or NOT_MODIFIED_CACHED. */
  errorMessage: string | null;
  /** Attribution notice to display alongside any returned alerts. */
  attribution: string;
}

export interface FetchSachetOptions {
  /** State slug such as 'maharashtra', 'delhi', 'rajasthan'. Omit for All-India feed. */
  stateSlug?: string;
  /** Only fetch/return heatwave & extreme heat alerts (default: true). */
  heatOnly?: boolean;
  /** Fetch full CAP 1.2 XML details for matching entries (default: true). */
  fetchDetails?: boolean;
  /** Also fetch separate FetchPolygonXMLFile when detail XML omits inline polygons (default: true). */
  fetchPolygons?: boolean;
  /** Maximum number of detail XML requests per refresh (default: 20). */
  maxDetailFetches?: number;
  /** Cache TTL in ms (clamped to 15–30 minutes unless bypassCache is true). */
  cacheTtlMs?: number;
  /** Bypass local TTL cache (still sends If-None-Match if an ETag is cached). */
  bypassCache?: boolean;
  /** Optional custom fetch implementation for unit testing. */
  fetchImpl?: typeof fetch;
}

interface CacheEntry<T> {
  value: T;
  etag: string | null;
  cachedAtMs: number;
  expiresAtMs: number;
}

const feedCache = new Map<string, CacheEntry<SachetFetchResult>>();
const alertDetailCache = new Map<string, CacheEntry<SachetCapAlert>>();

function clampTtl(ttlMs?: number): number {
  const raw = typeof ttlMs === 'number' && Number.isFinite(ttlMs) ? ttlMs : DEFAULT_SACHET_CACHE_TTL_MS;
  return Math.min(MAX_SACHET_CACHE_TTL_MS, Math.max(MIN_SACHET_CACHE_TTL_MS, raw));
}

function setBoundedCache<T>(cache: Map<string, CacheEntry<T>>, key: string, entry: CacheEntry<T>): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, entry);
}

/** Clear in-memory SACHET caches (useful for tests). */
export function clearSachetCache(): void {
  feedCache.clear();
  alertDetailCache.clear();
}

/** Build a validated state-specific SACHET RSS URL. */
export function buildSachetStateRssUrl(stateSlug: string): string {
  const normalized = stateSlug.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!SAFE_STATE_SLUG_RE.test(normalized)) {
    throw new Error(`Invalid SACHET state slug: ${stateSlug}`);
  }
  return `${SACHET_BASE_URL}/rss/rss_${normalized}.xml`;
}

/** Build validated CAP detail / polygon URLs for a given identifier. */
export function buildSachetDetailUrl(identifier: string): string | null {
  const trimmed = identifier.trim();
  if (!trimmed || !SAFE_IDENTIFIER_RE.test(trimmed)) return null;
  return `${SACHET_BASE_URL}/FetchXMLFile?identifier=${encodeURIComponent(trimmed)}`;
}

export function buildSachetPolygonUrl(identifier: string): string | null {
  const trimmed = identifier.trim();
  if (!trimmed || !SAFE_IDENTIFIER_RE.test(trimmed)) return null;
  return `${SACHET_BASE_URL}/FetchPolygonXMLFile?identifier=${encodeURIComponent(trimmed)}`;
}

/**
 * Single-pass safe XML entity decoder (prevents double-unescaping like `&amp;lt;` -> `<`).
 * Leaves unknown named entities intact.
 */
export function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
          const code = parseInt(entity.slice(2), 16);
          if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
            return String.fromCodePoint(code);
          }
          return match;
        }
        if (entity.startsWith('#')) {
          const code = parseInt(entity.slice(1), 10);
          if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
            return String.fromCodePoint(code);
          }
          return match;
        }
        return match;
      }
    }
  });
}

function stripCdata(raw: string): string {
  const cdataMatch = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return cdataMatch ? cdataMatch[1] : raw;
}

function cleanText(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const withoutCdata = stripCdata(raw);
  const decoded = decodeXmlEntities(withoutCdata).replace(/\s+/g, ' ').trim();
  return decoded.length > 0 ? decoded : null;
}

function isSafeXmlPayload(text: string, maxBytes: number): { ok: true } | { ok: false; reason: string } {
  if (!text || text.trim().length === 0) {
    return { ok: false, reason: 'Empty XML/HTML payload received from SACHET' };
  }
  if (text.length > maxBytes) {
    return { ok: false, reason: `SACHET payload exceeded safety limit (${maxBytes} bytes)` };
  }
  if (UNSAFE_XML_DECL_RE.test(text)) {
    return { ok: false, reason: 'Rejected XML containing DOCTYPE/ENTITY declaration' };
  }
  return { ok: true };
}

/** Extract the text of the first matching XML tag (namespace-prefix optional, e.g. `cap:event` or `event`). */
function extractTagText(xml: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${escaped}>`, 'i');
  const match = xml.match(re);
  return match ? cleanText(match[1]) : null;
}

/** Extract the text of all matching XML tags (namespace-prefix optional). */
function extractAllTagContents(xml: string, tagName: string): string[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${escaped}>`, 'gi');
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    results.push(match[1]);
  }
  return results;
}

function extractIdentifierFromLink(link: string | null): string | null {
  if (!link) return null;
  const decoded = decodeXmlEntities(link).trim();
  try {
    const url = new URL(decoded, SACHET_BASE_URL);
    const id = url.searchParams.get('identifier');
    if (id && SAFE_IDENTIFIER_RE.test(id)) return id;
  } catch {
    const fallback = decoded.match(/[?&]identifier=([A-Za-z0-9._:-]+)/);
    if (fallback && SAFE_IDENTIFIER_RE.test(fallback[1])) return fallback[1];
  }
  return null;
}

export function classifyIssuingAuthority(sender: string | null, senderName: string | null): SachetIssuingAuthorityType {
  const combined = `${sender ?? ''} ${senderName ?? ''}`.toUpperCase();
  if (combined.includes('IMD') || combined.includes('INDIA METEOROLOGICAL')) {
    return 'IMD';
  }
  if (
    combined.includes('SDMA') ||
    combined.includes('DISASTER MANAGEMENT') ||
    combined.includes('STATE EMERGENCY') ||
    combined.includes('NDMA')
  ) {
    return 'SDMA';
  }
  return 'OTHER';
}

export function isHeatwaveText(...fields: Array<string | null | undefined>): boolean {
  return fields.some((field) => typeof field === 'string' && HEATWAVE_KEYWORD_REGEX.test(field));
}

/**
 * Parse a CAP 1.2 `<polygon>` text string ("lat1,lon1 lat2,lon2 ...") into validated `[lat, lng]` pairs.
 * Invalid coordinates or out-of-range lat/lng values are dropped; rings with < 3 valid points are ignored.
 */
export function parseCapPolygonString(rawPolygon: string | null | undefined): LatLngTuple[] {
  if (!rawPolygon) return [];
  const cleaned = cleanText(rawPolygon);
  if (!cleaned) return [];

  const points: LatLngTuple[] = [];
  const tokens = cleaned.split(/\s+/);
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length !== 2) continue;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      continue;
    }
    points.push([lat, lng]);
  }
  return points.length >= 3 ? points : [];
}

/** Extract all valid polygon rings from a CAP XML or FetchPolygonXMLFile payload. */
export function extractPolygonsFromXml(xml: string): LatLngTuple[][] {
  if (!isSafeXmlPayload(xml, MAX_XML_BYTES).ok) return [];
  const rawPolygons = extractAllTagContents(xml, 'polygon');
  const rings: LatLngTuple[][] = [];
  for (const rawPoly of rawPolygons) {
    const ring = parseCapPolygonString(rawPoly);
    if (ring.length >= 3) {
      rings.push(ring);
    }
  }
  return rings;
}

/**
 * Parse SACHET feed body (supports BOTH standard RSS 2.0 XML `<item>` entries AND
 * SACHET's observed HTML-rendered `<dd><a href="...FetchXMLFile?identifier=...">` format).
 * Deduplicates by CAP `identifier`.
 */
export function parseSachetFeed(
  body: string
): { ok: true; entries: SachetFeedEntry[]; duplicatesSkipped: number } | { ok: false; error: string } {
  const safety = isSafeXmlPayload(body, MAX_FEED_BYTES);
  if (!safety.ok) {
    return { ok: false, error: safety.reason };
  }

  const entries: SachetFeedEntry[] = [];
  const seenIds = new Set<string>();
  let duplicatesSkipped = 0;

  const pushEntry = (entry: SachetFeedEntry): void => {
    if (seenIds.has(entry.identifier)) {
      duplicatesSkipped++;
      return;
    }
    seenIds.add(entry.identifier);
    entries.push(entry);
  };

  // Mode 1: Standard RSS 2.0 XML <item> blocks
  const itemBlocks = extractAllTagContents(body, 'item');
  if (itemBlocks.length > 0) {
    for (const block of itemBlocks) {
      const link = extractTagText(block, 'link');
      const guid = extractTagText(block, 'guid');
      const id =
        extractIdentifierFromLink(link) ??
        extractIdentifierFromLink(guid) ??
        (guid && SAFE_IDENTIFIER_RE.test(guid) ? guid : null);
      if (!id) continue;

      const title = extractTagText(block, 'title') ?? '';
      const safeLink = buildSachetDetailUrl(id) ?? (link ?? '');
      pushEntry({
        identifier: id,
        title,
        link: safeLink,
        pubDate: extractTagText(block, 'pubDate'),
        category: extractTagText(block, 'category'),
        author: extractTagText(block, 'author'),
      });
    }
    return { ok: true, entries, duplicatesSkipped };
  }

  // Mode 2: Observed HTML-rendered SACHET feed (<dd><a href="...FetchXMLFile?identifier=...">title</a></dd><dt>...<span class="comments">date</span></dt>)
  const htmlEntryRe =
    /<dd>\s*<a[^>]+href=["']([^"']*FetchXMLFile\?[^"']*)["'][^>]*>([\s\S]*?)<\/a>\s*<\/dd>(?:\s*<dt>([\s\S]*?)<\/dt>)?/gi;
  let match: RegExpExecArray | null;
  while ((match = htmlEntryRe.exec(body)) !== null) {
    const rawHref = match[1];
    const rawTitle = match[2];
    const dtBlock = match[3] ?? '';
    const dateMatch = dtBlock.match(/<span[^>]*class=["']comments["'][^>]*>([\s\S]*?)<\/span>/i);

    const id = extractIdentifierFromLink(rawHref);
    if (!id) continue;

    const title = cleanText(rawTitle.replace(/<[^>]+>/g, '')) ?? '';
    const pubDate = dateMatch ? cleanText(dateMatch[1].replace(/<[^>]+>/g, '')) : null;
    const safeLink = buildSachetDetailUrl(id);
    if (!safeLink) continue;

    pushEntry({
      identifier: id,
      title,
      link: safeLink,
      pubDate,
      category: null,
      author: null,
    });
  }

  return { ok: true, entries, duplicatesSkipped };
}

/**
 * Parse a CAP 1.2 XML alert document returned by `FetchXMLFile?identifier=<ID>`.
 */
export function parseSachetCapXml(
  xml: string,
  meta: {
    identifierHint?: string;
    pubDate?: string | null;
    etag?: string | null;
    retrievedAt?: string;
  } = {}
): { ok: true; alert: SachetCapAlert } | { ok: false; error: string } {
  const safety = isSafeXmlPayload(xml, MAX_XML_BYTES);
  if (!safety.ok) {
    return { ok: false, error: safety.reason };
  }

  if (!/<(?:[A-Za-z_][\w.-]*:)?alert(?:\s|>)/i.test(xml)) {
    return { ok: false, error: 'Document does not contain a valid CAP <alert> element' };
  }

  const parsedId = extractTagText(xml, 'identifier');
  const identifier = (parsedId && SAFE_IDENTIFIER_RE.test(parsedId) ? parsedId : null) ?? meta.identifierHint ?? null;
  if (!identifier || !SAFE_IDENTIFIER_RE.test(identifier)) {
    return { ok: false, error: 'CAP alert is missing a valid identifier' };
  }

  const detailUrl = buildSachetDetailUrl(identifier);
  const polygonUrl = buildSachetPolygonUrl(identifier);
  if (!detailUrl || !polygonUrl) {
    return { ok: false, error: 'Failed to construct safe SACHET URLs for identifier' };
  }

  const sender = extractTagText(xml, 'sender');
  const senderName = extractTagText(xml, 'senderName');
  const event = extractTagText(xml, 'event');
  const category = extractTagText(xml, 'category');
  const headline = extractTagText(xml, 'headline');
  const description = extractTagText(xml, 'description');

  // Parse all <cap:geocode><cap:valueName>...</cap:valueName><cap:value>...</cap:value></cap:geocode>
  const geocodeBlocks = extractAllTagContents(xml, 'geocode');
  const geocodes: SachetGeocode[] = [];
  for (const block of geocodeBlocks) {
    const valueName = extractTagText(block, 'valueName');
    const value = extractTagText(block, 'value');
    if (valueName && value) {
      geocodes.push({ valueName, value });
    }
  }

  const polygons = extractPolygonsFromXml(xml);

  return {
    ok: true,
    alert: {
      identifier,
      sourceType: 'OFFICIAL_CAP_BULLETIN',
      isOfficialWarning: true,
      issuingAuthorityType: classifyIssuingAuthority(sender, senderName),
      sender,
      senderName,
      sent: extractTagText(xml, 'sent'),
      status: extractTagText(xml, 'status'),
      msgType: extractTagText(xml, 'msgType'),
      event,
      category,
      urgency: extractTagText(xml, 'urgency'),
      severity: extractTagText(xml, 'severity'),
      certainty: extractTagText(xml, 'certainty'),
      effective: extractTagText(xml, 'effective'),
      onset: extractTagText(xml, 'onset'),
      expires: extractTagText(xml, 'expires'),
      headline,
      description,
      instruction: extractTagText(xml, 'instruction'),
      areaDesc: extractTagText(xml, 'areaDesc'),
      geocodes,
      polygons,
      isHeatRelated: isHeatwaveText(event, headline, description),
      detailUrl,
      polygonUrl,
      pubDate: meta.pubDate ?? null,
      etag: meta.etag ?? null,
      retrievedAt: meta.retrievedAt ?? new Date().toISOString(),
    },
  };
}

/**
 * Ray-casting point-in-polygon check for `[lat, lng]` coordinate rings.
 * Note: Returns false for degenerate rings (< 3 vertices) or non-finite inputs.
 */
export function isPointInPolygon(lat: number, lng: number, polygon: LatLngTuple[]): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || polygon.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [latI, lngI] = polygon[i];
    const [latJ, lngJ] = polygon[j];
    const intersects =
      (latI > lat) !== (latJ > lat) &&
      lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

/** Filter official alerts whose polygon geometry contains `(lat, lng)`. */
export function matchAlertsForLocation(alerts: SachetCapAlert[], lat: number, lng: number): SachetCapAlert[] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  return alerts.filter((alert) => alert.polygons.some((ring) => isPointInPolygon(lat, lng, ring)));
}

function createAbortSignal(timeoutMs: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

function buildSachetHeaders(etag?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': SACHET_USER_AGENT,
    Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, text/html;q=0.5',
  };
  if (etag) {
    headers['If-None-Match'] = etag;
  }
  return headers;
}

async function fetchAlertDetail(
  entry: SachetFeedEntry,
  options: {
    fetchPolygons: boolean;
    cacheTtlMs: number;
    fetchImpl: typeof fetch;
  }
): Promise<SachetCapAlert | null> {
  const now = Date.now();
  const cached = alertDetailCache.get(entry.identifier);
  if (cached && now < cached.expiresAtMs) {
    return cached.value;
  }

  const detailUrl = buildSachetDetailUrl(entry.identifier);
  if (!detailUrl) return null;

  try {
    const res = await options.fetchImpl(detailUrl, {
      method: 'GET',
      headers: buildSachetHeaders(cached?.etag),
      signal: createAbortSignal(SACHET_FETCH_TIMEOUT_MS),
    });

    if (res.status === 304 && cached) {
      const refreshed: CacheEntry<SachetCapAlert> = {
        ...cached,
        cachedAtMs: now,
        expiresAtMs: now + options.cacheTtlMs,
      };
      setBoundedCache(alertDetailCache, entry.identifier, refreshed);
      return cached.value;
    }

    if (!res.ok) {
      return null;
    }

    const xml = await res.text();
    const etag = res.headers.get('etag');
    const parsed = parseSachetCapXml(xml, {
      identifierHint: entry.identifier,
      pubDate: entry.pubDate,
      etag,
      retrievedAt: new Date().toISOString(),
    });
    if (!parsed.ok) {
      return null;
    }

    const alert = parsed.alert;

    // Fetch companion polygon XML if detail document did not embed inline polygons.
    if (options.fetchPolygons && alert.polygons.length === 0) {
      try {
        const polyRes = await options.fetchImpl(alert.polygonUrl, {
          method: 'GET',
          headers: buildSachetHeaders(),
          signal: createAbortSignal(SACHET_FETCH_TIMEOUT_MS),
        });
        if (polyRes.ok) {
          const polyXml = await polyRes.text();
          const extraRings = extractPolygonsFromXml(polyXml);
          if (extraRings.length > 0) {
            alert.polygons = extraRings;
          }
        }
      } catch {
        // Polygon enrichment is best-effort; keep parsed CAP alert metadata intact.
      }
    }

    setBoundedCache(alertDetailCache, entry.identifier, {
      value: alert,
      etag: etag ?? cached?.etag ?? null,
      cachedAtMs: now,
      expiresAtMs: now + options.cacheTtlMs,
    });
    return alert;
  } catch {
    return null;
  }
}

const DEFAULT_ATTRIBUTION =
  'Official alerts sourced from NDMA SACHET CAP v1.2 (originating IMD/SDMA sender preserved per alert). ' +
  'Not a ThermaShield-calculated forecast.';

/**
 * Fetch official active alerts from NDMA SACHET CAP v1.2 public feeds.
 *
 * Uses ETag / If-None-Match conditional requests and a bounded 15–30 min in-memory cache.
 * Returns explicit honest statuses (`LIVE`, `NOT_MODIFIED_CACHED`, `BLOCKED`, `UNAVAILABLE`, `ERROR`)
 * and never fabricates alerts when upstream is blocked, unreachable, or invalid.
 */
export async function fetchSachetAlerts(options: FetchSachetOptions = {}): Promise<SachetFetchResult> {
  const heatOnly = options.heatOnly ?? true;
  const fetchDetails = options.fetchDetails ?? true;
  const fetchPolygons = options.fetchPolygons ?? true;
  const maxDetailFetches = Math.max(0, Math.min(50, options.maxDetailFetches ?? 20));
  const cacheTtlMs = clampTtl(options.cacheTtlMs);
  const fetchImpl = options.fetchImpl ?? fetch;

  let feedUrl = SACHET_INDIA_RSS_URL;
  if (options.stateSlug) {
    try {
      feedUrl = buildSachetStateRssUrl(options.stateSlug);
    } catch (err: unknown) {
      return {
        status: 'ERROR',
        feedUrl: SACHET_INDIA_RSS_URL,
        httpStatus: 0,
        etag: null,
        fromCache: false,
        retrievedAt: new Date().toISOString(),
        isOfficialFeed: true,
        alerts: [],
        feedEntryCount: 0,
        duplicatesSkipped: 0,
        errorMessage: err instanceof Error ? err.message : 'Invalid state slug',
        attribution: DEFAULT_ATTRIBUTION,
      };
    }
  }

  const cacheKey = `${feedUrl}|heatOnly=${heatOnly}|details=${fetchDetails}|poly=${fetchPolygons}`;
  const now = Date.now();
  const cached = feedCache.get(cacheKey);

  if (!options.bypassCache && cached && now < cached.expiresAtMs) {
    return {
      ...cached.value,
      status: 'NOT_MODIFIED_CACHED',
      fromCache: true,
    };
  }

  try {
    const response = await fetchImpl(feedUrl, {
      method: 'GET',
      headers: buildSachetHeaders(cached?.etag),
      signal: createAbortSignal(SACHET_FETCH_TIMEOUT_MS),
    });

    if (response.status === 304 && cached) {
      const updated: SachetFetchResult = {
        ...cached.value,
        status: 'NOT_MODIFIED_CACHED',
        httpStatus: 304,
        fromCache: true,
      };
      setBoundedCache(feedCache, cacheKey, {
        value: updated,
        etag: cached.etag,
        cachedAtMs: now,
        expiresAtMs: now + cacheTtlMs,
      });
      return updated;
    }

    if (response.status === 403 || response.status === 401) {
      return {
        status: 'BLOCKED',
        feedUrl,
        httpStatus: response.status,
        etag: null,
        fromCache: false,
        retrievedAt: new Date().toISOString(),
        isOfficialFeed: true,
        alerts: [],
        feedEntryCount: 0,
        duplicatesSkipped: 0,
        errorMessage: `NDMA SACHET returned HTTP ${response.status} (access blocked/restricted for this client IP or method).`,
        attribution: DEFAULT_ATTRIBUTION,
      };
    }

    if (!response.ok) {
      return {
        status: 'UNAVAILABLE',
        feedUrl,
        httpStatus: response.status,
        etag: null,
        fromCache: false,
        retrievedAt: new Date().toISOString(),
        isOfficialFeed: true,
        alerts: [],
        feedEntryCount: 0,
        duplicatesSkipped: 0,
        errorMessage: `NDMA SACHET feed returned HTTP ${response.status}.`,
        attribution: DEFAULT_ATTRIBUTION,
      };
    }

    const body = await response.text();
    const etag = response.headers.get('etag');
    const parsedFeed = parseSachetFeed(body);
    if (!parsedFeed.ok) {
      return {
        status: 'ERROR',
        feedUrl,
        httpStatus: response.status,
        etag,
        fromCache: false,
        retrievedAt: new Date().toISOString(),
        isOfficialFeed: true,
        alerts: [],
        feedEntryCount: 0,
        duplicatesSkipped: 0,
        errorMessage: parsedFeed.error,
        attribution: DEFAULT_ATTRIBUTION,
      };
    }

    const candidates = heatOnly
      ? parsedFeed.entries.filter((entry) => isHeatwaveText(entry.title, entry.category))
      : parsedFeed.entries;

    const alerts: SachetCapAlert[] = [];
    const seenAlertIds = new Set<string>();

    if (fetchDetails) {
      const slice = candidates.slice(0, maxDetailFetches);
      for (const entry of slice) {
        if (seenAlertIds.has(entry.identifier)) continue;
        const detail = await fetchAlertDetail(entry, { fetchPolygons, cacheTtlMs, fetchImpl });
        if (detail && (!heatOnly || detail.isHeatRelated)) {
          seenAlertIds.add(detail.identifier);
          alerts.push(detail);
        }
      }
    } else {
      for (const entry of candidates) {
        if (seenAlertIds.has(entry.identifier)) continue;
        const detailUrl = buildSachetDetailUrl(entry.identifier);
        const polygonUrl = buildSachetPolygonUrl(entry.identifier);
        if (!detailUrl || !polygonUrl) continue;
        seenAlertIds.add(entry.identifier);
        alerts.push({
          identifier: entry.identifier,
          sourceType: 'OFFICIAL_CAP_BULLETIN',
          isOfficialWarning: true,
          issuingAuthorityType: classifyIssuingAuthority(entry.author, entry.author),
          sender: entry.author,
          senderName: entry.author,
          sent: entry.pubDate,
          status: null,
          msgType: null,
          event: null,
          category: entry.category,
          urgency: null,
          severity: null,
          certainty: null,
          effective: null,
          onset: null,
          expires: null,
          headline: entry.title || null,
          description: null,
          instruction: null,
          areaDesc: null,
          geocodes: [],
          polygons: [],
          isHeatRelated: isHeatwaveText(entry.title, entry.category),
          detailUrl,
          polygonUrl,
          pubDate: entry.pubDate,
          etag: null,
          retrievedAt: new Date().toISOString(),
        });
      }
    }

    const result: SachetFetchResult = {
      status: 'LIVE',
      feedUrl,
      httpStatus: response.status,
      etag,
      fromCache: false,
      retrievedAt: new Date().toISOString(),
      isOfficialFeed: true,
      alerts,
      feedEntryCount: parsedFeed.entries.length,
      duplicatesSkipped: parsedFeed.duplicatesSkipped,
      errorMessage: null,
      attribution: DEFAULT_ATTRIBUTION,
    };

    setBoundedCache(feedCache, cacheKey, {
      value: result,
      etag,
      cachedAtMs: now,
      expiresAtMs: now + cacheTtlMs,
    });

    return result;
  } catch (err: unknown) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return {
      status: 'UNAVAILABLE',
      feedUrl,
      httpStatus: 0,
      etag: null,
      fromCache: false,
      retrievedAt: new Date().toISOString(),
      isOfficialFeed: true,
      alerts: [],
      feedEntryCount: 0,
      duplicatesSkipped: 0,
      errorMessage: isAbort
        ? `NDMA SACHET request timed out after ${SACHET_FETCH_TIMEOUT_MS}ms.`
        : err instanceof Error
        ? err.message
        : 'NDMA SACHET connection failure',
      attribution: DEFAULT_ATTRIBUTION,
    };
  }
}
