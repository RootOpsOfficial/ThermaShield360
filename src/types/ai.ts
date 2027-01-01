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
}

export interface AiInsightResponse {
  surface: AiInsightSurface;
  headline: string;
  summary: string;
  recommendations: string[];
  historicalComparison: string;
  emergencyNote: string;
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
