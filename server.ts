import dotenv from 'dotenv';
dotenv.config();

import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { checkSupabaseHealth, isSupabaseConfigured } from './src/server/db.js';
import {
  getWards,
  getWardById,
  getWardDemographics,
  getProtectionAssets,
  getProtectionPointsForCitizen,
  getHealthcareFacilities,
  getActiveMunicipalAlerts,
  getWeatherObservations,
  getWeatherForecasts,
  getWardRiskSnapshots,
  saveWardRiskSnapshots,
} from './src/server/databaseService.js';
import {
  ALL_REGIONAL_WARDS,
  MAHARASHTRA_WARDS,
  NATIONAL_WARDS,
  PUNE_WARDS,
  resolveWardByCoords,
  PROTECTION_POINTS,
  HEALTHCARE_FACILITIES,
  calculateDistanceKm,
  PUNE_LANDMARKS,
  REGIONAL_LANDMARKS,
} from './src/server/geoData.js';
import { reverseGeocodeGoogle, searchAddressGoogle } from './src/server/googleGeocodingService.js';
import { fetchNearbyProtectionPlaces } from './src/server/googlePlacesService.js';
import { calculateWBGT, calculateUTCI, calculateHeatIndex, categorizeThermalStress, calculateCompositeRiskScore, compositeRiskBreakdown, getThermalCitizenExplanation, estimateMeanRadiantTemperature } from './src/server/thermalEngine.js';
import { fetchWeatherData } from './src/server/weatherService.js';
import { DataUnavailableError, unavailableBody } from './src/server/dataStatus.js';
import { evaluateHumanHeatImpact } from './src/server/humanImpactEngine.js';
import { generateRoutes } from './src/server/routingEngine.js';
import { getAdaptiveRecommendations, getCitizenAlerts, mapAlertHistoryRows } from './src/server/intelligenceEngine.js';
import { IMD_HEATWAVE_CRITERIA } from './src/server/heatwaveClassifier.js';
import { generateLongRangeEarlyWarning } from './src/server/longRangeEarlyWarning.js';
import { generateSpatialHeatmap, fetchMultiPointWeather } from './src/server/spatialHeatmapService.js';
import { fetchNearbyHealthcareFromOSM, getHealthcareFacilityById, calculateHealthcareRoute } from './src/server/healthcareService.js';
import { RiskLevel, ProtectionSummary, WardInfo, CitizenMyRiskData, CitizenHeatRiskResponse, LocalRiskMapAreaFeature, LocalRiskMapResponse } from './src/server/types.js';
import {
  getMunicipalSummary,
  getMunicipalWards,
  getMunicipalActions,
  updateMunicipalActionStatus,
  getProtectionResources,
  getMunicipalAlertsList,
  addMunicipalAlert,
} from './src/server/municipalData.js';
import {
  getHealthcareSummary,
  getFacilityProfile,
  updateFacilityProfile,
  toggleChecklistItem,
  getHealthcareSettings,
  updateHealthcareSettings,
} from './src/server/healthcareWorkspaceService.js';
import { ALL_LOCATIONS } from './src/data/allLocations.js';
import {
  getProfile,
  upsertProfile,
  saveOnboarding,
  getOnboarding,
  submitInstitutionalRequest,
  getInstitutionalRequests,
  reviewInstitutionalRequest,
  getApprovalConfigs,
  isAuthorizedApprover,
} from './src/server/authProfileService.js';
import {
  requireAuth,
  requireApprover,
  requireApprovedRole,
  AuthenticatedRequest,
} from './src/server/authMiddleware.js';
import { checkAllProvidersHealth } from './src/services/data/providerHealthService.js';
import { ingestAndAuditAllSources } from './src/services/validation/provenanceLedger.js';
import { generateMultiHorizonLadder } from './src/services/earlyWarning/multiHorizonLadder.js';
import { checkServerEnv } from './src/server/envCheck.js';
import { fuseMultiSourceRecords } from './src/services/fusion/multiSourceFusionEngine.js';
import { fetchSachetAlerts, matchAlertsForLocation } from './src/services/data/sachet/sachetCapClient.js';
import {
  getImdGatewayConfigStatus,
  resolveNearestImdObservation,
  resolveNearestImdCityForecast,
  getActiveImdDistrictNowcasts,
} from './src/services/data/imd/imdApiGateway.js';
import { getGoogleApiTelemetry } from './src/services/data/google/googleMapsClient.js';
import { supabase as serverSupabase } from './src/server/supabase.js';
import { buildGroundedHeatContext } from './src/server/aiContextBuilder.js';
import { getAiConfigStatus, runAiChat, runAiInsight } from './src/server/aiProviderRouter.js';
import { AiInsightSurface, AiLanguage, AiModelChoice, AiWorkspaceRole } from './src/server/aiTypes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '1mb' }));

// Zero-dependency baseline HTTP security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-src 'self' https://accounts.google.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self';"
    );
  }
  next();
});

// Zero-dependency bounded LRU/TTL in-memory rate limiter using req.ip (never raw X-Forwarded-For)
interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function createBoundedRateStore(maxKeys = 5000) {
  const store = new Map<string, RateLimitBucket>();

  const prune = (now: number) => {
    if (store.size < maxKeys) return;
    for (const [k, v] of store) {
      if (now > v.resetAt) store.delete(k);
    }
    while (store.size >= maxKeys) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  };

  return {
    consume(key: string, max: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
      const now = Date.now();
      const existing = store.get(key);
      if (!existing || now > existing.resetAt) {
        prune(now);
        store.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfterSec: 0 };
      }
      // Refresh insertion order for approximate LRU behavior
      store.delete(key);
      existing.count += 1;
      store.set(key, existing);
      if (existing.count > max) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
      }
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter(opts: {
  name: string;
  windowMs: number;
  max: number;
  maxKeys?: number;
  keyFn?: (req: Request) => string;
}) {
  const store = createBoundedRateStore(opts.maxKeys ?? 5000);
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${opts.name}:${opts.keyFn ? opts.keyFn(req) : getClientIp(req)}`;
    const result = store.consume(key, opts.max, opts.windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        retryAfterSec: result.retryAfterSec,
      });
    }
    next();
  };
}

const routeProxyLimiter = createRateLimiter({ name: 'route', windowMs: 60_000, max: 30 });
const geoPlacesLimiter = createRateLimiter({ name: 'geo', windowMs: 60_000, max: 40 });
const heatmapLimiter = createRateLimiter({ name: 'heatmap', windowMs: 60_000, max: 30 });
const dataLayerLimiter = createRateLimiter({ name: 'data', windowMs: 60_000, max: 30 });
const dataRefreshLimiter = createRateLimiter({ name: 'data-refresh', windowMs: 60_000, max: 6 });
const sachetAlertsLimiter = createRateLimiter({ name: 'sachet', windowMs: 60_000, max: 20 });
const aiChatLimiter = createRateLimiter({ name: 'ai-chat', windowMs: 60_000, max: 12 });
const aiInsightsLimiter = createRateLimiter({ name: 'ai-insights', windowMs: 60_000, max: 10 });

const dataEndpointRateLimit = (req: Request, res: Response, next: NextFunction) => {
  if (req.query.refresh === 'true') {
    return dataRefreshLimiter(req, res, next);
  }
  return dataLayerLimiter(req, res, next);
};

// Helper for strict coordinate validation across POST/GET handlers
function isValidLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Helper to handle RiskLevel | 'UNKNOWN' | null safely across routes
function normalizeThermalRisk(level: unknown): RiskLevel | null {
  if (level === 'Low' || level === 'Moderate' || level === 'High' || level === 'Extreme') {
    return level;
  }
  return null;
}

// ==========================================
// ASYNC ERROR SAFETY (Express 4 does not catch rejected promises from async handlers)
// Wraps every route handler so a thrown DataUnavailableError becomes a structured 503
// instead of an unhandled rejection that would crash the Node process.
// ==========================================
for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
  const original = (app as any)[method].bind(app);
  (app as any)[method] = (routePath: any, ...handlers: any[]) => {
    if (handlers.length === 0) return original(routePath); // app.get(setting)
    const wrapped = handlers.map((h) =>
      typeof h === 'function' && h.length < 4
        ? (req: Request, res: Response, next: NextFunction) => {
            try {
              const out = h(req, res, next);
              if (out && typeof out.then === 'function') out.catch(next);
            } catch (e) {
              next(e);
            }
          }
        : h
    );
    return original(routePath, ...wrapped);
  };
}

// ==========================================
// PRODUCTION & DEVELOPMENT CORS (fail-closed in production)
// ==========================================
function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

const configuredOrigins = [
  ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ...(process.env.FRONTEND_URL || '').split(','),
]
  .map(normalizeOrigin)
  .filter(Boolean);

// Optional explicit preview hostnames/patterns (comma-separated, e.g. "exact-preview.pages.dev")
// No broad *.pages.dev or *.workers.dev wildcards are enabled by default.
const configuredOriginHosts = (process.env.ALLOWED_ORIGIN_PATTERNS || '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

const devOrigins = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

function originHostname(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin) {
    const normalized = normalizeOrigin(origin);
    const host = originHostname(normalized);
    const isProduction = process.env.NODE_ENV === 'production';

    const matchesExplicitOrigin = configuredOrigins.includes(normalized);
    const matchesExplicitPattern =
      !!host &&
      normalized.startsWith('https://') &&
      configuredOriginHosts.some((allowed) => host === allowed);
    const matchesDevOrigin = !isProduction && devOrigins.includes(normalized);

    // Fail closed in production when no origins are explicitly configured.
    const isAllowed = matchesExplicitOrigin || matchesExplicitPattern || matchesDevOrigin;

    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      // The API uses no cookies (Bearer/Authorization header only), so credentialed CORS is not needed.
    }
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// ==========================================
// PRODUCTION HEALTH & READINESS ENDPOINTS
// ==========================================
app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    service: 'ThermaShield-360-Engine',
    environment: process.env.NODE_ENV || 'development',
  });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    service: 'ThermaShield-360-Engine',
  });
});

app.get('/api/health/diagnostics', async (_req: Request, res: Response) => {
  try {
    const dbHealth = await checkSupabaseHealth();
    const googleTelemetry = getGoogleApiTelemetry();
    const imdStatus = getImdGatewayConfigStatus();
    const hasGoogleKey = Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY);
    const hasOpenAqKey = Boolean(process.env.OPENAQ_API_KEY);
    const hasFirmsKey = Boolean(process.env.NASA_FIRMS_MAP_KEY);
    const hasCdsKey = Boolean(process.env.COPERNICUS_CDS_API_KEY);

    // Honest per-provider capability & telemetry (never hardcode live availability as true).
    const providerTelemetry = {
      openMeteo: { supported: true, configured: true, requiresKey: false, transport: 'direct', lastStatus: 'UNKNOWN', lastSuccessAt: null, freshness: 'UNKNOWN' },
      ecmwf: { supported: true, configured: true, requiresKey: false, transport: 'open-meteo-proxy', lastStatus: 'UNKNOWN', lastSuccessAt: null, freshness: 'UNKNOWN' },
      noaaGfs: { supported: true, configured: true, requiresKey: false, transport: 'open-meteo-proxy', lastStatus: 'UNKNOWN', lastSuccessAt: null, freshness: 'UNKNOWN' },
      noaaGefs: { supported: true, configured: true, requiresKey: false, transport: 'open-meteo-proxy', lastStatus: 'UNKNOWN', lastSuccessAt: null, freshness: 'UNKNOWN' },
      era5: { supported: true, configured: true, requiresKey: false, transport: 'open-meteo-archive-proxy', lastStatus: 'UNKNOWN', lastSuccessAt: null, freshness: 'UNKNOWN' },
      imd: { supported: true, configured: imdStatus.configured, requiresKey: true, transport: 'direct-static-ip', lastStatus: imdStatus.configured ? 'UNKNOWN' : 'UNCONFIGURED', lastSuccessAt: null, freshness: 'UNKNOWN' },
      copernicusCds: { supported: false, configured: hasCdsKey, requiresKey: true, transport: 'not-wired', lastStatus: 'NOT_WIRED', lastSuccessAt: null, freshness: 'UNAVAILABLE' },
      nasaFirms: { supported: true, configured: hasFirmsKey, requiresKey: true, transport: 'direct', lastStatus: hasFirmsKey ? 'UNKNOWN' : 'UNCONFIGURED', lastSuccessAt: null, freshness: 'UNKNOWN' },
      openAq: { supported: true, configured: hasOpenAqKey, requiresKey: true, transport: 'direct', lastStatus: hasOpenAqKey ? 'UNKNOWN' : 'UNCONFIGURED', lastSuccessAt: null, freshness: 'UNKNOWN' },
      googleGeocoding: { supported: true, configured: hasGoogleKey, requiresKey: true, transport: 'direct', lastStatus: googleTelemetry.geocoding.status, lastSuccessAt: googleTelemetry.geocoding.lastSuccessAt, freshness: googleTelemetry.geocoding.lastCheckedAt ? 'RECORDED' : 'UNKNOWN' },
      googlePlaces: { supported: true, configured: hasGoogleKey, requiresKey: true, transport: 'direct', lastStatus: googleTelemetry.places.status, lastSuccessAt: googleTelemetry.places.lastSuccessAt, freshness: googleTelemetry.places.lastCheckedAt ? 'RECORDED' : 'UNKNOWN' },
      googleRoutes: { supported: true, configured: hasGoogleKey, requiresKey: true, transport: 'direct', lastStatus: googleTelemetry.routes.status, lastSuccessAt: googleTelemetry.routes.lastSuccessAt, freshness: googleTelemetry.routes.lastCheckedAt ? 'RECORDED' : 'UNKNOWN' },
    };

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: dbHealth,
      dataMode: (process.env.DATA_MODE || 'live').trim().toLowerCase(),
      // Backward-compatible summary flags: true means "keyless public endpoint supported" or "env key present",
      // NOT live reachability. Use providerTelemetry or /api/data/health for actual live status.
      configuredProviders: {
        openMeteo: true,
        ecmwf: true,
        noaaGfs: true,
        noaaGefs: true,
        imd: imdStatus.configured,
        copernicusEra5: hasCdsKey,
        copernicusEra5Wired: false,
        nasaFirms: hasFirmsKey,
        openAq: hasOpenAqKey,
        googleMaps: hasGoogleKey,
      },
      providerTelemetry,
      providerNotes: {
        configuredVsLive: 'configuredProviders reflects configuration/support only, NOT live reachability. Check /api/data/health?lat=&lng= for probed status.',
        ecmwfNoaaEra5Proxy: 'ECMWF IFS, NOAA GFS/GEFS, and recent T-7d ERA5 samples are fetched via Open-Meteo proxy endpoints.',
        copernicusEra5: 'COPERNICUS_CDS_API_KEY is reported for diagnostics only and is not currently wired to a live CDS API client.',
      },
    });
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/health/diagnostics:', err);
    res.status(500).json({ status: 'degraded', error: 'Diagnostic error' });
  }
});

// Helper to parse query coords. Missing/invalid coordinates are an error (HTTP 400) — never a silent default.
function parseCoords(req: Request): { lat: number; lng: number } {
  let lat = parseFloat(req.query.lat as string);
  let lng = parseFloat((req.query.lng ?? req.query.lon) as string);
  if (isNaN(lat) || isNaN(lng)) {
    const bodyLat = (req as any).body?.lat;
    const bodyLng = (req as any).body?.lng ?? (req as any).body?.lon;
    if (bodyLat !== undefined && bodyLng !== undefined) {
      lat = parseFloat(bodyLat);
      lng = parseFloat(bodyLng);
    }
  }
  if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) {
    throw new DataUnavailableError('request', 'INVALID_COORDINATES', 'Valid lat and lng query parameters are required');
  }
  return { lat, lng };
}

// The Municipal dashboard is scoped to the Pune Municipal Corporation. Its endpoints are called without
// coordinates by design, so they use this EXPLICIT reference point (the PMC operating area), not a hidden default.
const MUNICIPAL_REFERENCE = { lat: 18.5204, lng: 73.8567 };
function parseCoordsOrMunicipalReference(req: Request): { lat: number; lng: number } {
  try {
    return parseCoords(req);
  } catch {
    return MUNICIPAL_REFERENCE;
  }
}

// Resolve location or ward using real Google Geocoding API with nationwide coverage
async function resolveLocationOrWard(
  req: Request,
  lat: number,
  lng: number
): Promise<{ ward: WardInfo; city: string; state: string; formattedAddress: string }> {
  const customName = (req.query.name as string) || (req.query.location as string);
  const matchedWard = resolveWardByCoords(lat, lng);
  const distKm = calculateDistanceKm(lat, lng, matchedWard.center[0], matchedWard.center[1]);

  // If directly within or very close to one of the modeled regional wards
  if (distKm <= 8) {
    const wardToUse = customName && customName.trim()
      ? { ...matchedWard, name: customName.trim() }
      : matchedWard;
    wardToUse.profileAvailable = matchedWard.profileAvailable !== false && matchedWard.vulnerabilityIndex !== null; // true only for wards with curated demographic/UHI profiles
    return {
      ward: wardToUse,
      city: matchedWard.city || 'Urban District',
      state: matchedWard.state || 'Maharashtra',
      formattedAddress: `${wardToUse.name}, ${matchedWard.city || ''}, ${matchedWard.state || 'India'}`.replace(', ,', ','),
    };
  }

  let geocoded: Awaited<ReturnType<typeof reverseGeocodeGoogle>> | null = null;

  try {
    geocoded = await reverseGeocodeGoogle(lat, lng);
  } catch (geoErr) {
    console.warn('[resolveLocationOrWard] Reverse geocoding unavailable:', (geoErr as Error)?.message || geoErr);
  }

  const coordLabel = `Location (${lat.toFixed(4)}°, ${lng.toFixed(4)}°)`;
  const city = geocoded?.locality || (customName ? customName.split(',')[0].trim() : '');
  const state = geocoded?.administrativeArea || '';
  const name = customName && customName.trim() ? customName.trim() : (geocoded?.displayName || coordLabel);

  const delta = 0.015;
  const wardBounds: [number, number][] = geocoded?.bounds
    ? [
        [geocoded.bounds.northeast.lat, geocoded.bounds.southwest.lng],
        [geocoded.bounds.northeast.lat, geocoded.bounds.northeast.lng],
        [geocoded.bounds.southwest.lat, geocoded.bounds.northeast.lng],
        [geocoded.bounds.southwest.lat, geocoded.bounds.southwest.lng],
        [geocoded.bounds.northeast.lat, geocoded.bounds.southwest.lng],
      ]
    : [[lat + delta, lng - delta], [lat + delta, lng + delta], [lat - delta, lng + delta], [lat - delta, lng - delta], [lat + delta, lng - delta]] as [number, number][];

  const ward: WardInfo = {
    id: `loc-${lat.toFixed(4)}-${lng.toFixed(4)}`,
    name,
    zone: geocoded?.sublocality || geocoded?.neighborhood || 'Unresolved area',
    city,
    state,
    regionType: (state.toLowerCase().includes('maharashtra') ? 'Maharashtra' : 'National') as any,
    center: [lat, lng],
    bounds: wardBounds,
    // Outside the curated ward dataset: NO population/vulnerability/UHI is known. Never borrow the nearest
    // curated ward's values or invent defaults.
    population: null,
    vulnerableCount: null,
    treeCanopyPct: null,
    builtDensityPct: null,
    vulnerabilityIndex: null,
    uhiOffsetDegC: null,
    highRiskAreas: [],
    lowRiskAreas: [],
    profileAvailable: false,
  };

  return { ward, city, state, formattedAddress: geocoded?.formattedAddress || coordLabel };
}

// ==========================================
// INTELLIGENCE READINESS & BOOT CHECK ENDPOINT
// ==========================================
app.get('/api/intelligence/readiness', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);

    const dbHealth = await checkSupabaseHealth();
    let weatherStatus: 'verified' | 'degraded' | 'unavailable' = 'unavailable';
    let forecastStatus: 'verified' | 'degraded' | 'unavailable' | 'partial' = 'unavailable';
    let thermalEngineStatus: 'ready' | 'degraded' | 'unavailable' = 'unavailable';
    let riskEngineStatus: 'ready' | 'degraded' | 'unavailable' = 'unavailable';
    let hyperlocalStatus: 'ready' | 'partial' | 'unavailable' = 'partial';

    try {
      const weather = await fetchWeatherData(lat, lng);
      if (weather && weather.current) {
        if (weather.source === 'LIVE') {
          weatherStatus = 'verified';
          forecastStatus = weather.daily && weather.daily.length > 0 ? 'verified' : 'partial';
          thermalEngineStatus = 'ready';
          riskEngineStatus = 'ready';
        } else if (weather.source === 'STALE' || weather.status === 'STALE') {
          weatherStatus = 'degraded';
          forecastStatus = weather.daily && weather.daily.length > 0 ? 'partial' : 'unavailable';
          thermalEngineStatus = 'degraded';
          riskEngineStatus = 'degraded';
        } else {
          weatherStatus = 'degraded';
          forecastStatus = 'unavailable';
          thermalEngineStatus = 'degraded';
          riskEngineStatus = 'degraded';
        }
      }
    } catch (wErr) {
      console.warn('[Readiness] Weather probe notice:', (wErr as Error)?.message || wErr);
      weatherStatus = 'unavailable';
      forecastStatus = 'unavailable';
      thermalEngineStatus = 'unavailable';
      riskEngineStatus = 'unavailable';
    }

    if (dbHealth.connected) {
      hyperlocalStatus = 'ready';
    }

    // Derive external provider statuses strictly from live probe results (never hardcoded VERIFIED).
    const probeMap = new Map<string, string>();
    try {
      const reports = await checkAllProvidersHealth(lat, lng, false);
      for (const r of reports) {
        if (r?.id && r?.status) {
          probeMap.set(r.id, r.status);
        }
      }
    } catch (probeErr) {
      console.warn('[Readiness] Provider health probe notice:', (probeErr as Error)?.message || probeErr);
    }

    const mapProbeStatus = (providerId: string): string => {
      const s = probeMap.get(providerId);
      if (!s) return 'NOT_PROBED';
      if (s === 'LIVE') return 'VERIFIED';
      return s;
    };

    const sources = [
      {
        name: 'Open-Meteo NWP',
        status: weatherStatus === 'verified' ? 'VERIFIED' : weatherStatus === 'degraded' ? 'DEGRADED' : 'UNAVAILABLE',
        role: 'Atmospheric Model Analysis & 16-Day Forecast',
      },
      {
        name: 'ECMWF IFS',
        status: mapProbeStatus('ecmwf'),
        role: 'Global Numerical Prediction (via Open-Meteo proxy)',
      },
      {
        name: 'NOAA GFS/GEFS',
        status: mapProbeStatus('noaaGfs'),
        role: 'Global Numerical Prediction & Ensemble Spread',
      },
      {
        name: 'Copernicus CDS / ERA5',
        status: mapProbeStatus('copernicusEra5'),
        role: 'ERA5 Reanalysis (via configured source / archive proxy)',
      },
      {
        name: 'IMD (India Meteorological Dept)',
        status: mapProbeStatus('imd'),
        role: 'Official Surface Synoptic Obs & 7-Day City Forecasts (api.imd.gov.in)',
      },
      {
        name: 'Supabase PostgreSQL',
        status: dbHealth.connected ? 'VERIFIED' : 'FAILED',
        role: 'Ward Spatial GIS & Civic Protection Registry',
      },
    ];

    let overallStatus: 'ready' | 'warming' | 'degraded' | 'unavailable' = 'ready';
    if (!dbHealth.connected && weatherStatus === 'unavailable') {
      overallStatus = 'unavailable';
    } else if (weatherStatus !== 'verified' || !dbHealth.connected) {
      overallStatus = 'degraded';
    }

    res.json({
      status: overallStatus,
      backend: true,
      database: dbHealth.connected,
      weather: weatherStatus,
      forecast: forecastStatus,
      thermalEngine: thermalEngineStatus,
      riskEngine: riskEngineStatus,
      hyperlocal: hyperlocalStatus,
      timestamp: new Date().toISOString(),
      location: { lat, lng },
      sources,
    });
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    res.status(500).json({
      status: 'unavailable',
      backend: true,
      database: false,
      weather: 'unavailable',
      forecast: 'unavailable',
      thermalEngine: 'unavailable',
      riskEngine: 'unavailable',
      hyperlocal: 'unavailable',
      timestamp: new Date().toISOString(),
      error: 'Readiness probe failed',
    });
  }
});


// ---------------------------------------------------------------------------
// Shared helpers for citizen risk routes: everything is derived from the real hourly series / real ward profile.
// ---------------------------------------------------------------------------
function personalVulnerability(
  base: number | null,
  f: { isSenior: boolean; hasHealthCondition: boolean; isOutdoorWorker: boolean }
): number | null {
  if (base === null) return null; // no ward profile -> vulnerability unavailable (never borrowed or guessed)
  let v = base;
  if (f.isSenior) v += 10;
  if (f.hasHealthCondition) v += 10;
  if (f.isOutdoorWorker) v += 6;
  return Math.min(100, Math.max(10, v));
}

function hourLabel(h: number, withMinutes = false): string {
  const period = h < 12 ? 'AM' : 'PM';
  const d = h % 12 === 0 ? 12 : h % 12;
  return withMinutes ? `${d}:00 ${period}` : `${d} ${period}`;
}

interface HourlyRiskPoint {
  hour: number;
  timeLabel: string;
  temp: number;
  wbgt: number | null;
  utci: number | null;
  heatIndex: number | null;
  riskScore: number;
  riskLevel: RiskLevel;
  partial: boolean;
  isCurrent: boolean;
}

/** Hourly risk for the location's local day, using the REAL hourly inputs (temp/RH/wind/irradiance) from the weather service. */
function realHourlyRisk(
  weather: Awaited<ReturnType<typeof fetchWeatherData>>,
  vulnerability: number | null,
  uhi: number | null,
  currentHour: number
): HourlyRiskPoint[] {
  return (weather.hourly || [])
    .map((h) => {
      const c = calculateCompositeRiskScore(h.wbgt, h.utci, vulnerability, h.hour, uhi);
      return {
        hour: h.hour,
        timeLabel: hourLabel(h.hour, true),
        temp: h.temp,
        wbgt: h.wbgt,
        utci: h.utci,
        heatIndex: h.heatIndex,
        riskScore: c.score,
        riskLevel: c.level,
        partial: c.partial,
        isCurrent: h.hour === currentHour,
      };
    })
    .sort((a, b) => a.hour - b.hour);
}

/**
 * Peak / lowest / rising / falling labels derived from the real hourly risk series.
 * Peak window = hours within 5 score points of the maximum; rising/falling = first/last hour at or above the
 * midpoint between the day's minimum and maximum. Null when the series is too short to say.
 */
function riskPeriodsFromSeries(points: HourlyRiskPoint[]) {
  if (points.length < 3) return { peak: null as string | null, lowest: null as string | null, rising: null as string | null, falling: null as string | null, peakHour: null as number | null, lowestHour: null as number | null };
  const max = Math.max(...points.map((p) => p.riskScore));
  const min = Math.min(...points.map((p) => p.riskScore));
  const peakHours = points.filter((p) => p.riskScore >= max - 5).map((p) => p.hour);
  const peakHour = points.find((p) => p.riskScore === max)!.hour;
  const lowestHour = points.find((p) => p.riskScore === min)!.hour;
  const mid = min + (max - min) / 2;
  const above = points.filter((p) => p.riskScore >= mid).map((p) => p.hour);
  const span = (a: number, b: number) => (a === b ? hourLabel(a) : `${hourLabel(a)} – ${hourLabel(b)}`);
  return {
    peak: span(Math.min(...peakHours), Math.max(...peakHours)),
    lowest: hourLabel(lowestHour),
    rising: max - min >= 5 ? hourLabel(Math.min(...above), true) : null,
    falling: max - min >= 5 ? hourLabel(Math.max(...above), true) : null,
    peakHour,
    lowestHour,
  };
}

/** Drivers = the real additive terms of the composite score (see compositeRiskBreakdown). */
function realRiskDrivers(
  wbgt: number | null,
  utci: number | null,
  current: { temp: number; humidity: number; solarIrradiance: number },
  ward: WardInfo,
  vuln: number | null,
  localHour: number
) {
  const b = compositeRiskBreakdown(wbgt, vuln, localHour, ward.uhiOffsetDegC);
  const total = b.components.reduce((a, c) => a + c.points, 0) || 1;
  const labels: Record<string, { name: string; category: string; description: string }> = {
    thermal_hazard: { name: 'Thermal Hazard (WBGT)', category: 'Atmospheric', description: `Calculated WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'} (UTCI ${utci !== null ? `${utci}°C` : 'unavailable / OOB'}) from ${current.temp}°C air, ${current.humidity}% humidity and ${current.solarIrradiance} W/m² solar irradiance.` },
    uhi_offset: { name: 'Urban Heat Island Offset', category: 'Urban Environment', description: `Curated ward UHI offset of +${ward.uhiOffsetDegC}°C applied to WBGT.` },
    vulnerability: { name: 'Vulnerability', category: 'Community', description: `Ward/personal vulnerability index ${vuln}/100 (curated ward attribute plus personal profile adjustments).` },
    exposure: { name: 'Time-of-Day Exposure', category: 'Diurnal', description: `Local hour ${localHour}:00 exposure weighting ${Math.round(b.exposureFactor * 100)}%.` },
  };
  return {
    partial: b.partial,
    drivers: b.components
      .map((c) => {
        const pct = Math.round((c.points / total) * 100);
        return { name: labels[c.key].name, category: labels[c.key].category, percentage: pct, description: labels[c.key].description, impact: (pct >= 40 ? 'Critical' : pct >= 25 ? 'High' : pct >= 12 ? 'Moderate' : 'Low') as 'Low' | 'Moderate' | 'High' | 'Critical' };
      })
      .filter((d) => d.percentage > 0),
  };
}

// Dedicated API: GET /api/citizen/heat-impact — Human Heat Impact Engine Endpoint
app.get('/api/citizen/heat-impact', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const { ward } = await resolveLocationOrWard(req, lat, lng);
    const weather = await fetchWeatherData(lat, lng);
    const current = weather.current;

    const activityType = (req.query.activityType as string) || 'Walking / Commuting';
    const outdoorExposure = req.query.outdoorExposure !== undefined
      ? req.query.outdoorExposure === 'true'
      : undefined;
    const exposureDuration = (req.query.exposureDuration as string) || undefined;
    const ageGroup = (req.query.ageGroup as string) || undefined;
    const hasHealthCondition = req.query.hasHealthCondition === 'true';
    const isOutdoorWorker = req.query.isOutdoorWorker === 'true';

    // Query real nearby protection places via Google Places API (New). A failed lookup leaves the counts
    // undefined (unknown) rather than 0, so no "no cooling centres" claim is made from a failed request.
    const realPlaces = await fetchNearbyProtectionPlaces(lat, lng, 3000).catch(() => null);

    const nearbyCooling = realPlaces ? realPlaces.filter((p) => p.category === 'COOLING_CENTER').length : undefined;
    const nearbyWater = realPlaces ? realPlaces.filter((p) => p.category === 'WATER_POINT').length : undefined;
    const nearbyShade = realPlaces ? realPlaces.filter((p) => p.category === 'SHADE_CANOPY').length : undefined;

    // Peak heat hour from today's real remaining hourly WBGT series
    const localHourNow = locationLocalHour(weather.current.utcOffsetSeconds);
    const remainingToday = (weather.hourly || []).filter((h) => h.hour >= localHourNow && h.hour >= 6 && h.hour <= 20 && h.wbgt !== null);
    const peakHour = remainingToday.length ? remainingToday.reduce((m, h) => ((h.wbgt ?? -999) > (m.wbgt ?? -999) ? h : m), remainingToday[0]) : null;
    const peakRiskPeriod = peakHour && peakHour.wbgt !== null
      ? `${((peakHour.hour + 11) % 12) + 1}:00 ${peakHour.hour < 12 ? 'AM' : 'PM'} (highest calculated WBGT ${peakHour.wbgt.toFixed(1)}°C)`
      : null;

    // Optional destination comparison
    let destinationContext: any = undefined;
    const destLatStr = req.query.destinationLat as string;
    const destLngStr = req.query.destinationLng as string;
    const destName = (req.query.destinationName as string) || 'Destination';

    if (destLatStr && destLngStr) {
      const destLat = parseFloat(destLatStr);
      const destLng = parseFloat(destLngStr);
      if (!isNaN(destLat) && !isNaN(destLng)) {
        const destWeather = await fetchWeatherData(destLat, destLng);
        const { ward: destWard } = await resolveLocationOrWard(req, destLat, destLng);
        const destPlaces = await fetchNearbyProtectionPlaces(destLat, destLng, 3000).catch(() => null);
        const destCooling = destPlaces ? destPlaces.filter((p) => p.category === 'COOLING_CENTER').length : undefined;
        const destWater = destPlaces ? destPlaces.filter((p) => p.category === 'WATER_POINT').length : undefined;

        destinationContext = {
          name: destName,
          temp: destWeather.current.temp,
          humidity: destWeather.current.humidity,
          windSpeedKmH: destWeather.current.windSpeed,
          solarRadiation: destWeather.current.solarIrradiance,
          ward: destWard,
          nearbyCoolingCount: destCooling,
          nearbyWaterCount: destWater,
        };
      }
    }

    const impact = evaluateHumanHeatImpact({
      currentTemp: current.temp,
      humidity: current.humidity,
      windSpeedKmH: current.windSpeed,
      solarRadiation: current.solarIrradiance,
      uvIndex: current.uvIndex ?? undefined,
      ward,
      activityType,
      outdoorExposure,
      exposureDuration,
      ageGroup,
      hasHealthCondition,
      isOutdoorWorker,
      nearbyCoolingCount: nearbyCooling,
      nearbyWaterCount: nearbyWater,
      nearbyShadeCount: nearbyShade,
      peakRiskPeriod,
      destinationContext,
    });

    res.json(impact);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/citizen/heat-impact:', err);
    res.status(500).json({ error: 'Failed to evaluate human heat impact' });
  }
});

// Dedicated API: GET /api/citizen/heat-risk — ONLY data required for My Heat Risk feature
app.get('/api/citizen/heat-risk', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const { ward, city, state } = await resolveLocationOrWard(req, lat, lng);
    const weather = await fetchWeatherData(lat, lng);
    const current = weather.current;
    const currentHour = locationLocalHour(current.utcOffsetSeconds);

    // 1. Calculate thermal indices with shared engine (converting windSpeed km/h to m/s)
    const windMs = current.windSpeed / 3.6;
    const wbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
    const utci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);

    // 2. Personal profile modifiers
    const isOutdoorWorker = req.query.isOutdoorWorker === 'true';
    const hasHealthCondition = req.query.hasHealthCondition === 'true';
    const ageGroup = (req.query.ageGroup as string) || 'Adult';
    const isSenior = ageGroup.toLowerCase().includes('senior') || ageGroup.toLowerCase().includes('65');

    const vulnerabilityScore = personalVulnerability(ward.vulnerabilityIndex, { isSenior, hasHealthCondition, isOutdoorWorker });

    // 3. Composite Human Heat Risk Score using shared engine
    const composite = calculateCompositeRiskScore(wbgt, utci, vulnerabilityScore, currentHour, ward.uhiOffsetDegC);
    const riskScore = composite.score;
    const riskLevel: RiskLevel = composite.level;

    // 4. Current Status
    let currentStatus = 'Normal heat conditions';
    if (riskLevel === 'Extreme') {
      currentStatus = 'Avoid unnecessary outdoor exposure';
    } else if (riskLevel === 'High') {
      currentStatus = 'Reduce prolonged outdoor exposure';
    } else if (riskLevel === 'Moderate') {
      currentStatus = 'Take additional care';
    }

    // 5. Today's heat-risk timeline from the REAL hourly series (no synthetic offsets)
    const series = realHourlyRisk(weather, vulnerabilityScore, ward.uhiOffsetDegC, currentHour);
    const periods = riskPeriodsFromSeries(series);
    const milestoneHours = new Set([8, 10, 12, 14, 16, 18, 20]);
    const milestones = series.filter((p) => milestoneHours.has(p.hour));
    const hourlyRisk = milestones.map((p, idx) => {
      const prev = idx > 0 ? milestones[idx - 1].riskScore : null;
      const isPeak = p.hour === periods.peakHour;
      const isLowest = p.hour === periods.lowestHour;
      const trend: 'increasing' | 'decreasing' | 'peak' | 'steady' | 'lowest' = isPeak ? 'peak' : isLowest ? 'lowest' : prev === null ? 'steady' : p.riskScore > prev + 1 ? 'increasing' : p.riskScore < prev - 1 ? 'decreasing' : 'steady';
      const note = isPeak ? 'Highest calculated risk of the day' : isLowest ? 'Lowest calculated risk of the day' : trend === 'increasing' ? 'Risk rising' : trend === 'decreasing' ? 'Risk easing' : '';
      return {
        timeLabel: hourLabel(p.hour),
        hour: p.hour,
        riskScore: p.riskScore,
        riskLevel: p.riskLevel,
        isCurrent: p.isCurrent,
        isPeak,
        isLowest,
        trend,
        note,
      };
    });

    const peakRiskPeriod = periods.peak;
    const lowestRiskPeriod = periods.lowest;
    const riskIncreasingTime = periods.rising;
    const riskDecreasingTime = periods.falling;

    // 6. Risk drivers = the real additive terms of the composite score
    const driverResult = realRiskDrivers(wbgt, utci, current, ward, vulnerabilityScore, currentHour);
    const riskDrivers = driverResult.drivers;

    // 7. Nearby Ward Risk (For Local Risk Map)
    // Curated wards exist only for the Pune pilot area: list them only when the user is inside it (and their
    // weather is representative of them). Elsewhere there are no ward comparisons.
    const inPuneMetro = calculateDistanceKm(lat, lng, 18.5204, 73.8567) <= 35;
    const nearbyWardRisk = (inPuneMetro ? PUNE_WARDS : []).map((w) => {
      const wComposite = calculateCompositeRiskScore(wbgt, utci, w.vulnerabilityIndex, currentHour, w.uhiOffsetDegC);
      let status = 'Normal heat conditions';
      if (wComposite.level === 'Extreme') status = 'Avoid unnecessary outdoor exposure';
      else if (wComposite.level === 'High') status = 'Reduce prolonged outdoor exposure';
      else if (wComposite.level === 'Moderate') status = 'Take additional care';

      return {
        id: w.id,
        name: w.name,
        zone: w.zone,
        center: w.center,
        bounds: w.bounds,
        riskScore: wComposite.score,
        riskLevel: wComposite.level,
        currentStatus: status,
        isCurrentWard: w.id === ward.id,
        builtDensityPct: w.builtDensityPct,
        treeCanopyPct: w.treeCanopyPct,
        uhiOffsetDegC: w.uhiOffsetDegC,
      };
    });

    // 8. Risk explanation: states the real numbers behind the score, nothing narrative that is not measured
    const riskExplanation =
      `Calculated heat risk is ${riskLevel.toUpperCase()} (${riskScore}/100) for ${ward.name.split(':')[0]}: WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}, UTCI ${utci !== null ? `${utci}°C` : 'unavailable / OOB'} at ${current.temp}°C air temperature and ${current.humidity}% humidity.` +
      (driverResult.partial
        ? ' Ward vulnerability data is not available for this location, so the score uses thermal hazard and time-of-day exposure only (partial).'
        : '');

    const dataStatus = (current.status === 'STALE' ? 'STALE' : 'LIVE') as any;
    const confidence = `${current.provider || 'Open-Meteo'} model analysis (${current.status || 'LIVE'}); no forecast-skill metric is available`;
    const lastUpdated = current.observedAt
      ? `${new Date(current.observedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })} (data time)`
      : 'Data time unavailable';

    // Personal Heat Impact Engine integration
    const activityType = (req.query.activityType as string) || (isOutdoorWorker ? 'Outdoor Construction' : 'Walking / Commuting');
    const outdoorExposure = req.query.outdoorExposure !== undefined ? req.query.outdoorExposure === 'true' : isOutdoorWorker;
    const exposureDuration = (req.query.exposureDuration as string) || (outdoorExposure ? '1-2 hours' : '< 30 mins');

    let nearbyAssets: any[] = [];
    try {
      nearbyAssets = await getProtectionAssets({ activeOnly: true });
    } catch {
      nearbyAssets = [];
    }

    const nearbyCooling = nearbyAssets.filter((a) => {
      const d = calculateDistanceKm(lat, lng, a.lat, a.lng);
      return d <= 2.5 && (a.asset_type === 'cooling_centre' || a.has_active_cooling);
    }).length;

    const nearbyWater = nearbyAssets.filter((a) => {
      const d = calculateDistanceKm(lat, lng, a.lat, a.lng);
      return d <= 1.5 && (a.asset_type === 'water_kiosk' || a.has_potable_drinking_water);
    }).length;

    const nearbyShade = nearbyAssets.filter((a) => {
      const d = calculateDistanceKm(lat, lng, a.lat, a.lng);
      return d <= 2.0 && (a.asset_type === 'shade_structure' || a.asset_type === 'park_greenspace');
    }).length;

    // Optional destination comparison
    let destinationContext: any = undefined;
    const destLatStr = req.query.destinationLat as string;
    const destLngStr = req.query.destinationLng as string;
    const destName = (req.query.destinationName as string) || 'Destination';

    if (destLatStr && destLngStr) {
      const destLat = parseFloat(destLatStr);
      const destLng = parseFloat(destLngStr);
      if (!isNaN(destLat) && !isNaN(destLng)) {
        try {
          const destWeather = await fetchWeatherData(destLat, destLng);
          const { ward: destWard } = await resolveLocationOrWard(req, destLat, destLng);
          const destPlaces = await fetchNearbyProtectionPlaces(destLat, destLng, 2500).catch(() => null);
          const destCooling = destPlaces ? destPlaces.filter((p) => p.category === 'COOLING_CENTER').length : undefined;
          const destWater = destPlaces ? destPlaces.filter((p) => p.category === 'WATER_POINT').length : undefined;

          destinationContext = {
            name: destName,
            temp: destWeather.current.temp,
            humidity: destWeather.current.humidity,
            windSpeedKmH: destWeather.current.windSpeed,
            solarRadiation: destWeather.current.solarIrradiance,
            ward: destWard,
            nearbyCoolingCount: destCooling,
            nearbyWaterCount: destWater,
          };
        } catch (e) {
          console.warn('Could not resolve destination weather in heat-risk:', e);
        }
      }
    }

    const personalImpact = evaluateHumanHeatImpact({
      currentTemp: current.temp,
      humidity: current.humidity,
      windSpeedKmH: current.windSpeed,
      solarRadiation: current.solarIrradiance,
      uvIndex: current.uvIndex ?? undefined,
      wbgt: wbgt ?? undefined,
      utci: utci ?? undefined,
      ward,
      activityType,
      outdoorExposure,
      exposureDuration,
      ageGroup,
      hasHealthCondition,
      isOutdoorWorker,
      nearbyCoolingCount: nearbyCooling,
      nearbyWaterCount: nearbyWater,
      nearbyShadeCount: nearbyShade,
      destinationContext,
    });

    const payload: CitizenHeatRiskResponse = {
      location: {
        lat,
        lng,
        name: ward.name,
        city,
        state,
      },
      city,
      zone: ward.zone,
      ward,
      riskScore,
      riskLevel,
      currentStatus,
      hourlyRisk,
      peakRiskPeriod,
      lowestRiskPeriod,
      riskIncreasingTime,
      riskDecreasingTime,
      riskDrivers,
      nearbyWardRisk,
      riskExplanation,
      dataStatus,
      confidence,
      lastUpdated,
      personalImpact,
    };

    res.json(payload);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/citizen/heat-risk:', err);
    res.status(500).json({ error: 'Failed to calculate citizen heat risk' });
  }
});

// GET /api/citizen/local-risk-map?lat={lat}&lon={lon}
// Real interactive, GPS-based heat-risk map with GeoJSON polygons
app.get('/api/citizen/local-risk-map', async (req: Request, res: Response) => {
  try {
    const latRaw = (req.query.lat as string) || (req.query.latitude as string);
    const lonRaw = (req.query.lon as string) || (req.query.lng as string) || (req.query.longitude as string);
    const lat = parseFloat(latRaw);
    const lon = parseFloat(lonRaw);
    if (isNaN(lat) || isNaN(lon)) {
      return res.status(400).json({ error: 'Missing required lat/lng coordinates. No default location assumed.' });
    }

    const { ward: currentWard, city, state } = await resolveLocationOrWard(req, lat, lon);
    const weather = await fetchWeatherData(lat, lon);
    const current = weather.current;
    const windMs = current.windSpeed / 3.6;
    const now = new Date();
    const currentHour = locationLocalHour(current.utcOffsetSeconds);

    // Areas shown on the map: ONLY real areas. Inside Pune metro or near a curated ward -> show all real wards within 20 km.
    // Elsewhere -> just the resolved location itself (no synthetic neighbouring "sectors" with invented attributes).
    const inWardRegion =
      currentWard.profileAvailable ||
      calculateDistanceKm(lat, lon, 18.5204, 73.8567) <= 35;
    const wardsList: WardInfo[] = inWardRegion
      ? ALL_REGIONAL_WARDS.filter((w) => calculateDistanceKm(lat, lon, w.center[0], w.center[1]) <= 20)
      : [currentWard];
    if (wardsList.length === 0) wardsList.push(currentWard);

    const lastUpdated = current.observedAt
      ? `${new Date(current.observedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })} (data time)`
      : 'Data time unavailable';

    // Identify user's active ward
    let activeWard = wardsList.find((w) => w.id === currentWard.id);
    if (!activeWard) {
      let minDist = Infinity;
      for (const w of wardsList) {
        const d = calculateDistanceKm(lat, lon, w.center[0], w.center[1]);
        if (d < minDist) {
          minDist = d;
          activeWard = w;
        }
      }
    }
    if (!activeWard) activeWard = wardsList[0];

    // Compute GeoJSON Features for each ward/area
    const features: LocalRiskMapAreaFeature[] = wardsList.map((ward) => {
      // Curated wards: ambient model temperature adjusted by the ward's UHI offset relative to a 1.5 °C reference
      // (documented heuristic); locations without a ward profile use the unadjusted model temperature.
      const areaTemp = ward.uhiOffsetDegC === null ? current.temp : Math.round((current.temp + (ward.uhiOffsetDegC - 1.5)) * 10) / 10;
      const areaWbgt = calculateWBGT(areaTemp, current.humidity, current.solarIrradiance, windMs);
      const areaUtci = calculateUTCI(areaTemp, current.humidity, windMs, current.solarIrradiance);
      const composite = calculateCompositeRiskScore(areaWbgt, areaUtci, ward.vulnerabilityIndex, currentHour, ward.uhiOffsetDegC);

      const isCurrentArea = ward.id === activeWard?.id;

      let status = 'Normal heat conditions';
      if (composite.level === 'Extreme') {
        status = 'Avoid unnecessary outdoor exposure';
      } else if (composite.level === 'High') {
        status = 'Reduce prolonged outdoor exposure';
      } else if (composite.level === 'Moderate') {
        status = 'Take additional care';
      }

      // GeoJSON standard coordinates order: [longitude, latitude]
      const ring = ward.bounds.map(([bLat, bLon]) => [bLon, bLat]);
      if (ring.length > 0 && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
        ring.push([ring[0][0], ring[0][1]]);
      }

      return {
        type: 'Feature',
        id: ward.id,
        properties: {
          area_id: ward.id,
          area_name: ward.name,
          zone: ward.zone,
          risk_score: composite.score,
          risk_level: composite.level,
          current_status: status,
          last_updated: lastUpdated,
          data_status: current.status === 'STALE' ? 'STALE' : 'LIVE',
          profile_available: ward.profileAvailable === true,
          temperature: areaTemp,
          humidity: current.humidity,
          wind_speed: current.windSpeed,
          solar_irradiance: current.solarIrradiance,
          uhi_offset: ward.uhiOffsetDegC,
          built_density_pct: ward.builtDensityPct,
          tree_canopy_pct: ward.treeCanopyPct,
          is_current_area: isCurrentArea,
          center: [ward.center[0], ward.center[1]],
        },
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
      };
    });

    // Current location thermal calculation
    const currWbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
    const currUtci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
    const currComposite = calculateCompositeRiskScore(
      currWbgt,
      currUtci,
      activeWard.vulnerabilityIndex,
      currentHour,
      activeWard.uhiOffsetDegC
    );

    let currStatus = 'Normal heat conditions';
    if (currComposite.level === 'Extreme') {
      currStatus = 'Avoid unnecessary outdoor exposure';
    } else if (currComposite.level === 'High') {
      currStatus = 'Reduce prolonged outdoor exposure';
    } else if (currComposite.level === 'Moderate') {
      currStatus = 'Take additional care';
    }

    const payload: LocalRiskMapResponse = {
      type: 'FeatureCollection',
      features,
      current_location: {
        lat,
        lon,
        city,
        zone: activeWard.zone,
        ward: activeWard.name,
        risk_score: currComposite.score,
        risk_level: currComposite.level,
        current_status: currStatus,
        last_updated: lastUpdated,
        data_status: current.source === 'LIVE' ? 'LIVE' : 'MODELLED',
      },
    };

    res.json(payload);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/citizen/local-risk-map:', err);
    res.status(500).json({ error: 'Failed to generate local risk map' });
  }
});

// 0. GET /api/citizen/my-risk — Complete connected feature for Citizen Workspace
app.get('/api/citizen/my-risk', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const { ward, city, state } = await resolveLocationOrWard(req, lat, lng);
    const weather = await fetchWeatherData(lat, lng);
    const current = weather.current;
    const currentHour = locationLocalHour(current.utcOffsetSeconds);

    // 1. Calculate thermal indices
    const windMs = current.windSpeed / 3.6;
    const wbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
    const utci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
    const heatIndex = calculateHeatIndex(current.temp, current.humidity);
    const rawThermalStress = categorizeThermalStress(wbgt, utci, current.temp);
    const thermalStressLevel = normalizeThermalRisk(rawThermalStress) ?? 'Low';
    const thermalExp = getThermalCitizenExplanation(thermalStressLevel, wbgt, utci);

    // 2. Personal profile modifiers
    const isOutdoorWorker = req.query.isOutdoorWorker === 'true';
    const hasHealthCondition = req.query.hasHealthCondition === 'true';
    const ageGroup = (req.query.ageGroup as string) || 'Adult';
    const isSenior = ageGroup.toLowerCase().includes('senior') || ageGroup.toLowerCase().includes('65');

    // 3. Vulnerability & Exposure (vulnerability exists only where a curated ward profile exists)
    const vulnerabilityScore = personalVulnerability(ward.vulnerabilityIndex, { isSenior, hasHealthCondition, isOutdoorWorker });
    const vulnerabilityLevel =
      vulnerabilityScore === null ? null : vulnerabilityScore >= 75 ? 'Critical' : vulnerabilityScore >= 55 ? 'High' : vulnerabilityScore >= 35 ? 'Moderate' : 'Low';

    // Exposure weighting is the engine's own diurnal factor (same one inside the composite score)
    const exposureScore = Math.round(compositeRiskBreakdown(wbgt, vulnerabilityScore, currentHour, ward.uhiOffsetDegC).exposureFactor * 100);
    const exposureLevel = exposureScore >= 75 ? 'Peak' : exposureScore >= 50 ? 'Elevated' : 'Low';

    // 4. Composite Risk Score
    const composite = calculateCompositeRiskScore(wbgt, utci, vulnerabilityScore, currentHour, ward.uhiOffsetDegC);
    const riskScore = composite.score;
    const riskLevel = composite.level;

    // 5. Risk drivers = real additive terms of the composite score
    const driverResult = realRiskDrivers(wbgt, utci, current, ward, vulnerabilityScore, currentHour);
    const driverValue: Record<string, string> = {
      'Thermal Hazard (WBGT)': `WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'} · UTCI ${utci !== null ? `${utci}°C` : 'OOB'}`,
      'Urban Heat Island Offset': ward.uhiOffsetDegC !== null ? `+${ward.uhiOffsetDegC}°C` : 'n/a',
      Vulnerability: vulnerabilityScore !== null ? `${vulnerabilityScore}/100` : 'n/a',
      'Time-of-Day Exposure': `${exposureScore}% weighting`,
    };
    const riskDrivers = driverResult.drivers.map((d) => ({
      name: d.name,
      value: driverValue[d.name] ?? '',
      percentage: d.percentage,
      description: d.description,
      impact: (d.impact === 'Critical' || d.impact === 'High' ? 'High' : d.impact === 'Moderate' ? 'Medium' : 'Low') as 'High' | 'Medium' | 'Low',
    }));

    // 6. Hourly risk timeline from the REAL hourly series (no synthetic offsets)
    const series = realHourlyRisk(weather, vulnerabilityScore, ward.uhiOffsetDegC, currentHour);
    const periods = riskPeriodsFromSeries(series);
    const sMax = series.length ? Math.max(...series.map((p) => p.riskScore)) : 0;
    const sMin = series.length ? Math.min(...series.map((p) => p.riskScore)) : 0;
    const hourlyRisk = series
      .filter((p) => p.hour >= 6 && p.hour <= 21)
      .map((p) => ({
        hour: p.hour,
        timeLabel: p.timeLabel,
        temp: p.temp,
        wbgt: p.wbgt,
        utci: p.utci,
        heatIndex: p.heatIndex,
        riskLevel: p.riskLevel,
        riskScore: p.riskScore,
        category: (p.riskScore >= sMax - 5 ? 'peak' : p.riskScore <= sMin + 5 ? 'lowest' : periods.peakHour !== null && p.hour > periods.peakHour ? 'improving' : 'normal') as 'lowest' | 'peak' | 'improving' | 'normal',
        isCurrent: p.isCurrent,
      }));

    // 7. Five Day Forecast Risk
    const fiveDayRaw = (weather.daily || []).slice(0, 5).map((d, idx) => {
      if (d.wbgtMax === undefined || d.utciMax === undefined || d.wbgtMax === null || d.utciMax === null) return null; // no complete real hour that day
      const dComposite = calculateCompositeRiskScore(d.wbgtMax, d.utciMax, vulnerabilityScore, d.peakHour ?? 14, ward.uhiOffsetDegC);
      return { idx, d, dComposite };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
    const fiveDayRisk = fiveDayRaw.map((x, k) => {
      const prev = k > 0 ? fiveDayRaw[k - 1].dComposite.score : null;
      const trend = prev === null ? 'Baseline' : x.dComposite.score > prev + 2 ? 'Rising' : x.dComposite.score < prev - 2 ? 'Easing' : 'Steady';
      return {
        day: x.idx + 1,
        dayName: x.d.dayName,
        date: x.d.date,
        tempMax: x.d.tempMax,
        tempMin: x.d.tempMin,
        riskLevel: x.dComposite.level,
        riskScore: x.dComposite.score,
        thermalStress: categorizeThermalStress(x.d.wbgtMax ?? null, x.d.utciMax ?? null, x.d.tempMax),
        wbgt: x.d.wbgtMax ?? null,
        utci: x.d.utciMax ?? null,
        trend,
      };
    });

    // 8. Nearby Protection (Spatial Calculation via Google Places API New)
    const placesLookup = await fetchNearbyProtectionPlaces(lat, lng, 3500).catch((pErr) => {
      console.warn('[/api/citizen/my-risk] Nearby places unavailable:', (pErr as Error)?.message || pErr);
      return null;
    });
    const realPlaces = placesLookup ?? [];

    const verifiedPlaces = realPlaces.filter((p) => p.category !== 'UNVERIFIED_GENERAL_PLACE');
    const pointsWithDist = verifiedPlaces.map((p) => {
      const distanceKm = Number((p.distanceMeters / 1000).toFixed(2));
      return {
        id: p.id,
        name: p.name,
        type:
          p.category === 'COOLING_CENTER'
            ? 'cooling'
            : p.category === 'WATER_POINT'
            ? 'water'
            : p.category === 'SHADE_CANOPY'
            ? 'shade'
            : 'healthcare',
        lat: p.lat,
        lng: p.lng,
        address: p.address,
        amenities: [p.protectiveFeature],
        // Google Places provides no capacity data: not invented.
        availableCapacity: null as number | null,
        status: p.openNow === true ? 'Open now' : p.openNow === false ? 'Closed now' : 'Opening status unknown',
        distanceKm,
        travelTimeMins: p.walkingTimeMinutes,
        travelMode: distanceKm > 2.0 ? 'Driving' : 'Walking',
      };
    }).sort((a, b) => a.distanceKm - b.distanceKm);

    const healthWithDist = realPlaces
      .filter((p) => p.category === 'HEALTHCARE')
      .map((h) => {
        const distanceKm = Number((h.distanceMeters / 1000).toFixed(2));
        return {
          id: h.id,
          name: h.name,
          type: 'Hospital',
          lat: h.lat,
          lng: h.lng,
          distanceKm,
          travelTimeMins: h.walkingTimeMinutes,
          address: h.address,
          wardId: ward.id,
          status: h.openNow === true ? 'Open now' : h.openNow === false ? 'Closed now' : 'Opening status unknown',
          emergencyIndicator: true,
          // No bed-availability feed exists: not invented.
          heatStrokeBedsAvailable: null as number | null,
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);

    const waterList = pointsWithDist.filter((p) => p.type === 'water');
    const coolingList = pointsWithDist.filter((p) => p.type === 'cooling');
    const shadeList = pointsWithDist.filter((p) => p.type === 'shade');

    const nearestWater = waterList[0];
    const nearestCooling = coolingList[0];
    const nearestShade = shadeList[0];
    const nearestHealth = healthWithDist[0];


    const noneFound = (label: string) => `No ${label} found within 3.5 km`;
    const nearbyProtection = {
      waterPoints: {
        count: waterList.length,
        nearestDistanceKm: nearestWater ? nearestWater.distanceKm : null,
        nearestName: nearestWater ? nearestWater.name : null,
        status: nearestWater ? nearestWater.status : noneFound('water point'),
      },
      coolingCentres: {
        count: coolingList.length,
        nearestDistanceKm: nearestCooling ? nearestCooling.distanceKm : null,
        nearestName: nearestCooling ? nearestCooling.name : null,
        capacityAvailable: null as number | null,
        status: nearestCooling ? nearestCooling.status : noneFound('cooling centre'),
      },
      shadeAreas: {
        count: shadeList.length,
        nearestDistanceKm: nearestShade ? nearestShade.distanceKm : null,
        nearestName: nearestShade ? nearestShade.name : null,
        status: nearestShade ? nearestShade.status : noneFound('shaded area'),
      },
      healthcare: {
        count: healthWithDist.length,
        nearestDistanceKm: nearestHealth ? nearestHealth.distanceKm : null,
        nearestName: nearestHealth ? nearestHealth.name : null,
        availableHeatBeds: null as number | null,
        status: nearestHealth ? nearestHealth.status : noneFound('hospital'),
      },
      totalFacilitiesCount: pointsWithDist.length + healthWithDist.length,
      availabilityStatus:
        placesLookup === null
          ? 'Google Places API unavailable or not configured; nearby facility counts are unknown'
          : 'Locations from Google Places listings; live availability and capacity are not verified',
      expectedProtectionDemand: (riskScore >= 75 ? 'Critical' : riskScore >= 50 ? 'High' : 'Moderate') as 'High' | 'Moderate' | 'Critical',
      protectionGap: placesLookup === null ? null : (coolingList.length === 0 ? 'No cooling centre found within 3.5 km' : null),
      nearestPoints: pointsWithDist.slice(0, 4).map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        categoryLabel: p.amenities?.[0] || p.type,
        distanceKm: p.distanceKm,
        travelTimeMins: p.travelTimeMins,
        travelMode: p.travelMode,
        status: p.status,
        address: p.address,
        amenities: p.amenities || [],
      })),
    };

    // 9. Recommended Action (WHAT, WHERE, WHEN, WHY)
    const recommendedAction = {
      what:
        riskLevel === 'Extreme'
          ? 'Suspend direct outdoor exposure and halt strenuous physical tasks.'
          : riskLevel === 'High'
          ? 'Avoid unshaded roads, carry cold fluids, and seek air-conditioned respite.'
          : 'Maintain active fluid intake and schedule travel through tree-shaded corridors.',
      where: `Unshaded roads and open areas in ${ward.name.split(':')[0]}.`,
      when: periods.peak ? `${periods.peak} (highest calculated risk today)` : 'Peak window unavailable',
      why:
        riskLevel === 'Extreme'
          ? `Extreme thermal stress with WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}${utci !== null ? ` and UTCI ${utci}°C` : ''} restricts core body cooling; severe heat stroke hazard.`
          : `Calculated WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'} with ${current.solarIrradiance} W/m² solar irradiance and ${current.humidity}% humidity.`,
    };

    // 10. Safety Advice
    const safetyAdvice = [
      'Drink 350ml of water or electrolyte solution every 30 minutes; do not wait until you experience thirst.',
      'Wear lightweight, loose-fitting, light-coloured cotton clothes and a wide-brimmed hat or umbrella outdoors.',
      'If you experience dizziness, headache, or nausea, immediately retreat to the nearest cooling shelter.',
      'Check in on elderly neighbours, young children, and outdoor workers during afternoon peak hours.',
    ];

    const responseData: CitizenMyRiskData = {
      location: {
        lat,
        lng,
        name: ward.name,
        city,
        state,
        country: 'India',
      },
      city,
      zone: ward.zone,
      ward,
      currentRisk: `${riskLevel} Heat Risk (${riskScore}/100)`,
      riskLevel,
      riskScore,
      temperature: current.temp,
      feelsLike: current.feelsLike,
      humidity: current.humidity,
      wind: current.windSpeed,
      solarRadiation: current.solarIrradiance,
      uvIndex: current.uvIndex,
      wbgt,
      utci,
      heatIndex,
      thermalStress: {
        level: thermalStressLevel,
        wbgt,
        utci,
        heatIndex,
        explanation: thermalExp.explanation,
        points: thermalExp.points,
      },
      vulnerability: ward.profileAvailable && vulnerabilityScore !== null
        ? {
            score: vulnerabilityScore,
            level: vulnerabilityLevel,
            profileAvailable: true,
            builtDensityPct: ward.builtDensityPct,
            treeCanopyPct: ward.treeCanopyPct,
            vulnerablePopulation: ward.vulnerableCount,
            uhiOffsetDegC: ward.uhiOffsetDegC,
            explanation: `${vulnerabilityLevel} vulnerability from the curated ward profile (${ward.builtDensityPct}% built surface, ${ward.vulnerableCount?.toLocaleString()} vulnerable residents) plus personal profile adjustments.`,
            factors: [
              { factor: 'Urban Built Mass', value: `${ward.builtDensityPct}% paved surfaces`, impact: (ward.builtDensityPct ?? 0) >= 75 ? 'High' : 'Medium', description: 'Curated ward attribute.' },
              { factor: 'Tree Canopy', value: `${ward.treeCanopyPct}% canopy`, impact: (ward.treeCanopyPct ?? 100) < 25 ? 'High' : 'Medium', description: 'Curated ward attribute.' },
              { factor: 'Urban Heat Island (UHI)', value: `+${ward.uhiOffsetDegC}°C`, impact: (ward.uhiOffsetDegC ?? 0) >= 2.0 ? 'High' : 'Medium', description: 'Curated ward attribute (not a live measurement).' },
              { factor: 'Vulnerable Population', value: `${ward.vulnerableCount?.toLocaleString()} persons`, impact: (ward.vulnerableCount ?? 0) > 35000 ? 'High' : 'Medium', description: 'Curated ward attribute.' },
            ],
          }
        : {
            score: null,
            level: null,
            profileAvailable: false,
            builtDensityPct: null,
            treeCanopyPct: null,
            vulnerablePopulation: null,
            uhiOffsetDegC: null,
            explanation: 'Ward vulnerability data is not available for this location (no curated ward profile). The risk score uses thermal hazard and time-of-day exposure only.',
            factors: [],
          },
      exposure: {
        score: exposureScore,
        level: exposureLevel,
        peakHours: periods.peak,
        solarIrradiance: current.solarIrradiance,
        daytimeWindow: (() => {
          const sun = (weather.hourly || []).filter((h) => h.solarRadiation > 0).map((h) => h.hour);
          return sun.length ? `${hourLabel(Math.min(...sun), true)} – ${hourLabel(Math.max(...sun), true)}` : null;
        })(),
        explanation: `Exposure weighting ${exposureScore}% for local hour ${currentHour}:00, with ${current.solarIrradiance} W/m² direct normal irradiance.`,
      },
      riskDrivers,
      hourlyRisk,
      fiveDayRisk,
      peakRiskPeriod: periods.peak,
      nearbyProtection,
      recommendedAction,
      safetyAdvice,
      lastUpdated: current.observedAt
        ? `${new Date(current.observedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })} (data time)`
        : 'Data time unavailable',
      dataStatus: current.status === 'STALE' ? 'STALE' : (current.source || 'LIVE'),
      dataSource: `${current.provider || 'Open-Meteo'} model analysis (${current.status || 'LIVE'}); WBGT/UTCI/heat index calculated by ThermaShield 360`,
    };

    res.json(responseData);
  } catch (error) {
    if (error instanceof DataUnavailableError) return res.status(error.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(error));
    console.error('Error generating citizen my-risk data:', error);
    res.status(500).json({ error: 'Failed to evaluate heat risk profile' });
  }
});

// 1. GET /api/location/resolve
app.get('/api/location/resolve', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward, city, state, formattedAddress } = await resolveLocationOrWard(req, lat, lng);
  const realNearbyPlaces = await fetchNearbyProtectionPlaces(lat, lng, 3500).catch(() => []);

  const landmarks = realNearbyPlaces.slice(0, 8).map((p) => ({
    name: p.name,
    label: `${p.name} (${p.typeBadge})`,
    lat: p.lat,
    lng: p.lng,
    zone: p.category,
  }));

  res.json({
    lat,
    lng,
    ward,
    city,
    state,
    formattedAddress,
    country: 'India',
    elevationMeters: null,
    urbanHeatIslandScore: ward.uhiOffsetDegC === null ? null : ward.uhiOffsetDegC > 2.0 ? 'High UHI' : 'Moderate UHI',
    allWards: ALL_REGIONAL_WARDS,
    landmarks: landmarks.length > 0 ? landmarks : REGIONAL_LANDMARKS.filter((l) => !ward.city || l.city === ward.city),
  });
});

// Real Google Geocoding & Places APIs
app.get('/api/geocode/reverse', geoPlacesLimiter, async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const result = await reverseGeocodeGoogle(lat, lng);
  res.json(result);
});

app.get('/api/geocode/search', geoPlacesLimiter, async (req: Request, res: Response) => {
  const q = req.query.q as string;
  const results = await searchAddressGoogle(q);
  res.json(results);
});

app.get('/api/places/nearby', geoPlacesLimiter, async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const radius = req.query.radius ? parseInt(req.query.radius as string, 10) : 3500;
  const places = await fetchNearbyProtectionPlaces(lat, lng, radius);
  res.json(places);
});

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function mapImdHttpStatus(status: string): number {
  if (status === 'VERIFIED' || status === 'STALE') return 200;
  if (status === 'NOT_CONFIGURED' || status === 'MISSING_JWT') return 503;
  return 502;
}

// 2. GET /api/weather/current
app.get('/api/weather/current', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const data = await fetchWeatherData(lat, lng);
  let imdObservation: Awaited<ReturnType<typeof resolveNearestImdObservation>> | null = null;
  if (getImdGatewayConfigStatus().configured) {
    try {
      imdObservation = await withTimeout(resolveNearestImdObservation(lat, lng), 4000);
    } catch {
      imdObservation = null;
    }
  }
  res.json(imdObservation?.station ? { ...data.current, imdObservation } : data.current);
});

// 3. GET /api/weather/hourly
app.get('/api/weather/hourly', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const data = await fetchWeatherData(lat, lng);
  res.json(data.hourly);
});

// 4. GET /api/weather/forecast
app.get('/api/weather/forecast', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const data = await fetchWeatherData(lat, lng);
  res.json(data.daily);
});

// Hour of day AT THE LOCATION (server runs in UTC; the provider supplies the location's UTC offset)
function locationLocalHour(offsetSeconds: number | undefined): number {
  return new Date(Date.now() + (offsetSeconds ?? 0) * 1000).getUTCHours();
}

function provenanceOf(weather: Awaited<ReturnType<typeof fetchWeatherData>>) {
  return {
    status: weather.status,
    source: weather.source,
    provider: weather.current.provider,
    dataType: weather.current.dataType,
    observedAt: weather.current.observedAt,
    retrievedAt: weather.current.retrievedAt,
  };
}

// 5. GET /api/thermal/current
app.get('/api/thermal/current', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const weather = await fetchWeatherData(lat, lng);
  const current = weather.current;
  const windMs = current.windSpeed / 3.6;

  const mrt = estimateMeanRadiantTemperature(current.temp, current.solarIrradiance, windMs);
  const wbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
  const utci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
  const heatIndex = calculateHeatIndex(current.temp, current.humidity);
  const overallLevel = categorizeThermalStress(wbgt, utci, current.temp);
  const explanation = getThermalCitizenExplanation(overallLevel, wbgt, utci);

  res.json({
    overallLevel,
    wbgt,
    utci,
    heatIndex,
    ambientTemp: current.temp,
    humidity: current.humidity,
    windSpeed: current.windSpeed,
    windUnit: 'km/h',
    windSpeedMs: Math.round(windMs * 10) / 10,
    solarRadiation: current.solarIrradiance,
    mrt,
    citizenExplanation: explanation.explanation,
    whatDoesThisMean: explanation.points,
    peakPeriod: weather.daily[0]?.peakPeriod ?? null,
    utciMethodology: 'Standard UTCI polynomial approximation based on the COST Action 730 / UTCI framework (with documented MRT approximation)',
    wbgtMethodology: 'Stull wet-bulb + estimated globe temperature: WBGT = 0.7 Tw + 0.2 Tg + 0.1 Ta. Calculated, not measured; globe temperature is estimated from irradiance and wind.',
    ...provenanceOf(weather),
    timestamp: current.observedAt || current.lastUpdated,
  });
});

// 6. GET /api/thermal/forecast  (per-day worst hour, from real hourly inputs)
app.get('/api/thermal/forecast', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const weather = await fetchWeatherData(lat, lng);

  const forecast = weather.daily.map((d) => ({
    date: d.date,
    dayName: d.dayName,
    wbgt: d.wbgtMax ?? null,
    utci: d.utciMax ?? null,
    tempMax: d.tempMax,
    tempMin: d.tempMin,
    heatIndexMax: d.feelsLikeMax,
    level: d.riskLevel,
    peakPeriod: d.peakPeriod,
    peakHour: d.peakHour ?? null,
    summary: d.summary,
    basis: 'WBGT/UTCI at the thermally worst hour of the day, from hourly forecast inputs',
  }));

  res.json(forecast);
});

// 7. GET /api/risk/current
app.get('/api/risk/current', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward } = await resolveLocationOrWard(req, lat, lng);
  const weather = await fetchWeatherData(lat, lng);
  const current = weather.current;
  const localHour = locationLocalHour(current.utcOffsetSeconds);

  const windMs = current.windSpeed / 3.6;
  const wbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
  const utci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
  const thermalLevel = categorizeThermalStress(wbgt, utci, current.temp);

  const { score, level } = calculateCompositeRiskScore(wbgt, utci, ward.vulnerabilityIndex, localHour, ward.uhiOffsetDegC);
  const breakdown = compositeRiskBreakdown(wbgt, ward.vulnerabilityIndex, localHour, ward.uhiOffsetDegC);
  const totalPts = breakdown.components.reduce((a, c) => a + c.points, 0) || 1;
  const labels: Record<string, { name: string; description: string }> = {
    thermal_hazard: { name: 'Thermal Hazard (WBGT)', description: `Calculated WBGT ${wbgt}°C from ${current.temp}°C air, ${current.humidity}% humidity, ${current.solarIrradiance} W/m² irradiance` },
    uhi_offset: { name: 'Urban Heat Island Offset', description: `Ward UHI offset of +${ward.uhiOffsetDegC}°C added to WBGT (curated ward attribute)` },
    vulnerability: { name: 'Ward Vulnerability', description: `Ward vulnerability index ${ward.vulnerabilityIndex}/100 (curated ward attribute)` },
    exposure: { name: 'Time-of-Day Exposure', description: `Local hour ${localHour}:00 exposure weighting ${Math.round(breakdown.exposureFactor * 100)}%` },
  };
  const riskDrivers = breakdown.components
    .map((c) => {
      const pct = Math.round((c.points / totalPts) * 100);
      return { name: labels[c.key].name, percentage: pct, description: labels[c.key].description, impact: (pct >= 30 ? 'High' : pct >= 15 ? 'Medium' : 'Low') as 'High' | 'Medium' | 'Low' };
    })
    .filter((d) => d.percentage > 0);

  const hw = weather.heatwave.episode;
  const isHeatwave = hw?.todayCategory === 'HEATWAVE' || hw?.todayCategory === 'SEVERE_HEATWAVE';

  const humanExplanation =
    level === 'Extreme'
      ? `Dangerous heat conditions in ${ward.name}: WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}${utci !== null ? `, UTCI ${utci}°C` : ''}. Limit outdoor exposure.`
      : level === 'High'
      ? `Elevated heat risk in ${ward.name}: WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}${utci !== null ? `, UTCI ${utci}°C` : ''}. Hydrate and prefer shaded routes.`
      : level === 'Moderate'
      ? `Moderate heat risk in ${ward.name}: WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}. Safe for short outdoor trips with hydration.`
      : `Low thermal hazard in ${ward.name}: WBGT ${wbgt !== null ? `${wbgt}°C` : 'unavailable'}.`;

  // Trend from the real hourly series: compare the current local hour with the day's thermally worst hour
  const todayDaily = weather.daily[0];
  const peakHour = todayDaily?.peakHour;
  const trend = peakHour === undefined ? 'Stable' : localHour < peakHour - 1 ? 'Rising' : localHour <= peakHour + 1 ? 'Peak' : 'Easing';

  res.json({
    overallRiskLevel: level,
    riskScore: score,
    heatwaveStatus: isHeatwave ? 'Heatwave Conditions Met' : hw?.todayCategory === 'INDETERMINATE' ? 'Heat-wave criteria indeterminate' : 'Normal Seasonal Profile',
    peakPeriod: todayDaily?.peakPeriod ?? null,
    humanExplanation,
    ...provenanceOf(weather),
    ward: ward.name,
    zone: ward.zone,
    thermalStressLevel: thermalLevel,
    vulnerabilityScore: ward.vulnerabilityIndex,
    exposureScore: Math.round(breakdown.exposureFactor * 100),
    riskDrivers,
    trend,
    safetyAdvice: [
      'Avoid exposed roads and parking areas during the peak window.',
      'Refill drinking water at public water points.',
      'Seek air-conditioned or shaded community cooling spaces if feeling fatigued.',
    ],
  });
});

// 8. GET /api/risk/forecast
app.get('/api/risk/forecast', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward } = await resolveLocationOrWard(req, lat, lng);
  const weather = await fetchWeatherData(lat, lng);

  const scored = weather.daily.map((d) => {
    const hour = d.peakHour ?? 14;
    const { score, level } = calculateCompositeRiskScore(d.wbgtMax ?? null, d.utciMax ?? null, ward.vulnerabilityIndex, hour, ward.uhiOffsetDegC);
    return { d, score, level };
  });

  const forecast = scored.map(({ d, score, level }, idx) => {
    // Trend = change in composite score vs the previous day (day 0: vs the next day, i.e. direction of travel)
    const ref = idx === 0 ? (scored[1]?.score ?? score) : scored[idx - 1].score;
    const delta = idx === 0 ? ref - score : score - ref;
    const trend = delta > 2 ? 'Escalating' : delta < -2 ? 'De-escalating' : 'Stable';
    return {
      day: idx + 1,
      dayName: d.dayName,
      date: d.date,
      riskLevel: level,
      riskScore: score,
      tempMax: d.tempMax,
      tempMin: d.tempMin,
      wbgt: d.wbgtMax ?? null,
      utci: d.utciMax ?? null,
      heatwaveStatus: d.heatwaveStatus,
      highRiskPeriod: d.peakPeriod,
      expectedExposure: level === 'Extreme' ? 'Severe Sun Exposure' : level === 'High' ? 'Elevated Heat Load' : 'Moderate',
      trend,
      status: weather.status,
    };
  });

  res.json(forecast);
});

// 8b. GET /api/risk/long-range-warning
app.get('/api/risk/long-range-warning', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward } = await resolveLocationOrWard(req, lat, lng);
  const locationParam = req.query.location as string;
  const targetLocation = locationParam && locationParam.trim() ? locationParam.trim() : ward.name;
  try {
    const report = await generateLongRangeEarlyWarning(targetLocation, {
      lat,
      lng,
      ward: {
        uhiOffsetDegC: ward.uhiOffsetDegC ?? undefined,
        city: ward.city,
        state: ward.state,
        zone: ward.zone,
        vulnerabilityIndex: ward.vulnerabilityIndex ?? undefined,
      },
    });
    res.json(report);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('[ThermaShield] /api/risk/long-range-warning failed:', err?.message || err);
    res.status(500).json({ error: 'Failed to generate early warning report' });
  }
});

// 9. GET /api/heatwave/status
// IMD numeric heat-wave criteria applied to model data for this grid point. NOT an official IMD declaration.
app.get('/api/heatwave/status', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const weather = await fetchWeatherData(lat, lng);
  const meta = weather.heatwave;
  const ep = meta.episode;
  const today = weather.daily[0];
  const category = ep?.todayCategory ?? 'INDETERMINATE';
  const met = category === 'HEATWAVE' || category === 'SEVERE_HEATWAVE';

  const status =
    category === 'SEVERE_HEATWAVE' ? 'Severe Heatwave Conditions Met'
    : category === 'HEATWAVE' ? 'Heatwave Conditions Met'
    : category === 'INDETERMINATE' ? 'Heat-wave criteria indeterminate'
    : 'Normal Weather Profile';

  let trajectory: string;
  if (met) {
    trajectory = ep && ep.forecastContinuationDays > 0
      ? `Criteria forecast to continue for ${ep.forecastContinuationDays} more day${ep.forecastContinuationDays === 1 ? '' : 's'}`
      : 'Criteria not forecast to continue beyond today';
  } else if (ep?.upcoming) {
    trajectory = `Criteria forecast to be met in ${ep.upcoming.leadDays} day${ep.upcoming.leadDays === 1 ? '' : 's'} (${ep.upcoming.startDate}) for ${ep.upcoming.lengthDays} day${ep.upcoming.lengthDays === 1 ? '' : 's'}`;
  } else {
    trajectory = 'Criteria not forecast to be met within the 16-day outlook';
  }

  const localHour = locationLocalHour(weather.current.utcOffsetSeconds);
  const peakHour = today?.peakHour;
  const riskTrend = peakHour === undefined ? null : localHour < peakHour - 1 ? 'Rising toward daily peak' : localHour <= peakHour + 1 ? 'Peak window active' : 'Easing after daily peak';

  let imdOfficialDeparture: {
    stationCode: string;
    stationName: string;
    distanceKm: number | null;
    isHyperlocal: boolean;
    date: string | null;
    todayMaxTempC: number | null;
    todayMaxDepartureC: number | null;
    todayMinTempC: number | null;
    todayMinDepartureC: number | null;
    previousDayMaxTempC: number | null;
    previousDayMaxDepartureC: number | null;
    source: string;
  } | null = null;
  if (getImdGatewayConfigStatus().configured) {
    try {
      const fc = await withTimeout(resolveNearestImdCityForecast(lat, lng), 4000);
      if (fc?.forecast && fc.distanceKm !== null && fc.distanceKm <= 100) {
        imdOfficialDeparture = {
          stationCode: fc.forecast.stationCode,
          stationName: fc.forecast.stationName,
          distanceKm: fc.distanceKm,
          isHyperlocal: fc.isHyperlocal,
          date: fc.forecast.date,
          todayMaxTempC: fc.forecast.todayMaxTempC,
          todayMaxDepartureC: fc.forecast.todayMaxDepartureC,
          todayMinTempC: fc.forecast.todayMinTempC,
          todayMinDepartureC: fc.forecast.todayMinDepartureC,
          previousDayMaxTempC: fc.forecast.previousDayMaxTempC,
          previousDayMaxDepartureC: fc.forecast.previousDayMaxDepartureC,
          source: 'India Meteorological Department (cityforecastloc)',
        };
      }
    } catch {
      imdOfficialDeparture = null;
    }
  }

  res.json({
    status,
    alertCode: meta.alertCode,
    currentTemp: weather.current.temp,
    todayMaxTemp: today?.tempMax ?? null,
    thresholdTemp: IMD_HEATWAVE_CRITERIA.minTmaxC[meta.region],
    departureFromNormalDegC: today?.departureC ?? null,
    normalTmaxC: today?.normalTmaxC ?? null,
    warmNight: meta.warmNight ?? null,
    imdOfficialDeparture,
    durationDays: ep?.episodeLengthDays ?? 0,
    dayOfEpisode: ep?.dayOfEpisode ?? 0,
    meetsTwoDayCondition: ep?.meetsTwoDayCondition ?? false,
    persistence: today?.heatwaveBasis ?? 'Not evaluated',
    peakPeriod: today?.peakPeriod ?? null,
    riskTrend,
    trajectory,
    forecastConfidence: null, // no validated skill metric exists; never fabricated
    issuingAgency: 'ThermaShield 360 (model-derived; IMD numeric criteria applied — not an IMD declaration)',
    region: meta.region,
    regionBasis: meta.regionBasis,
    normalsAvailable: meta.normalsAvailable,
    normalsSource: meta.normalsSource,
    normalsReferencePeriod: meta.normalsReferencePeriod,
    note: meta.note,
    ...(({ status: dataStatus, ...rest }) => ({ dataStatus, ...rest }))(provenanceOf(weather)),
  });
});

// 10. GET /api/protection/nearby
app.get('/api/protection/nearby', geoPlacesLimiter, async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const typeFilter = req.query.type as string; // 'water' | 'cooling' | 'shade' | 'healthcare'

  const realPlaces = await fetchNearbyProtectionPlaces(lat, lng, 4000);
  const mapped = realPlaces
    .filter((p) => p.category !== 'UNVERIFIED_GENERAL_PLACE')
    .map((p) => ({
    id: p.id,
    name: p.name,
    type:
      p.category === 'COOLING_CENTER'
        ? 'cooling'
        : p.category === 'WATER_POINT'
        ? 'water'
        : p.category === 'SHADE_CANOPY'
        ? 'shade'
        : 'healthcare',
    lat: p.lat,
    lng: p.lng,
    address: p.address,
    amenities: [p.protectiveFeature],
    // Google Places does not supply live facility capacity or guaranteed opening state: never fabricate.
    availableCapacity: null,
    capacitySource: 'UNAVAILABLE',
    openNow: typeof p.openNow === 'boolean' ? p.openNow : null,
    status: p.openNow === true ? 'Available' : p.openNow === false ? 'Closed' : 'Unknown',
    distanceKm: Number((p.distanceMeters / 1000).toFixed(2)),
    walkingTimeMins: p.walkingTimeMinutes,
    dataSource: 'LIVE',
  }));

  const filtered = typeFilter ? mapped.filter((p) => p.type === typeFilter) : mapped;
  res.json(filtered);
});

// 11. GET /api/protection/summary
app.get('/api/protection/summary', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward } = await resolveLocationOrWard(req, lat, lng);

  let dbPoints: Awaited<ReturnType<typeof getProtectionPointsForCitizen>> = [];
  let dbHealthcareCount: number | null = null;
  let dbAvailable = false;

  try {
    dbPoints = await getProtectionPointsForCitizen();
    const healthRows = await getHealthcareFacilities();
    dbHealthcareCount = Array.isArray(healthRows) ? healthRows.length : null;
    dbAvailable = Array.isArray(dbPoints) && dbPoints.length > 0;
  } catch (err) {
    console.warn('[Database] Protection summary store unavailable:', (err as Error)?.message || err);
    dbAvailable = false;
  }

  if (!dbAvailable) {
    return res.json({
      available: false,
      dataStatus: 'UNAVAILABLE',
      wardName: ward.name,
      zoneName: ward.zone,
      totalFacilities: null,
      waterPointsCount: null,
      coolingCentresCount: null,
      shadeAreasCount: null,
      healthcareCount: dbHealthcareCount,
      expectedPeopleRequiringProtection: null,
      availableCapacity: null,
      protectionDemand: null,
      protectionGap: null,
      capacityFulfillmentPct: null,
      overallStatus: 'Unavailable',
      dataSource: 'UNAVAILABLE',
      message: 'Verified civic protection registry data is unavailable; static fallback counts and demand ratios are disabled.',
    });
  }

  const waterCount = dbPoints.filter((p) => p.type === 'water').length;
  const coolingCount = dbPoints.filter((p) => p.type === 'cooling').length;
  const shadeCount = dbPoints.filter((p) => p.type === 'shade').length;
  const statedCaps = dbPoints
    .map((p) => p.availableCapacity)
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
  const totalAvailableCap = statedCaps.length > 0 ? statedCaps.reduce((sum, c) => sum + c, 0) : null;

  // No validated municipal protection-demand model exists; demand/gap/fulfillment stay null.
  res.json({
    available: true,
    dataStatus: totalAvailableCap !== null ? 'VERIFIED' : 'PARTIAL',
    wardName: ward.name,
    zoneName: ward.zone,
    totalFacilities: dbPoints.length,
    waterPointsCount: waterCount,
    coolingCentresCount: coolingCount,
    shadeAreasCount: shadeCount,
    healthcareCount: dbHealthcareCount,
    expectedPeopleRequiringProtection: null,
    availableCapacity: totalAvailableCap,
    protectionDemand: null,
    protectionGap: null,
    capacityFulfillmentPct: null,
    overallStatus: 'Unknown',
    dataSource: 'DATABASE',
  });
});

// 12. GET /api/healthcare/nearby?lat={lat}&lon={lon}&radius={meters}
app.get('/api/healthcare/nearby', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const lonStr = (req.query.lon as string) || (req.query.lng as string);
    const lon = lonStr ? parseFloat(lonStr) : lng;
    const radiusStr = req.query.radius as string;
    const radius = radiusStr ? parseInt(radiusStr, 10) : 6000;

    const facilities = await fetchNearbyHealthcareFromOSM(lat, lon, radius);
    res.json(facilities);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/nearby:', err);
    res.status(500).json({ error: 'Failed to retrieve healthcare facilities' });
  }
});

// Endpoint to search any location in India
app.get('/api/healthcare/search-locations', async (req: Request, res: Response) => {
  try {
    const q = ((req.query.q as string) || '').trim().toLowerCase();
    if (!q) {
      return res.json(ALL_LOCATIONS.slice(0, 35));
    }

    // 1. Matches from local comprehensive index
    const localMatches = ALL_LOCATIONS.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.shortName.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.state.toLowerCase().includes(q)
    );

    // If we have enough matches, return them immediately
    if (localMatches.length >= 6) {
      return res.json(localMatches.slice(0, 35));
    }

    // 2. Query Nominatim for specific Indian addresses / small towns
    try {
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&countrycodes=in&format=json&limit=8&addressdetails=1`,
        {
          headers: { 'User-Agent': 'ThermaShield-Healthcare/1.0' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (nomRes.ok) {
        const nomData: any = await nomRes.json();
        if (Array.isArray(nomData)) {
          const remoteResults = nomData.map((item, idx) => {
            const parts = item.display_name.split(',');
            const short = parts.slice(0, 2).join(',').trim();
            const state = parts[parts.length - 2]?.trim() || 'India';
            return {
              id: `nom-${item.place_id || idx}`,
              name: item.display_name,
              shortName: short,
              city: parts[0]?.trim() || short,
              state: state,
              lat: parseFloat(item.lat),
              lng: parseFloat(item.lon),
              category: 'india',
            };
          });

          // Combine and deduplicate
          const combined = [...localMatches];
          for (const rem of remoteResults) {
            if (!combined.some((c) => Math.abs(c.lat - rem.lat) < 0.01 && Math.abs(c.lng - rem.lng) < 0.01)) {
              combined.push(rem as any);
            }
          }
          return res.json(combined.slice(0, 35));
        }
      }
    } catch (nomErr) {
      console.warn('Nominatim search failed:', nomErr);
    }

    return res.json(localMatches);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/search-locations:', err);
    res.status(500).json({ error: 'Failed to search locations' });
  }
});

// Dedicated Location Heat Check API for Healthcare Command Center Map
app.get('/api/healthcare/location-heat-check', async (req: Request, res: Response) => {
  try {
    const query = ((req.query.q as string) || (req.query.location as string) || '').trim();
    let lat = parseFloat(req.query.lat as string);
    let lng = parseFloat((req.query.lng as string) || (req.query.lon as string));
    let resolvedName = query;
    let shortName = query;

    const queryKey = query.toLowerCase();

    // 1. Check comprehensive allLocations index first
    const matchedFromAllLocations = ALL_LOCATIONS.find(
      (l) =>
        l.name.toLowerCase() === queryKey ||
        l.shortName.toLowerCase() === queryKey ||
        l.id.toLowerCase() === queryKey ||
        queryKey.includes(l.shortName.toLowerCase()) ||
        l.name.toLowerCase().includes(queryKey)
    );

    if (matchedFromAllLocations && (isNaN(lat) || isNaN(lng))) {
      lat = matchedFromAllLocations.lat;
      lng = matchedFromAllLocations.lng;
      resolvedName = matchedFromAllLocations.name;
      shortName = matchedFromAllLocations.shortName;
    } else if (query && (isNaN(lat) || isNaN(lng))) {
      // Query Nominatim for any road/locality/village/area across India
      try {
        const nomRes = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&countrycodes=in&format=json&limit=1&addressdetails=1`,
          {
            headers: { 'User-Agent': 'ThermaShield-Healthcare/1.0' },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (nomRes.ok) {
          const nomData: any = await nomRes.json();
          if (Array.isArray(nomData) && nomData.length > 0) {
            lat = parseFloat(nomData[0].lat);
            lng = parseFloat(nomData[0].lon);
            resolvedName = nomData[0].display_name;
            const parts = resolvedName.split(',');
            shortName = parts.slice(0, 2).join(',').trim();
          }
        }
      } catch (err) {
        console.warn('Nominatim geocode fallback failed:', err);
      }
    }

    // Default fallback if still unresolved — return error, DO NOT default to Pune
    if (!isValidLatLng(lat, lng)) {
      return res.status(400).json({
        error: 'Unable to resolve location. Please provide valid latitude/longitude or a recognized location name.',
        location: null,
      });
    } else if (!resolvedName) {
      resolvedName = `Location (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E)`;
      shortName = `${lat.toFixed(2)}°N, ${lng.toFixed(2)}°E`;
    }

    // Fetch real weather from weatherService
    const weatherData = await fetchWeatherData(lat, lng);
    const current = weatherData.current;
    const dailyToday = weatherData.daily?.[0];

    // Compute thermal stresses using canonical engine
    const windMs = current.windSpeed / 3.6;
    const currentWbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
    const currentUtci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
    const currentStress = categorizeThermalStress(currentWbgt, currentUtci, current.temp);

    // daily[0] (today) is guaranteed by the weather service or the request fails as unavailable
    const peakTemp = dailyToday.tempMax;
    const peakFeelsLike = dailyToday.feelsLikeMax;
    const peakStress = dailyToday.riskLevel;

    // Map canonical thermal stress category (never invent ad-hoc °C cutoffs that override engine output)
    const evaluateHeat = (stress: string | null) => {
      if (stress === 'Extreme' || stress === 'Critical' || stress === 'High') {
        return {
          level: 'High' as const,
          circleColor: 'red' as const,
          hex: '#EF4444',
          label: stress === 'Extreme' || stress === 'Critical' ? 'Extreme Heat Risk' : 'High Heat Risk',
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
          advice: 'High thermal hazard. Prolonged exposure poses serious heat strain and dehydration risk.',
        };
      }
      if (stress === 'Moderate') {
        return {
          level: 'Moderate' as const,
          circleColor: 'yellow' as const,
          hex: '#EAB308',
          label: 'Moderate Heat Risk',
          badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
          advice: 'Moderate thermal stress. Caution advised during peak afternoon sunshine.',
        };
      }
      if (stress === 'Low') {
        return {
          level: 'Low' as const,
          circleColor: 'green' as const,
          hex: '#22C55E',
          label: 'Low Heat Risk',
          badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          advice: 'Normal thermal conditions. Safe for ordinary outdoor activity.',
        };
      }
      return {
        level: 'Unavailable' as const,
        circleColor: 'gray' as const,
        hex: '#94A3B8',
        label: 'Heat Risk Unavailable',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
        advice: 'Required thermal inputs were unavailable for this location.',
      };
    };

    const currentHeat = evaluateHeat(currentStress as string | null);
    const peakHeat = evaluateHeat(peakStress as string | null);

    // Compute rich health demand drivers for this location
    const healthcareSummary = await getHealthcareSummary(lat, lng, resolvedName, req.query.isUserLocation === 'true');

    res.json({
      location: {
        name: resolvedName,
        shortName,
        lat,
        lng,
        isUserLocation: req.query.isUserLocation === 'true',
      },
      current: {
        temp: current.temp,
        feelsLike: current.feelsLike,
        humidity: current.humidity,
        windSpeed: current.windSpeed,
        weatherDescription: current.weatherDescription,
        wbgt: currentWbgt,
        utci: currentUtci,
        heat: currentHeat,
      },
      peak: {
        tempMax: peakTemp,
        feelsLikeMax: peakFeelsLike,
        heat: peakHeat,
      },
      activeHeat: currentHeat,
      demandDrivers: healthcareSummary.locationDemandDrivers,
      highRiskAreas: healthcareSummary.highRiskAreas,
      demandCapacity: healthcareSummary.demandCapacity,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/location-heat-check:', err);
    res.status(500).json({ error: 'Failed to check location heat risk' });
  }
});

// 12b. GET /api/healthcare/:id
app.get('/api/healthcare/:id', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const lonStr = (req.query.lon as string) || (req.query.lng as string);
    const lon = lonStr ? parseFloat(lonStr) : lng;

    const facility = await getHealthcareFacilityById(req.params.id, lat, lon);
    if (!facility) {
      return res.status(404).json({ error: 'Healthcare facility not found' });
    }
    res.json(facility);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/:id:', err);
    res.status(500).json({ error: 'Failed to retrieve healthcare facility details' });
  }
});

// 12c. POST /api/healthcare/route
app.post('/api/healthcare/route', routeProxyLimiter, async (req: Request, res: Response) => {
  try {
    const { origin, destination, facilityName } = req.body || {};
    if (!origin || !destination) {
      return res.status(400).json({ error: 'Both origin and destination coordinates are required' });
    }

    const origLat = Number(origin.lat);
    const origLon = Number(origin.lon !== undefined ? origin.lon : origin.lng);
    const destLat = Number(destination.lat);
    const destLon = Number(destination.lon !== undefined ? destination.lon : destination.lng);

    if (!isValidLatLng(origLat, origLon) || !isValidLatLng(destLat, destLon)) {
      return res.status(400).json({ error: 'Valid finite latitude (-90..90) and longitude (-180..180) are required for origin and destination' });
    }

    const routeData = await calculateHealthcareRoute(
      { lat: origLat, lon: origLon },
      { lat: destLat, lon: destLon },
      facilityName || 'Healthcare Facility'
    );
    res.json(routeData);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/route:', err);
    res.status(500).json({ error: 'Failed to calculate healthcare route' });
  }
});

// 4. Additive Citizen Bundle Endpoint (single round-trip, partial failures allowed, old routes preserved)
app.get('/api/citizen/bundle', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const startedMs = Date.now();
    const [locSettled, weatherSettled, sachetSettled] = await Promise.allSettled([
      resolveLocationOrWard(req, lat, lng),
      fetchWeatherData(lat, lng),
      fetchSachetAlerts({ heatOnly: true }),
    ]);

    const errors: Record<string, string> = {};

    const locationData =
      locSettled.status === 'fulfilled' ? locSettled.value : null;
    if (locSettled.status === 'rejected') {
      errors.location = locSettled.reason?.message || 'Location resolution unavailable';
    }

    let weatherData: { current: unknown; forecastDays: number; thermal: unknown } | null = null;
    if (weatherSettled.status === 'fulfilled') {
      const w = weatherSettled.value;
      const windMs = w.current.windSpeed / 3.6;
      const wbgt = calculateWBGT(w.current.temp, w.current.humidity, w.current.solarIrradiance, windMs);
      const utci = calculateUTCI(w.current.temp, w.current.humidity, windMs, w.current.solarIrradiance);
      const heatIndex = calculateHeatIndex(w.current.temp, w.current.humidity);
      weatherData = {
        current: w.current,
        forecastDays: w.daily?.length ?? 0,
        thermal: {
          wbgtC: wbgt,
          utciC: utci,
          heatIndexC: heatIndex,
          category: categorizeThermalStress(wbgt, utci, w.current.temp),
        },
      };
    } else {
      errors.weather = weatherSettled.reason?.message || 'Weather feed unavailable';
    }

    let officialAlerts: { status: string; count: number; alerts: unknown[] } | null = null;
    if (sachetSettled.status === 'fulfilled') {
      const matched = matchAlertsForLocation(sachetSettled.value.alerts, lat, lng);
      officialAlerts = {
        status: sachetSettled.value.status,
        count: matched.length,
        alerts: matched.slice(0, 10),
      };
    } else {
      errors.officialAlerts = sachetSettled.reason?.message || 'Official SACHET feed unavailable';
    }

    res.json({
      coordinates: { lat, lng },
      generatedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedMs,
      partial: Object.keys(errors).length > 0,
      location: locationData,
      weather: weatherData,
      officialAlerts,
      errors: Object.keys(errors).length > 0 ? errors : undefined,
      disclaimer: 'Calculated thermal indices are model-derived screening values, not official IMD declarations.',
    });
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/citizen/bundle:', err);
    res.status(500).json({ error: 'Failed to build citizen bundle' });
  }
});

// 13. POST /api/routes
app.post('/api/routes', routeProxyLimiter, async (req: Request, res: Response) => {
  try {
    const originParam = req.body?.start || req.body?.origin || {};
    const destParam = req.body?.destination || {};

    const originLat = originParam.lat !== undefined ? Number(originParam.lat) : (req.body?.startLat !== undefined ? Number(req.body.startLat) : NaN);
    const originLng = originParam.lng !== undefined
      ? Number(originParam.lng)
      : (originParam.lon !== undefined
      ? Number(originParam.lon)
      : (req.body?.startLng !== undefined ? Number(req.body.startLng) : NaN));

    const destLat = destParam.lat !== undefined ? Number(destParam.lat) : (req.body?.destLat !== undefined ? Number(req.body.destLat) : NaN);
    const destLng = destParam.lng !== undefined
      ? Number(destParam.lng)
      : (destParam.lon !== undefined
      ? Number(destParam.lon)
      : (req.body?.destLng !== undefined ? Number(req.body.destLng) : NaN));

    if (!isValidLatLng(originLat, originLng) || !isValidLatLng(destLat, destLng)) {
      return res.status(400).json({ error: 'Valid finite origin and destination coordinates (lat -90..90, lng -180..180) are required.' });
    }

    const originLabel = originParam.label || req.body?.startLabel || 'Current GPS';
    const destLabel = destParam.label || req.body?.destLabel || 'Destination';

    const weather = await fetchWeatherData(originLat, originLng);
    const windMs = weather.current.windSpeed / 3.6;
    const wbgt = calculateWBGT(weather.current.temp, weather.current.humidity, weather.current.solarIrradiance, windMs);
    const utci = calculateUTCI(weather.current.temp, weather.current.humidity, windMs, weather.current.solarIrradiance);
    const rawRiskLevel = categorizeThermalStress(wbgt, utci, weather.current.temp);
    const riskLevel = normalizeThermalRisk(rawRiskLevel) ?? 'Low';

    const result = await generateRoutes(
      { lat: originLat, lng: originLng, label: originLabel },
      { lat: destLat, lng: destLng, label: destLabel },
      riskLevel,
      wbgt
    );

    // Departure guidance from today's REAL remaining hourly series (calculated WBGT); no canned windows.
    const nowHour = locationLocalHour(weather.current.utcOffsetSeconds);
    const remaining = (weather.hourly || []).filter((h) => h.hour >= nowHour && h.hour >= 6 && h.hour <= 20 && h.wbgt !== null);
    const hourText = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`;
    let departureAdvice: Record<string, unknown> | null = null;
    if (remaining.length > 0) {
      const lowest = remaining.reduce((m, h) => ((h.wbgt ?? 999) < (m.wbgt ?? 999) ? h : m), remaining[0]);
      const highest = remaining.reduce((m, h) => ((h.wbgt ?? -999) > (m.wbgt ?? -999) ? h : m), remaining[0]);
      departureAdvice = {
        bestTimeToLeave: `${hourText(lowest.hour)} (lowest calculated WBGT ${lowest.wbgt !== null ? lowest.wbgt.toFixed(1) : 'N/A'}°C for the rest of today)`,
        peakHeatPeriod: `${hourText(highest.hour)} (highest calculated WBGT ${highest.wbgt !== null ? highest.wbgt.toFixed(1) : 'N/A'}°C)`,
        routeRisk: riskLevel,
        advice: `Current ambient heat-stress category is ${riskLevel} (calculated WBGT ${wbgt !== null ? wbgt.toFixed(1) : 'N/A'}°C). Route heat exposure is not route-specific.`,
        hourlyThermalProjection: remaining
          .filter((h) => h.hour % 2 === 0 && h.wbgt !== null)
          .map((h) => ({ time: hourText(h.hour), wbgt: Number((h.wbgt as number).toFixed(1)), risk: h.riskLevel })),
      };
    }

    res.json({
      origin: { lat: originLat, lng: originLng, label: originLabel },
      destination: { lat: destLat, lng: destLng, label: destLabel },
      currentThermalStress: riskLevel,
      weather: {
        temp: weather.current.temp,
        humidity: weather.current.humidity,
        solarIrradiance: weather.current.solarIrradiance,
        wbgt,
        utci,
      },
      departureAdvice,
      routes: result.routes,
      nearbyResources: result.nearbyResources,
      assessment: result.assessment,
    });
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error generating routes in /api/routes:', err);
    res.status(500).json({ error: 'Failed to calculate thermal-safe routes' });
  }
});

// 14. GET /api/adaptive-response
app.get('/api/adaptive-response', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward } = await resolveLocationOrWard(req, lat, lng);
  const weather = await fetchWeatherData(lat, lng);
  const windMs =
    typeof weather.current.windSpeed === 'number' && Number.isFinite(weather.current.windSpeed)
      ? weather.current.windSpeed / 3.6
      : null;
  const wbgt = calculateWBGT(weather.current.temp, weather.current.humidity, weather.current.solarIrradiance, windMs);
  const utci = calculateUTCI(weather.current.temp, weather.current.humidity, windMs, weather.current.solarIrradiance);
  const rawRiskLevel = categorizeThermalStress(wbgt, utci, weather.current.temp);
  const riskLevel = normalizeThermalRisk(rawRiskLevel);

  if (!riskLevel || wbgt === null) {
    return res.status(503).json({
      status: 'NOT AVAILABLE',
      available: false,
      wardName: ward.name,
      currentRiskLevel: null,
      recommendations: [],
      message: 'Required meteorological inputs were unavailable to compute adaptive heat recommendations.',
    });
  }

  const ageGroup = (req.query.ageGroup as string) || 'Adult (18-64)';
  const isOutdoorWorker = req.query.isOutdoorWorker === 'true';
  const hasHealthCondition = req.query.hasHealthCondition === 'true';

  const recommendations = getAdaptiveRecommendations(riskLevel, ward, weather.current.temp, wbgt, {
    ageGroup,
    isOutdoorWorker,
    hasHealthCondition,
  });

  res.json({
    wardName: ward.name,
    currentRiskLevel: riskLevel,
    recommendations,
  });
});

// 15. GET /api/alerts
app.get('/api/alerts', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const { ward, city } = await resolveLocationOrWard(req, lat, lng);
  const weather = await fetchWeatherData(lat, lng);
  const windMs = weather.current.windSpeed / 3.6;
  const wbgt = calculateWBGT(weather.current.temp, weather.current.humidity, weather.current.solarIrradiance, windMs);
  const utci = calculateUTCI(weather.current.temp, weather.current.humidity, windMs, weather.current.solarIrradiance);
  const rawRiskLevel = categorizeThermalStress(wbgt, utci, weather.current.temp);
  const riskLevel = normalizeThermalRisk(rawRiskLevel);
  const ep = weather.heatwave.episode;

  if (riskLevel === null) {
    return res.json([]);
  }

  const alerts = getCitizenAlerts(riskLevel, ward, weather.current.temp, {
    wbgt,
    utci,
    humidity: weather.current.humidity,
    solarIrradiance: weather.current.solarIrradiance,
    city: city || ward.city,
    zone: ward.zone,
    dataSource: weather.source,
    observedAt: weather.current.observedAt,
    provider: weather.current.provider,
    peakPeriod: weather.daily[0]?.peakPeriod,
    heatwave: ep
      ? {
          todayCategory: ep.todayCategory,
          basis: weather.daily[0]?.heatwaveBasis ?? '',
          dayOfEpisode: ep.dayOfEpisode,
          episodeLengthDays: ep.episodeLengthDays,
          upcoming: ep.upcoming,
        }
      : undefined,
  });

  let history: ReturnType<typeof mapAlertHistoryRows> = [];
  try {
    history = mapAlertHistoryRows(await getActiveMunicipalAlerts({ includeAllLifecycle: true }));
  } catch (e) {
    console.warn('[Alerts] history unavailable:', (e as Error)?.message);
  }

  res.json({
    alerts,
    history,
    location: { ward: ward.name, zone: ward.zone, city: city || ward.city, lat, lng },
    thermalSummary: { riskLevel, wbgt, utci, temp: weather.current.temp },
    ...provenanceOf(weather),
  });
});

// 15b. GET /api/alerts/history  (real stored municipal alert records only)
app.get('/api/alerts/history', async (_req: Request, res: Response) => {
  try {
    res.json(mapAlertHistoryRows(await getActiveMunicipalAlerts({ includeAllLifecycle: true })));
  } catch (err) {
    console.error('Error in /api/alerts/history:', err);
    res.status(503).json({ status: 'NOT AVAILABLE', available: false, message: 'Alert history store unavailable' });
  }
});

// 15d. Official IMD API v1 read-only routes (server-side proxy; never exposes credentials)
app.get('/api/imd/status', (_req: Request, res: Response) => {
  const status = getImdGatewayConfigStatus();
  const liveVerifiedCount = status.availableEndpoints.filter((e) => e.gatewayStatus === 'LIVE_VERIFIED').length;
  res.json({
    ...status,
    liveVerifiedEndpointCount: liveVerifiedCount,
    totalDocumentedEndpoints: status.availableEndpoints.length,
    attribution: 'India Meteorological Department (IMD), Ministry of Earth Sciences, Government of India',
  });
});

app.get('/api/imd/current', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const bypassCache = req.query.refresh === 'true';
    const result = await resolveNearestImdObservation(lat, lng, { bypassCache });
    res.status(mapImdHttpStatus(result.status)).json(result);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    res.status(500).json({ error: 'Failed to retrieve IMD synoptic observation.' });
  }
});

app.get('/api/imd/forecast', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const bypassCache = req.query.refresh === 'true';
    const result = await resolveNearestImdCityForecast(lat, lng, { bypassCache });
    res.status(mapImdHttpStatus(result.status)).json(result);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    res.status(500).json({ error: 'Failed to retrieve IMD city forecast.' });
  }
});

app.get('/api/imd/nowcast', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const districtQuery = typeof req.query.district === 'string' ? req.query.district.trim() : undefined;
    const activeOnly = req.query.activeOnly === 'true';
    const bypassCache = req.query.refresh === 'true';
    const result = await getActiveImdDistrictNowcasts({ districtQuery, activeOnly, bypassCache });
    res.status(mapImdHttpStatus(result.status)).json(result);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve IMD district nowcasts.' });
  }
});

// 15c. GET /api/alerts/official-sachet — Official NDMA SACHET CAP v1.2 warnings (distinct from ThermaShield calculated alerts)
app.get('/api/alerts/official-sachet', sachetAlertsLimiter, async (req: Request, res: Response) => {
  try {
    const stateSlugRaw = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
    const heatOnly = req.query.heatOnly !== 'false';
    const latRaw = req.query.lat;
    const lngRaw = req.query.lng ?? req.query.lon;

    let filterCoords: { lat: number; lng: number } | null = null;
    if (latRaw !== undefined || lngRaw !== undefined) {
      const lat = Number(latRaw);
      const lng = Number(lngRaw);
      if (!isValidLatLng(lat, lng)) {
        return res.status(400).json({
          error: 'Invalid lat/lng query parameters. Provide finite latitude (-90..90) and longitude (-180..180).',
        });
      }
      filterCoords = { lat, lng };
    }

    const result = await fetchSachetAlerts({
      stateSlug: stateSlugRaw || undefined,
      heatOnly,
    });

    const matchedAlerts = filterCoords
      ? matchAlertsForLocation(result.alerts, filterCoords.lat, filterCoords.lng)
      : result.alerts;

    const httpStatus =
      result.status === 'LIVE' || result.status === 'NOT_MODIFIED_CACHED'
        ? 200
        : result.status === 'BLOCKED'
        ? 502
        : 503;

    res.status(httpStatus).json({
      source: 'NDMA SACHET CAP v1.2',
      warningType: 'OFFICIAL_BULLETIN',
      isOfficialWarning: true,
      distinctFromCalculatedRisk: true,
      status: result.status,
      httpStatus: result.httpStatus,
      feedUrl: result.feedUrl,
      fromCache: result.fromCache,
      retrievedAt: result.retrievedAt,
      heatOnly,
      filteredByLocation: filterCoords,
      feedEntryCount: result.feedEntryCount,
      alertCount: matchedAlerts.length,
      alerts: matchedAlerts,
      attribution: result.attribution,
      errorMessage: result.errorMessage ?? null,
    });
  } catch (err: any) {
    console.error('Error in /api/alerts/official-sachet:', err?.message || err);
    res.status(503).json({
      source: 'NDMA SACHET CAP v1.2',
      warningType: 'OFFICIAL_BULLETIN',
      isOfficialWarning: true,
      distinctFromCalculatedRisk: true,
      status: 'ERROR',
      alerts: [],
      errorMessage: 'Official SACHET alert feed lookup failed.',
    });
  }
});

// --- HEALTHCARE WORKSPACE API ---
app.get('/api/healthcare/workspace/summary', async (req: Request, res: Response) => {
  try {
    const latStr = req.query.lat as string;
    const lngStr = (req.query.lng as string) || (req.query.lon as string);
    const q = ((req.query.q as string) || (req.query.location as string) || '').trim();
    const isUserLocation = req.query.isUserLocation === 'true';

    let lat: number;
    let lng: number;

    if (latStr && lngStr && !isNaN(parseFloat(latStr)) && !isNaN(parseFloat(lngStr))) {
      lat = parseFloat(latStr);
      lng = parseFloat(lngStr);
    } else {
      const coords = parseCoords(req);
      lat = coords.lat;
      lng = coords.lng;
    }

    const summary = await getHealthcareSummary(lat, lng, q, isUserLocation);
    res.json(summary);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/workspace/summary:', err);
    res.status(500).json({ error: 'Failed to fetch healthcare workspace summary' });
  }
});

async function hasValidBearerSession(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  try {
    const { data, error } = await serverSupabase.auth.getUser(token);
    return !error && Boolean(data?.user);
  } catch {
    return false;
  }
}

app.get('/api/healthcare/workspace/profile', async (req: Request, res: Response) => {
  try {
    const profile = getFacilityProfile();
    const authed = await hasValidBearerSession(req);
    if (authed) {
      return res.json(profile);
    }
    // Redact private staff contact details for unauthenticated / Judge Preview reads
    return res.json({
      ...profile,
      contactPhone: '[Protected — sign in required]',
      contactEmail: '[Protected — sign in required]',
      medicalSuperintendent: 'Medical Superintendent (sign in to view contact)',
      isRedacted: true,
    });
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/workspace/profile:', err);
    res.status(500).json({ error: 'Failed to fetch facility profile' });
  }
});

app.post(
  '/api/healthcare/workspace/profile',
  requireAuth,
  requireApprovedRole(['healthcare', 'disaster_management']),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const { updates } = req.body || {};
      const updatedBy = req.user!.email;
      const updated = updateFacilityProfile(updates || {}, updatedBy);
      res.json(updated);
    } catch (err) {
      if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
      console.error('Error in /api/healthcare/workspace/profile:', err);
      res.status(500).json({ error: 'Failed to update facility profile' });
    }
  }
);

app.post(
  '/api/healthcare/workspace/demo-toggle',
  requireAuth,
  requireApprovedRole(['healthcare', 'disaster_management']),
  (_req: AuthenticatedRequest, res: Response) => {
    return res.status(410).json({ error: 'Demo simulation mode has been removed; enter real facility data.' });
  }
);

app.post(
  '/api/healthcare/workspace/readiness/checklist',
  requireAuth,
  requireApprovedRole(['healthcare', 'disaster_management']),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const { id, isReady } = req.body || {};
      if (!id || typeof isReady !== 'boolean') {
        return res.status(400).json({ error: 'Valid item id and boolean isReady required' });
      }
      const updated = toggleChecklistItem(id, isReady);
      res.json(updated);
    } catch (err) {
      if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
      console.error('Error in /api/healthcare/workspace/readiness/checklist:', err);
      res.status(500).json({ error: 'Failed to update readiness checklist' });
    }
  }
);

app.get('/api/healthcare/workspace/settings', async (req: Request, res: Response) => {
  try {
    const settings = getHealthcareSettings();
    const authed = await hasValidBearerSession(req);
    if (authed) {
      return res.json(settings);
    }
    // Redact private alert dispatch phone number for unauthenticated / Judge Preview reads
    return res.json({
      ...settings,
      alertDispatchPhone: '[Protected — sign in required]',
      isRedacted: true,
    });
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare/workspace/settings:', err);
    res.status(500).json({ error: 'Failed to fetch healthcare settings' });
  }
});

app.post(
  '/api/healthcare/workspace/settings',
  requireAuth,
  requireApprovedRole(['healthcare', 'disaster_management']),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const updates = req.body || {};
      const updated = updateHealthcareSettings(updates);
      res.json(updated);
    } catch (err) {
      if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
      console.error('Error in /api/healthcare/workspace/settings:', err);
      res.status(500).json({ error: 'Failed to update healthcare settings' });
    }
  }
);

// --- MUNICIPAL CORPORATION WORKSPACE API ---
app.get('/api/municipal/summary', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoordsOrMunicipalReference(req);
    const city = req.query.city as string | undefined;
    const weather = await fetchWeatherData(lat, lng);
    const summary = getMunicipalSummary(weather.current, weather.daily, undefined, undefined, city);
    res.json(summary);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/summary:', err);
    res.status(500).json({ error: 'Failed to fetch municipal summary' });
  }
});

app.get('/api/municipal/wards', async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoordsOrMunicipalReference(req);
    const city = req.query.city as string | undefined;
    const weather = await fetchWeatherData(lat, lng);
    const wards = getMunicipalWards(weather.current, undefined, undefined, city);
    res.json(wards);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/wards:', err);
    res.status(500).json({ error: 'Failed to fetch municipal wards' });
  }
});

// --- DISASTER MANAGEMENT WORKSPACE API ---
// Live model-analysis weather + calculated thermal indices for a bounded set of points (Disaster workspace areas).
// Values are Open-Meteo model analysis; WBGT/UTCI/heat index are calculated here. Points lacking complete data are omitted.
const areaWeatherCache = new Map<string, { at: number; body: any }>();
app.get('/api/disaster/area-weather', async (req: Request, res: Response) => {
  const raw = String(req.query.points || '');
  const pts = raw.split(';').filter(Boolean).map((p) => {
    const [la, ln] = p.split(',').map(Number);
    return { lat: la, lng: ln };
  });
  const valid = pts.length > 0 && pts.length <= 16 && pts.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat >= 6 && p.lat <= 38 && p.lng >= 68 && p.lng <= 98);
  if (!valid) {
    return res.status(400).json({ status: 'FAILED', code: 'INVALID_COORDINATES', error: 'points must be 1-16 "lat,lng" pairs separated by ";" within India bounds' });
  }
  const key = pts.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';');
  const hit = areaWeatherCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return res.json(hit.body);

  const map = await fetchMultiPointWeather(pts);
  const out: Record<string, any> = {};
  let latest: string | null = null;
  for (const p of pts) {
    const k = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    const w = map.get(k);
    if (!w) continue;
    const wind =
      typeof w.windSpeed === 'number' && Number.isFinite(w.windSpeed)
        ? w.windSpeed / 3.6
        : null;
    const wbgt = calculateWBGT(w.temp, w.humidity, w.solar, wind);
    const utci = calculateUTCI(w.temp, w.humidity, wind, w.solar);
    const hi = calculateHeatIndex(w.temp, w.humidity);
    const cat = categorizeThermalStress(wbgt, utci, w.temp) as string | null;
    const risk =
      cat === 'Extreme'
        ? 'Critical'
        : cat === 'High'
        ? 'High'
        : cat === 'Moderate'
        ? 'Developing'
        : cat === 'Low'
        ? 'Normal'
        : 'Unavailable';
    if (w.observedAt && (!latest || w.observedAt > latest)) latest = w.observedAt;
    out[k] = {
      tempC: Math.round(w.temp * 10) / 10,
      humidity: Math.round(w.humidity),
      wbgtC: wbgt === null ? null : Math.round(wbgt * 10) / 10,
      utciC: utci === null ? null : Math.round(utci * 10) / 10,
      heatIndexC: hi === null ? null : Math.round(hi * 10) / 10,
      thermalStress: cat === 'UNKNOWN' ? null : cat,
      heatRisk: risk,
      observedAt: w.observedAt,
    };
  }
  if (Object.keys(out).length === 0) {
    throw new DataUnavailableError('Open-Meteo', 'INVALID_RESPONSE', 'No point returned complete, valid weather data');
  }
  const body = {
    status: Object.keys(out).length === pts.length ? 'LIVE' : 'PARTIAL',
    provider: 'Open-Meteo',
    dataType: 'MODEL_ANALYSIS',
    note: 'Model analysis, not an official observation. WBGT/UTCI/heat index calculated by ThermaShield 360.',
    requested: pts.length,
    withData: Object.keys(out).length,
    dataTime: latest,
    points: out,
  };
  areaWeatherCache.set(key, { at: Date.now(), body });
  if (areaWeatherCache.size > 200) areaWeatherCache.delete(areaWeatherCache.keys().next().value as string);
  res.json(body);
});

app.get('/api/disaster/summary', async (req: Request, res: Response) => {
  const { lat, lng } = parseCoords(req);
  const weather = await fetchWeatherData(lat, lng);
  const c = weather.current;
  const windMs = c.windSpeed / 3.6;
  const wbgt = calculateWBGT(c.temp, c.humidity, c.solarIrradiance, windMs);
  const utci = calculateUTCI(c.temp, c.humidity, windMs, c.solarIrradiance);
  const level = categorizeThermalStress(wbgt, utci, c.temp) as string | null;
  const hwCategory = weather.heatwave.episode?.todayCategory ?? 'INDETERMINATE';

  // Threat level from calculated thermal stress, escalated by IMD numeric heat-wave criteria
  const activeThreatLevel =
    hwCategory === 'SEVERE_HEATWAVE' || level === 'Extreme' ? 'Critical'
    : hwCategory === 'HEATWAVE' || level === 'High' ? 'Harmful + Confidence'
    : level === 'Moderate' ? 'High'
    : level === 'Low' ? 'Normal'
    : 'Unavailable';

  // Municipal figures come from curated ward data for the Pune reference area only; null elsewhere.
  const isPuneArea = Math.abs(lat - MUNICIPAL_REFERENCE.lat) < 0.5 && Math.abs(lng - MUNICIPAL_REFERENCE.lng) < 0.5;
  const summary = isPuneArea ? getMunicipalSummary(c, weather.daily, undefined, undefined, 'Pune') : null;

  res.json({
    activeThreatLevel,
    jurisdiction: isPuneArea ? 'Pune Division & Western Maharashtra' : null,
    fusedTemperatureC: c.temp,
    fusedHumidityPct: c.humidity,
    wbgt,
    confidenceLevel: null, // no validated confidence metric exists; never fabricated
    dataStatus: weather.status === 'VERIFIED' ? 'LIVE' : weather.status,
    totalPopulationExposed: null, // no validated source in this endpoint
    vulnerablePopulationCount: summary ? summary.totalDemand : null,
    criticalWardsCount: summary ? summary.highRiskWardsCount : null,
    ...provenanceOf(weather),
    lastUpdated: c.observedAt || c.lastUpdated,
  });
});

// Database health check endpoint
app.get('/api/db/status', async (_req: Request, res: Response) => {
  try {
    const health = await checkSupabaseHealth();
    res.json({
      provider: 'Supabase PostgreSQL + PostGIS',
      configured: isSupabaseConfigured,
      authProviders: ['email', 'google'],
      ...health,
    });
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/db/status:', err);
    res.status(500).json({ error: 'Database check failed' });
  }
});

// --- SUPABASE DATABASE API ROUTES ---

// 1. GET /api/wards
app.get('/api/wards', async (req: Request, res: Response) => {
  try {
    const city = req.query.city as string | undefined;
    if (city && city !== 'All') {
      const filtered = ALL_REGIONAL_WARDS.filter(
        (w) => (w.city || '').toLowerCase() === city.toLowerCase()
      );
      if (filtered.length > 0) {
        res.setHeader('X-Data-Provenance', 'CURATED_STATIC_UNVERIFIED');
        return res.json(filtered);
      }
    }
    const wards = await getWards();
    if (wards && wards.length > 0) {
      const existingIds = new Set(wards.map((w: any) => w.id));
      const additional = ALL_REGIONAL_WARDS.filter((w) => !existingIds.has(w.id));
      if (additional.length > 0) {
        res.setHeader('X-Data-Provenance', 'DATABASE_PLUS_CURATED_STATIC_UNVERIFIED');
      }
      return res.json([...wards, ...additional]);
    }
    res.setHeader('X-Data-Provenance', 'CURATED_STATIC_UNVERIFIED');
    return res.json(ALL_REGIONAL_WARDS);
  } catch (err: any) {
    console.error('Error in /api/wards:', err?.message || err);
    return res.status(503).json({
      status: 'NOT AVAILABLE',
      available: false,
      error: 'Database unavailable for wards lookup',
    });
  }
});

// 2. GET /api/wards/:id
app.get('/api/wards/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const ward = await getWardById(id);
    if (!ward) {
      return res.status(404).json({ error: `Ward '${id}' not found` });
    }
    res.json(ward);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error(`Error in /api/wards/${req.params.id}:`, err);
    res.status(500).json({ error: 'Failed to fetch ward' });
  }
});

// 3. GET /api/wards/:id/demographics
app.get('/api/wards/:id/demographics', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const demographics = await getWardDemographics(id);
    res.json(demographics);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error(`Error in /api/wards/${req.params.id}/demographics:`, err);
    res.status(500).json({ error: 'Failed to fetch ward demographics' });
  }
});

// 4. GET /api/protection-assets
app.get('/api/protection-assets', async (req: Request, res: Response) => {
  try {
    const wardId = req.query.wardId as string | undefined;
    const assetType = req.query.assetType as string | undefined;
    const assets = await getProtectionAssets({ wardId, assetType });
    res.json(assets);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/protection-assets:', err);
    res.status(500).json({ error: 'Failed to fetch protection assets' });
  }
});

// 5. GET /api/healthcare
app.get('/api/healthcare', async (req: Request, res: Response) => {
  try {
    const wardId = req.query.wardId as string | undefined;
    const facilities = await getHealthcareFacilities({ wardId });
    res.json(facilities);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/healthcare:', err);
    res.status(500).json({ error: 'Failed to fetch healthcare facilities' });
  }
});

// 6. GET /api/municipal/risk
app.get('/api/municipal/risk', async (req: Request, res: Response) => {
  try {
    const wardId = req.query.wardId as string | undefined;
    const snapshots = await getWardRiskSnapshots(wardId);
    res.json(snapshots);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/risk:', err);
    res.status(500).json({ error: 'Failed to fetch municipal risk snapshots' });
  }
});

// 7. GET /api/weather/observations
app.get('/api/weather/observations', async (req: Request, res: Response) => {
  try {
    const locationKey = req.query.locationKey as string | undefined;
    const { lat, lng } = parseCoords(req);
    let observations = await getWeatherObservations(locationKey);
    if ((!observations || observations.length === 0) && lat !== 0 && lng !== 0) {
      await fetchWeatherData(lat, lng);
      observations = await getWeatherObservations(locationKey);
    }
    res.json(observations || []);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/weather/observations:', err);
    res.status(500).json({ error: 'Failed to fetch weather observations' });
  }
});

// 8. GET /api/weather/forecasts
app.get('/api/weather/forecasts', async (req: Request, res: Response) => {
  try {
    const locationKey = req.query.locationKey as string | undefined;
    const { lat, lng } = parseCoords(req);
    let forecasts = await getWeatherForecasts(locationKey);
    if ((!forecasts || forecasts.length === 0) && lat !== 0 && lng !== 0) {
      await fetchWeatherData(lat, lng);
      forecasts = await getWeatherForecasts(locationKey);
    }
    res.json(forecasts || []);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/weather/forecasts:', err);
    res.status(500).json({ error: 'Failed to fetch weather forecasts' });
  }
});

app.get('/api/municipal/actions', async (_req: Request, res: Response) => {
  try {
    const actions = await getMunicipalActions();
    res.json(actions);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/actions:', err);
    res.status(500).json({ error: 'Failed to fetch municipal actions' });
  }
});

const ALLOWED_ACTION_STATUSES = new Set(['Approved', 'In Progress', 'Completed', 'Review']);
const ALLOWED_ALERT_SEVERITIES = new Set(['Critical', 'Harmful + Confidence', 'High', 'Developing', 'Normal']);

app.post(
  '/api/municipal/actions/:id/status',
  requireAuth,
  requireApprovedRole(['municipal', 'disaster_management']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { status } = req.body || {};
      if (!id || typeof status !== 'string' || !ALLOWED_ACTION_STATUSES.has(status)) {
        return res.status(400).json({
          error: `Invalid action status. Must be one of: ${Array.from(ALLOWED_ACTION_STATUSES).join(', ')}`,
        });
      }
      const updated = await updateMunicipalActionStatus(id, status as any);
      if (!updated) {
        return res.status(404).json({ error: 'Action item not found' });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
      console.error('Error in /api/municipal/actions/:id/status:', err);
      res.status(500).json({ error: 'Failed to update action status' });
    }
  }
);

app.get('/api/municipal/resources', (_req: Request, res: Response) => {
  try {
    const resources = getProtectionResources();
    res.json(resources);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/resources:', err);
    res.status(500).json({ error: 'Failed to fetch protection resources' });
  }
});

app.get('/api/municipal/alerts', async (_req: Request, res: Response) => {
  try {
    const alerts = await getMunicipalAlertsList();
    res.json(alerts);
  } catch (err) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/municipal/alerts:', err);
    res.status(500).json({ error: 'Failed to fetch municipal alerts' });
  }
});

app.post(
  '/api/municipal/alerts',
  requireAuth,
  requireApprovedRole(['municipal', 'disaster_management']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { what, where, when, why, action, severity } = req.body || {};
      const cleanWhat = typeof what === 'string' ? what.trim() : '';
      const cleanWhere = typeof where === 'string' ? where.trim() : '';
      if (!cleanWhat || !cleanWhere || cleanWhat.length > 500 || cleanWhere.length > 300) {
        return res.status(400).json({ error: 'Missing or invalid required alert fields (what, where)' });
      }
      const cleanSeverity = typeof severity === 'string' && severity.trim() ? severity.trim() : 'High';
      if (!ALLOWED_ALERT_SEVERITIES.has(cleanSeverity)) {
        return res.status(400).json({
          error: `Invalid severity. Must be one of: ${Array.from(ALLOWED_ALERT_SEVERITIES).join(', ')}`,
        });
      }
      const created = await addMunicipalAlert({
        what: cleanWhat,
        where: cleanWhere,
        when: typeof when === 'string' && when.trim() ? when.trim().slice(0, 200) : 'Immediate',
        why: typeof why === 'string' && why.trim() ? why.trim().slice(0, 500) : 'High heat risk and protection deficit',
        action: typeof action === 'string' && action.trim() ? action.trim().slice(0, 500) : 'Review deployment',
        severity: cleanSeverity as any,
        status: 'Active',
      });
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
      console.error('Error in /api/municipal/alerts:', err);
      res.status(500).json({ error: 'Failed to broadcast municipal alert' });
    }
  }
);

// --- AUTH & USER PROFILE API ---
// Authenticated user only: accesses own profile, cannot modify other users, cannot elevate role
app.get('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authenticatedUserId = req.user!.id;
    const authenticatedEmail = req.user!.email;

    const profile = await getProfile(authenticatedUserId, authenticatedEmail);
    res.json(profile || null);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/auth/profile:', err);
    res.status(500).json({ error: 'Failed to fetch user profile' });
  }
});

app.post('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authenticatedUserId = req.user!.id;
    const authenticatedEmail = req.user!.email;
    const { full_name, role, onboarding_completed, organization, department, city } = req.body;

    const result = await upsertProfile(authenticatedUserId, authenticatedEmail, {
      full_name,
      role,
      onboarding_completed,
      organization,
      department,
      city,
    });

    if (!result.success) {
      return res.status(400).json({ error: result.error || 'Failed to update user profile' });
    }

    res.json(result.data);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in POST /api/auth/profile:', err);
    res.status(500).json({ error: 'Failed to update user profile' });
  }
});

app.get('/api/auth/onboarding', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authenticatedUserId = req.user!.id;
    const onboarding = await getOnboarding(authenticatedUserId);
    res.json(onboarding || null);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/auth/onboarding:', err);
    res.status(500).json({ error: 'Failed to fetch onboarding data' });
  }
});

app.post('/api/auth/onboarding', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authenticatedUserId = req.user!.id;
    const onboardingData = req.body;
    if (!onboardingData || typeof onboardingData !== 'object') {
      return res.status(400).json({ error: 'Invalid onboarding payload' });
    }

    const result = await saveOnboarding(authenticatedUserId, onboardingData);
    if (!result.success) {
      return res.status(400).json({ error: result.error || 'Failed to save onboarding data' });
    }

    res.json(result);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in POST /api/auth/onboarding:', err);
    res.status(500).json({ error: 'Failed to save onboarding data' });
  }
});

// --- INSTITUTIONAL APPROVAL WORKFLOW API ---

// Bounded in-memory rate limiter for institutional submission anti-abuse (5 attempts per 15 minutes)
const instSubmissionRateStore = createBoundedRateStore(5000);
const INST_RATE_WINDOW_MS = 15 * 60 * 1000;
function checkInstitutionalRateLimit(key: string, maxRequests = 5, windowMs = INST_RATE_WINDOW_MS): boolean {
  return instSubmissionRateStore.consume(key, maxRequests, windowMs).allowed;
}

// Publicly accessible for submission only; does NOT require an existing Supabase account.
// Validates all fields, normalizes email, checks for duplicate pending requests, ignores client-supplied reviewer/status
const handleInstitutionalSubmission = async (req: Request, res: Response) => {
  try {
    const {
      full_name,
      email,
      requested_role,
      organization,
      department,
      city_district,
      contact_phone,
      official_id_reference,
      justification,
    } = req.body;

    const clientIp = getClientIp(req);
    const trimmedEmail = (email || '').trim().toLowerCase();

    // Anti-abuse rate limiting check
    if (!checkInstitutionalRateLimit(`ip_${clientIp}`) || (trimmedEmail && !checkInstitutionalRateLimit(`email_${trimmedEmail}`))) {
      return res.status(429).json({
        error: 'Too many submission requests. Please wait a few minutes before trying again.',
      });
    }

    if (!full_name || !email || !requested_role || !organization || !department || !city_district) {
      return res.status(400).json({
        error: 'Missing required institutional request fields (name, email, role, organization, department, city/district).',
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      return res.status(400).json({
        error: 'Please provide a valid official email address.',
      });
    }

    if (!['municipal', 'healthcare', 'disaster_management'].includes(requested_role)) {
      return res.status(400).json({
        error: 'Invalid institutional role requested.',
      });
    }

    // Server-side strict sanitization: ignores any client-supplied reviewer, approval status, or timestamps
    const result = await submitInstitutionalRequest({
      full_name: full_name.trim(),
      email: trimmedEmail,
      requested_role,
      organization: organization.trim(),
      department: department.trim(),
      city_district: city_district.trim(),
      contact_phone: contact_phone ? contact_phone.trim() : undefined,
      official_id_reference: official_id_reference ? official_id_reference.trim() : undefined,
      justification: justification ? justification.trim() : undefined,
    });

    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    // Return safe confirmation with reference ID without exposing other applicant data
    res.status(201).json({
      id: result.data!.id,
      email: result.data!.email,
      requested_role: result.data!.requested_role,
      status: 'pending',
      created_at: result.data!.created_at,
      message: 'Access request submitted successfully. Awaiting administrator review.',
    });
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in POST /api/institutional/request:', err);
    res.status(500).json({ error: 'Failed to submit institutional access request' });
  }
};

app.post('/api/institutional/request', handleInstitutionalSubmission);
app.post('/api/institutional/requests', handleInstitutionalSubmission);

// Protected: View/retrieve requests.
// Only explicitly authorized approvers OR the applicant for their own request may access request data.
app.get('/api/institutional/requests', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userEmail = req.user!.email;
    const userId = req.user!.id;
    const isApprover = await isAuthorizedApprover(userId, userEmail);

    if (isApprover) {
      const role = (req.query.role as string) || undefined;
      const status = (req.query.status as string) || undefined;
      const email = (req.query.email as string) || undefined;

      const list = await getInstitutionalRequests({ role, status, email });
      return res.json(list);
    }

    // Non-approver applicant can ONLY retrieve their own requests matching their verified email
    const ownRequests = await getInstitutionalRequests({ email: userEmail });
    return res.json(ownRequests);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/institutional/requests:', err);
    res.status(500).json({ error: 'Failed to fetch institutional requests' });
  }
});

// Protected: Only authenticated authorized approvers can review institutional requests (self-approval forbidden)
app.post('/api/institutional/review', requireAuth, requireApprover, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { requestId, decision, notes } = req.body;
    if (!requestId || !decision) {
      return res.status(400).json({ error: 'requestId and decision are required' });
    }

    if (!['approved', 'rejected', 'disabled'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid decision status.' });
    }

    // Reviewer identity is derived strictly from the authenticated token session
    const approverEmail = req.user!.email;

    const result = await reviewInstitutionalRequest(
      requestId,
      decision,
      approverEmail,
      notes
    );

    if (!result.success) {
      return res.status(403).json({ error: result.error });
    }

    res.json(result.data);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in POST /api/institutional/review:', err);
    res.status(500).json({ error: 'Failed to review institutional request' });
  }
});

// Protected: Only authenticated approvers can view approval configurations
app.get('/api/institutional/configs', requireAuth, requireApprover, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const configs = await getApprovalConfigs();
    res.json(configs);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/institutional/configs:', err);
    res.status(500).json({ error: 'Failed to fetch approval configurations' });
  }
});

// ==========================================
// SPATIAL HEATMAP API — Thermal risk grid for map visualization
// ==========================================
app.get('/api/weather/spatial-heatmap', heatmapLimiter, async (req: Request, res: Response) => {
  try {
    const north = parseFloat(req.query.north as string);
    const south = parseFloat(req.query.south as string);
    const east = parseFloat(req.query.east as string);
    const west = parseFloat(req.query.west as string);
    const zoom = parseInt(req.query.zoom as string, 10) || 5;

    if (isNaN(north) || isNaN(south) || isNaN(east) || isNaN(west)) {
      return res.status(400).json({ error: 'Missing or invalid bounding box parameters (north, south, east, west)' });
    }

    const data = await generateSpatialHeatmap(north, south, east, west, zoom);
    res.json(data);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in /api/weather/spatial-heatmap:', err);
    res.status(500).json({ error: 'Failed to generate spatial heatmap' });
  }
});

// ==========================================
// THERMASHIELD 360 DATA ACCESS & PROVENANCE LAYER
// ==========================================

// 1. Provider Health & Connectivity Probes (All 11 Providers)
app.get('/api/data/health', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const forceRefresh = req.query.refresh === 'true';
    const health = await checkAllProvidersHealth(lat, lng, forceRefresh);
    res.json(health);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/data/health:', err);
    res.status(500).json({ error: 'Failed to retrieve provider health' });
  }
});

// 2. Data Validation & Provenance Ledger
app.get('/api/data/provenance', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const forceRefresh = req.query.refresh === 'true';
    const ledger = await ingestAndAuditAllSources(lat, lng, forceRefresh);
    res.json(ledger);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/data/provenance:', err);
    res.status(500).json({ error: 'Failed to retrieve provenance ledger' });
  }
});

// 3. Multi-Horizon Early Warning Ladder (0d to 12m)
app.get('/api/data/ladder', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const locationName = (req.query.location as string) || `Location (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E)`;
    const ledger = await ingestAndAuditAllSources(lat, lng, false);
    const fusion = fuseMultiSourceRecords(ledger.records);
    const ladder = generateMultiHorizonLadder(locationName, lat, lng, fusion);
    res.json(ladder);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/data/ladder:', err);
    res.status(500).json({ error: 'Failed to generate multi-horizon ladder' });
  }
});

// 4. Multi-Source Fusion & Inter-Model Agreement
app.get('/api/data/fusion', dataEndpointRateLimit, async (req: Request, res: Response) => {
  try {
    const { lat, lng } = parseCoords(req);
    const forceRefresh = req.query.refresh === 'true';
    const ledger = await ingestAndAuditAllSources(lat, lng, forceRefresh);
    const fusion = fuseMultiSourceRecords(ledger.records);
    res.json(fusion);
  } catch (err: any) {
    if (err instanceof DataUnavailableError) return res.status(err.code === 'INVALID_COORDINATES' ? 400 : 503).json(unavailableBody(err));
    console.error('Error in GET /api/data/fusion:', err);
    res.status(500).json({ error: 'Failed to compute multi-source fusion' });
  }
});

// ============================================================
// AI HEAT ADVISOR & GROUNDED INSIGHTS API (Server-side only)
// ============================================================
const VALID_AI_MODELS = new Set<AiModelChoice>([
  'auto',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'openrouter/free',
  'freellmapi',
]);
const VALID_AI_LANGS = new Set<AiLanguage>(['en', 'hi', 'mr']);
const VALID_AI_ROLES = new Set<AiWorkspaceRole>(['citizen', 'worker', 'healthcare', 'municipal', 'disaster']);
const VALID_AI_SURFACES = new Set<AiInsightSurface>([
  'citizen_home',
  'citizen_risk',
  'worker_shift',
  'healthcare_forecast',
  'municipal_action',
  'disaster_sitrep',
]);

app.get('/api/ai/status', (_req: Request, res: Response) => {
  try {
    res.json(getAiConfigStatus());
  } catch (err) {
    console.error('Error in GET /api/ai/status:', err);
    res.status(500).json({ error: 'Failed to read AI status' });
  }
});

app.post('/api/ai/chat', aiChatLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 1000) {
      return res.status(400).json({ error: 'Message is required and must be between 1 and 1000 characters.' });
    }
    const role: AiWorkspaceRole = VALID_AI_ROLES.has(body.role) ? body.role : 'citizen';
    const language: AiLanguage = VALID_AI_LANGS.has(body.language) ? body.language : 'en';
    const requestedModel: AiModelChoice = VALID_AI_MODELS.has(body.modelChoice) ? body.modelChoice : 'auto';
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90 ? body.lat : null;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180 ? body.lng : null;
    const locationName = typeof body.locationName === 'string' ? body.locationName.slice(0, 140) : undefined;

    const context = await buildGroundedHeatContext({ lat, lng, locationName, role });
    const response = await runAiChat({ message, history, context, requestedModel, language });
    // Strip verbose internal attempt details before returning to browser clients
    const { attempts: _attempts, ...publicPayload } = response;
    res.json(publicPayload);
  } catch (err) {
    console.error('Error in POST /api/ai/chat:', err);
    res.status(500).json({ error: 'Failed to process AI chat request' });
  }
});

app.post('/api/ai/insights', aiInsightsLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const surface: AiInsightSurface = VALID_AI_SURFACES.has(body.surface) ? body.surface : 'citizen_home';
    const role: AiWorkspaceRole = VALID_AI_ROLES.has(body.role) ? body.role : 'citizen';
    const language: AiLanguage = VALID_AI_LANGS.has(body.language) ? body.language : 'en';
    const requestedModel: AiModelChoice = VALID_AI_MODELS.has(body.modelChoice) ? body.modelChoice : 'auto';
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90 ? body.lat : null;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180 ? body.lng : null;
    const locationName = typeof body.locationName === 'string' ? body.locationName.slice(0, 140) : undefined;

    const context = await buildGroundedHeatContext({ lat, lng, locationName, role });
    const response = await runAiInsight({ surface, context, requestedModel, language });
    res.json(response);
  } catch (err) {
    console.error('Error in POST /api/ai/insights:', err);
    res.status(500).json({ error: 'Failed to generate AI insight' });
  }
});

// Mount Vite or static build
async function startServer() {
  // Ensure unknown /api/* routes always return JSON 404 instead of falling through to SPA index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  const distPath = path.join(__dirname, 'dist');
  const distExists = fs.existsSync(path.join(distPath, 'index.html'));
  const isProduction = process.env.NODE_ENV === 'production' || (distExists && process.env.NODE_ENV !== 'development');

  if (isProduction && distExists) {
    console.log(`[ThermaShield 360] Starting in PRODUCTION mode (serving ${distPath})`);
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    console.log('[ThermaShield 360] Starting in DEVELOPMENT mode (Vite middleware)');
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Central error handler: structured 503 for unavailable data, 400 for bad coordinates, generic 500 otherwise.
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof DataUnavailableError) {
      const status = err.code === 'INVALID_COORDINATES' ? 400 : 503;
      if (err.retryAfterSec) res.setHeader('Retry-After', String(err.retryAfterSec));
      return res.status(status).json(unavailableBody(err));
    }
    console.error('[ThermaShield] Unhandled route error:', err?.message || err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  const envReport = checkServerEnv();
  if (!envReport.ok) console.warn(`[ThermaShield] Missing required env vars (features degrade to NOT AVAILABLE): ${envReport.missingRequired.join(', ')}`);
  for (const w of envReport.warnings) console.warn(`[ThermaShield] ENV WARNING: ${w}`);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ThermaShield 360 Server running at http://0.0.0.0:${PORT}`);
    console.log(`Health check: http://0.0.0.0:${PORT}/health`);
  });

  process.on('SIGTERM', () => {
    console.log('[ThermaShield 360] SIGTERM signal received: closing HTTP server');
    server.close(() => {
      console.log('[ThermaShield 360] HTTP server closed gracefully');
      process.exit(0);
    });
  });

  return server;
}

startServer();
