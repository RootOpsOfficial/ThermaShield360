export type AiModelChoice =
  | 'auto'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-flash-lite'
  | 'gemini-3.8-flash'
  | 'openrouter/free'
  | 'freellmapi';

export type AiLanguage = 'en' | 'hi' | 'mr';

export type AiWorkspaceRole =
  | 'citizen'
  | 'worker'
  | 'healthcare'
  | 'municipal'
  | 'disaster';

export type AiInsightSurface =
  | 'citizen_home'
  | 'citizen_risk'
  | 'worker_shift'
  | 'healthcare_forecast'
  | 'municipal_action'
  | 'disaster_sitrep';

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiModelCatalogEntry {
  id: AiModelChoice;
  label: string;
  provider: 'auto' | 'gemini' | 'openrouter' | 'freellmapi';
  description: string;
  available: boolean;
}

export interface AiStatusResponse {
  available: boolean;
  defaultModel: AiModelChoice;
  languages: AiLanguage[];
  providers: {
    gemini: { configured: boolean; keyCount: number; defaultModel: string; cooldownKeys: number };
    openrouter: { configured: boolean; keyCount: number; defaultModel: string; cooldownKeys: number };
    freellmapi: { configured: boolean; publicUrlValid: boolean; defaultModel: string };
    fallback: { available: true; description: string };
  };
  models: AiModelCatalogEntry[];
  note: string;
}

export interface GroundedHeatContext {
  location: {
    hasCoordinates: boolean;
    lat: number | null;
    lng: number | null;
    name: string;
    city: string | null;
    state: string | null;
    profileAvailable: boolean;
    curatedWardNote: string | null;
    builtDensityPct: number | null;
    treeCanopyPct: number | null;
    uhiOffsetDegC: number | null;
    vulnerabilityIndex: number | null;
  };
  current: {
    available: boolean;
    tempC: number | null;
    humidityPct: number | null;
    windSpeedKmh: number | null;
    solarIrradianceWm2: number | null;
    pressureHpa: number | null;
    feelsLikeC: number | null;
    wbgtC: number | null;
    utciC: number | null;
    heatIndexC: number | null;
    thermalCategory: string | null;
    riskScore: number | null;
    peakPeriod: string | null;
    observedOrValidAt: string | null;
    source: string | null;
  };
  forecast: {
    daysLoaded: number;
    maxTempNext5DaysC: number | null;
    heatwaveDaysNext5: number;
    heatwaveSummary: string;
  };
  historical: {
    climatologyAvailable: boolean;
    climatologySource: string | null;
    currentMonthNormalMaxC: number | null;
    currentMonthNormalMinC: number | null;
    annualPeakMonth: string | null;
    annualPeakMaxC: number | null;
    departureFromNormalC: number | null;
    era5RecentDate: string | null;
    era5RecentMeanTempC: number | null;
    era5Note: string;
  };
  officialWarnings: {
    sachetStatus: string;
    sachetMatchedCount: number;
    sachetHeadlines: string[];
    imdConfigured: boolean;
    imdStatusNote: string;
  };
  nearbyHealthcare: Array<{
    name: string;
    distanceKm: number | null;
    type: string;
  }>;
  roleSummary: {
    role: AiWorkspaceRole;
    summaryLine: string;
    notes: string[];
  };
  sourcesCited: string[];
  missingData: string[];
  assembledAtIso: string;
}

export interface AiProviderAttempt {
  provider: 'gemini' | 'openrouter' | 'freellmapi' | 'fallback';
  model: string;
  status: 'ok' | 'rate_limited' | 'timeout' | 'error' | 'skipped';
  httpStatus?: number;
  latencyMs: number;
  reason?: string;
}

export interface AiChatResponse {
  reply: string;
  providerUsed: 'gemini' | 'openrouter' | 'freellmapi' | 'fallback';
  modelUsed: string;
  requestedModel: AiModelChoice;
  fallbackUsed: boolean;
  language: AiLanguage;
  locationName: string;
  generatedAt: string;
  sourcesCited: string[];
  missingData: string[];
  emergencyReferral: boolean;
  disclaimer: string;
  attempts: AiProviderAttempt[];
}

export interface AiInsightStructured {
  headline: string;
  summary: string;
  recommendations: string[];
  historicalComparison: string;
  emergencyNote: string;
}

export interface AiInsightResponse extends AiInsightStructured {
  surface: AiInsightSurface;
  providerUsed: 'gemini' | 'openrouter' | 'freellmapi' | 'fallback';
  modelUsed: string;
  requestedModel: AiModelChoice;
  fallbackUsed: boolean;
  cached: boolean;
  language: AiLanguage;
  locationName: string;
  generatedAt: string;
  sourcesCited: string[];
  missingData: string[];
  disclaimer: string;
}
