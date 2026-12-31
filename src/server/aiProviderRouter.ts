import { GoogleGenAI } from '@google/genai';
import {
  AiChatMessage,
  AiChatResponse,
  AiInsightResponse,
  AiInsightStructured,
  AiInsightSurface,
  AiLanguage,
  AiModelCatalogEntry,
  AiModelChoice,
  AiProviderAttempt,
  AiStatusResponse,
  GroundedHeatContext,
} from './aiTypes.js';
import {
  buildDeterministicChatFallback,
  buildDeterministicInsightFallback,
  buildEmergencyNote,
  detectEmergencySymptom,
} from './aiFallbackBuilder.js';

export const AI_DISCLAIMER =
  'AI-generated guidance grounded in ThermaShield 360 telemetry — not an official IMD warning or medical diagnosis.';

const DEFAULT_TIMEOUT_MS = 12_000;
const KEY_COOLDOWN_MS = 60_000;
const INSIGHT_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_INSIGHT_CACHE = 200;

const VALID_GEMINI_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
]);

const cooldownUntil = new Map<string, number>();
const insightCache = new Map<string, { ts: number; value: AiInsightResponse }>();

function parseKeyPool(multiVar?: string, singleVar?: string): string[] {
  const raw = [multiVar || '', singleVar || ''].join(',');
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function getKeySlotId(provider: string, index: number): string {
  return `${provider}:${index}`;
}

function isKeyOnCooldown(slotId: string, nowMs = Date.now()): boolean {
  const until = cooldownUntil.get(slotId) ?? 0;
  return nowMs < until;
}

function markKeyCooldown(slotId: string, ms = KEY_COOLDOWN_MS): void {
  cooldownUntil.set(slotId, Date.now() + ms);
}

export function clearAiRouterStateForTests(): void {
  cooldownUntil.clear();
  insightCache.clear();
}

export function isValidPublicGatewayUrl(urlStr: string | undefined): boolean {
  if (!urlStr || !urlStr.trim()) return false;
  try {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block localhost / loopback / private cloud metadata ranges from Railway cloud egress
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getAiConfigStatus(): AiStatusResponse {
  const geminiKeys = parseKeyPool(process.env.GEMINI_API_KEYS, process.env.GEMINI_API_KEY);
  const openrouterKeys = parseKeyPool(process.env.OPENROUTER_API_KEYS, process.env.OPENROUTER_API_KEY);
  const freeLlmUrl = process.env.FREELLMAPI_BASE_URL?.trim();
  const freeLlmPublic = isValidPublicGatewayUrl(freeLlmUrl);

  const geminiDefault = process.env.GEMINI_DEFAULT_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const openrouterDefault = process.env.OPENROUTER_DEFAULT_MODEL?.trim() || 'openrouter/free';
  const freeLlmDefault = process.env.FREELLMAPI_DEFAULT_MODEL?.trim() || 'default';

  const now = Date.now();
  const geminiCooldown = geminiKeys.filter((_, i) => isKeyOnCooldown(getKeySlotId('gemini', i), now)).length;
  const openrouterCooldown = openrouterKeys.filter((_, i) => isKeyOnCooldown(getKeySlotId('openrouter', i), now)).length;

  const hasAnyExternal = geminiKeys.length > 0 || openrouterKeys.length > 0 || freeLlmPublic;

  const models: AiModelCatalogEntry[] = [
    {
      id: 'auto',
      label: 'Auto Failover (Recommended)',
      provider: 'auto',
      description: 'Tries Gemini key pool → OpenRouter Free → FreeLLMAPI → Rule-based fallback.',
      available: true,
    },
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash-Lite',
      provider: 'gemini',
      description: 'Fastest low-cost Google AI Studio model.',
      available: geminiKeys.length > 0,
    },
    {
      id: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash-Lite',
      provider: 'gemini',
      description: 'Ultra-lightweight high-frequency Gemini model.',
      available: geminiKeys.length > 0,
    },
    {
      id: 'gemini-3.8-flash',
      label: 'Gemini 3.8 Flash',
      provider: 'gemini',
      description: 'Higher-reasoning balanced Gemini model.',
      available: geminiKeys.length > 0,
    },
    {
      id: 'openrouter/free',
      label: 'OpenRouter Free Pool',
      provider: 'openrouter',
      description: 'Free tier fallback router across configured OpenRouter keys.',
      available: openrouterKeys.length > 0,
    },
    {
      id: 'freellmapi',
      label: 'FreeLLMAPI Gateway',
      provider: 'freellmapi',
      description: 'Optional public OpenAI-compatible gateway.',
      available: freeLlmPublic,
    },
  ];

  return {
    available: hasAnyExternal,
    defaultModel: 'auto',
    languages: ['en', 'hi', 'mr'],
    providers: {
      gemini: {
        configured: geminiKeys.length > 0,
        keyCount: geminiKeys.length,
        defaultModel: geminiDefault,
        cooldownKeys: geminiCooldown,
      },
      openrouter: {
        configured: openrouterKeys.length > 0,
        keyCount: openrouterKeys.length,
        defaultModel: openrouterDefault,
        cooldownKeys: openrouterCooldown,
      },
      freellmapi: {
        configured: Boolean(freeLlmUrl),
        publicUrlValid: freeLlmPublic,
        defaultModel: freeLlmDefault,
      },
      fallback: {
        available: true,
        description: 'Deterministic grounded summaries always available when external AI providers are down or unconfigured.',
      },
    },
    models,
    note: hasAnyExternal
      ? 'External AI keys configured server-side; keys are never sent to the browser.'
      : 'No external AI keys configured yet — responses use deterministic grounded fallback until GEMINI_API_KEYS or OPENROUTER_API_KEYS are added to Railway.',
  };
}

function getLanguageInstruction(lang: AiLanguage): string {
  if (lang === 'hi') return 'Reply strictly in clear, natural Hindi (Devanagari script).';
  if (lang === 'mr') return 'Reply strictly in clear, natural Marathi (Devanagari script).';
  return 'Reply in concise, clear English.';
}

function buildSystemPrompt(ctx: GroundedHeatContext, lang: AiLanguage, mode: 'chat' | 'insight'): string {
  const base = [
    'You are the ThermaShield 360 Heat Safety & Climate Intelligence Advisor.',
    getLanguageInstruction(lang),
    'STRICT GROUNDING RULES:',
    '1. Use ONLY the verified JSON telemetry provided below. Never invent temperatures, humidity, WBGT, UTCI, Heat Index, hospital beds, mortality figures, populations, or official warnings.',
    '2. If a value is null or listed in missingData, explicitly say it is unavailable.',
    '3. Distinguish model-derived values (Open-Meteo, NASA POWER 2001–2020 MERRA-2, ERA5 T-7d Open-Meteo archive proxy) from official warnings (NDMA SACHET CAP v1.2, IMD). NEVER claim a model output is an official IMD declaration.',
    '4. Curated ward attributes (builtDensity, treeCanopy, UHI, vulnerabilityIndex) are curated estimates, NOT live ground sensors.',
    '5. Never provide medical diagnosis. For heatstroke symptoms (confusion, dizziness, fainting, vomiting, collapse), instruct immediate cooling and calling 108 or 112.',
    mode === 'chat'
      ? 'Keep replies concise, structured with short bullets, under 220 words, actionable for the active user role.'
      : 'Respond ONLY with valid JSON matching keys: headline (string), summary (string), recommendations (string[] of 3 short items), historicalComparison (string), emergencyNote (string). No markdown fences.',
    'VERIFIED_CONTEXT_JSON:',
    JSON.stringify(ctx),
  ];
  return base.join('\n');
}

function getTimeoutMs(): number {
  const envVal = parseInt(process.env.AI_REQUEST_TIMEOUT_MS || '', 10);
  return Number.isFinite(envVal) && envVal >= 2000 && envVal <= 30000 ? envVal : DEFAULT_TIMEOUT_MS;
}

export interface RouterDeps {
  callGemini?: (args: { apiKey: string; model: string; systemInstruction: string; prompt: string; timeoutMs: number }) => Promise<string>;
  fetchImpl?: typeof fetch;
}

async function defaultCallGemini(args: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  timeoutMs: number;
}): Promise<string> {
  const client = new GoogleGenAI({ apiKey: args.apiKey });
  const run = client.interactions.create({
    model: args.model,
    input: args.prompt,
    system_instruction: args.systemInstruction,
    store: false,
  } as any);

  const timeoutPromise = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error(`Gemini timeout after ${args.timeoutMs}ms`)), args.timeoutMs);
    (t as any)?.unref?.();
  });

  const interaction: any = await Promise.race([run, timeoutPromise]);
  const text = interaction?.output_text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Empty output_text from Gemini Interactions API');
  }
  return text.trim();
}

async function callOpenAiCompatible(args: {
  url: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  messages: AiChatMessage[];
  timeoutMs: number;
  extraHeaders?: Record<string, string>;
  fetchImpl: typeof fetch;
}): Promise<{ text: string; httpStatus: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(args.extraHeaders || {}),
    };
    if (args.apiKey) headers.Authorization = `Bearer ${args.apiKey}`;

    const res = await args.fetchImpl(args.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: args.model,
        messages: [
          { role: 'system', content: args.systemInstruction },
          ...args.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: 0.2,
        max_tokens: 550,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err: any = new Error(`HTTP ${res.status}`);
      err.httpStatus = res.status;
      err.retryAfter = res.headers.get('retry-after');
      throw err;
    }
    const json: any = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('Empty message content from OpenAI-compatible gateway');
    }
    return { text: content.trim(), httpStatus: res.status };
  } finally {
    clearTimeout(timer);
  }
}

function classifyProviderError(err: any): { status: AiProviderAttempt['status']; httpStatus?: number; reason: string } {
  const msg = String(err?.message || err || 'Unknown error');
  const httpStatus =
    typeof err?.httpStatus === 'number'
      ? err.httpStatus
      : typeof err?.status === 'number'
      ? err.status
      : /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg)
      ? 429
      : undefined;

  if (httpStatus === 429 || /\b429\b|RESOURCE_EXHAUSTED|rate.?limit/i.test(msg)) {
    return { status: 'rate_limited', httpStatus: 429, reason: 'Rate limit / quota reached' };
  }
  if (err?.name === 'AbortError' || /timeout|timed out/i.test(msg)) {
    return { status: 'timeout', httpStatus, reason: 'Request timed out' };
  }
  return { status: 'error', httpStatus, reason: msg.slice(0, 120) };
}

function buildProviderOrder(requestedModel: AiModelChoice): Array<'gemini' | 'openrouter' | 'freellmapi'> {
  if (requestedModel === 'openrouter/free') return ['openrouter', 'gemini', 'freellmapi'];
  if (requestedModel === 'freellmapi') return ['freellmapi', 'gemini', 'openrouter'];
  return ['gemini', 'openrouter', 'freellmapi'];
}

function resolveGeminiModel(requestedModel: AiModelChoice): string {
  if (VALID_GEMINI_MODELS.has(requestedModel)) return requestedModel;
  const envDefault = process.env.GEMINI_DEFAULT_MODEL?.trim();
  if (envDefault && !/gemini-(1\.5|2\.0|2\.5)/i.test(envDefault)) return envDefault;
  return 'gemini-3.5-flash-lite';
}

async function runFailover(args: {
  requestedModel: AiModelChoice;
  systemInstruction: string;
  messages: AiChatMessage[];
  deps?: RouterDeps;
}): Promise<{
  text: string | null;
  providerUsed: 'gemini' | 'openrouter' | 'freellmapi' | 'fallback';
  modelUsed: string;
  attempts: AiProviderAttempt[];
}> {
  const attempts: AiProviderAttempt[] = [];
  const timeoutMs = getTimeoutMs();
  const callGemini = args.deps?.callGemini ?? defaultCallGemini;
  const fetchImpl = args.deps?.fetchImpl ?? fetch;

  const geminiKeys = parseKeyPool(process.env.GEMINI_API_KEYS, process.env.GEMINI_API_KEY);
  const openrouterKeys = parseKeyPool(process.env.OPENROUTER_API_KEYS, process.env.OPENROUTER_API_KEY);
  const freeLlmUrl = process.env.FREELLMAPI_BASE_URL?.trim();
  const freeLlmKey = process.env.FREELLMAPI_API_KEY?.trim() || undefined;
  const freeLlmPublic = isValidPublicGatewayUrl(freeLlmUrl);

  const geminiModel = resolveGeminiModel(args.requestedModel);
  const openrouterModel = process.env.OPENROUTER_DEFAULT_MODEL?.trim() || 'openrouter/free';
  const freeLlmModel = process.env.FREELLMAPI_DEFAULT_MODEL?.trim() || 'default';

  const conversationPrompt =
    args.messages.length === 1
      ? args.messages[0].content
      : args.messages.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n');

  for (const provider of buildProviderOrder(args.requestedModel)) {
    if (provider === 'gemini') {
      if (geminiKeys.length === 0) continue;
      for (let i = 0; i < geminiKeys.length; i++) {
        const slotId = getKeySlotId('gemini', i);
        if (isKeyOnCooldown(slotId)) {
          attempts.push({ provider: 'gemini', model: geminiModel, status: 'skipped', latencyMs: 0, reason: `Key #${i + 1} cooling down` });
          continue;
        }
        const t0 = Date.now();
        try {
          const text = await callGemini({
            apiKey: geminiKeys[i],
            model: geminiModel,
            systemInstruction: args.systemInstruction,
            prompt: conversationPrompt,
            timeoutMs,
          });
          attempts.push({ provider: 'gemini', model: geminiModel, status: 'ok', httpStatus: 200, latencyMs: Date.now() - t0 });
          return { text, providerUsed: 'gemini', modelUsed: geminiModel, attempts };
        } catch (err: any) {
          const info = classifyProviderError(err);
          if (info.status === 'rate_limited') markKeyCooldown(slotId);
          attempts.push({ provider: 'gemini', model: geminiModel, status: info.status, httpStatus: info.httpStatus, latencyMs: Date.now() - t0, reason: info.reason });
        }
      }
    } else if (provider === 'openrouter') {
      if (openrouterKeys.length === 0) continue;
      for (let i = 0; i < openrouterKeys.length; i++) {
        const slotId = getKeySlotId('openrouter', i);
        if (isKeyOnCooldown(slotId)) {
          attempts.push({ provider: 'openrouter', model: openrouterModel, status: 'skipped', latencyMs: 0, reason: `Key #${i + 1} cooling down` });
          continue;
        }
        const t0 = Date.now();
        try {
          const result = await callOpenAiCompatible({
            url: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: openrouterKeys[i],
            model: openrouterModel,
            systemInstruction: args.systemInstruction,
            messages: args.messages,
            timeoutMs,
            extraHeaders: {
              'HTTP-Referer': 'https://thermashield360.rootopsofficial.workers.dev',
              'X-Title': 'ThermaShield 360',
            },
            fetchImpl,
          });
          attempts.push({ provider: 'openrouter', model: openrouterModel, status: 'ok', httpStatus: result.httpStatus, latencyMs: Date.now() - t0 });
          return { text: result.text, providerUsed: 'openrouter', modelUsed: openrouterModel, attempts };
        } catch (err: any) {
          const info = classifyProviderError(err);
          if (info.status === 'rate_limited') {
            const retrySec = parseInt(String(err?.retryAfter || ''), 10);
            markKeyCooldown(slotId, Number.isFinite(retrySec) && retrySec > 0 ? Math.min(retrySec * 1000, 300_000) : KEY_COOLDOWN_MS);
          }
          attempts.push({ provider: 'openrouter', model: openrouterModel, status: info.status, httpStatus: info.httpStatus, latencyMs: Date.now() - t0, reason: info.reason });
        }
      }
    } else if (provider === 'freellmapi') {
      if (!freeLlmUrl || !freeLlmPublic) {
        if (freeLlmUrl && !freeLlmPublic) {
          attempts.push({ provider: 'freellmapi', model: freeLlmModel, status: 'skipped', latencyMs: 0, reason: 'Local/private gateway URL skipped in cloud runtime' });
        }
        continue;
      }
      const endpoint = freeLlmUrl.replace(/\/+$/, '').endsWith('/chat/completions')
        ? freeLlmUrl.replace(/\/+$/, '')
        : `${freeLlmUrl.replace(/\/+$/, '')}/v1/chat/completions`;
      const t0 = Date.now();
      try {
        const result = await callOpenAiCompatible({
          url: endpoint,
          apiKey: freeLlmKey,
          model: freeLlmModel,
          systemInstruction: args.systemInstruction,
          messages: args.messages,
          timeoutMs,
          fetchImpl,
        });
        attempts.push({ provider: 'freellmapi', model: freeLlmModel, status: 'ok', httpStatus: result.httpStatus, latencyMs: Date.now() - t0 });
        return { text: result.text, providerUsed: 'freellmapi', modelUsed: freeLlmModel, attempts };
      } catch (err: any) {
        const info = classifyProviderError(err);
        attempts.push({ provider: 'freellmapi', model: freeLlmModel, status: info.status, httpStatus: info.httpStatus, latencyMs: Date.now() - t0, reason: info.reason });
      }
    }
  }

  return { text: null, providerUsed: 'fallback', modelUsed: 'rule-based-grounded', attempts };
}

export async function runAiChat(args: {
  message: string;
  history: AiChatMessage[];
  context: GroundedHeatContext;
  requestedModel: AiModelChoice;
  language: AiLanguage;
  deps?: RouterDeps;
}): Promise<AiChatResponse> {
  const cleanMsg = args.message.trim();
  const cleanHistory = args.history
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1200) }));
  const messages: AiChatMessage[] = [...cleanHistory, { role: 'user', content: cleanMsg }];

  const systemInstruction = buildSystemPrompt(args.context, args.language, 'chat');
  const outcome = await runFailover({
    requestedModel: args.requestedModel,
    systemInstruction,
    messages,
    deps: args.deps,
  });

  const usedFallback = outcome.text === null || outcome.providerUsed === 'fallback';
  const reply = usedFallback
    ? buildDeterministicChatFallback(cleanMsg, args.context, args.language)
    : outcome.text!;
  const emergencyReferral = detectEmergencySymptom(cleanMsg);

  return {
    reply,
    providerUsed: outcome.providerUsed,
    modelUsed: outcome.modelUsed,
    requestedModel: args.requestedModel,
    fallbackUsed:
      usedFallback ||
      (args.requestedModel !== 'auto' &&
        ((args.requestedModel === 'openrouter/free' && outcome.providerUsed !== 'openrouter') ||
          (args.requestedModel === 'freellmapi' && outcome.providerUsed !== 'freellmapi') ||
          (VALID_GEMINI_MODELS.has(args.requestedModel) && outcome.modelUsed !== args.requestedModel))),
    language: args.language,
    locationName: args.context.location.name,
    generatedAt: new Date().toISOString(),
    sourcesCited: args.context.sourcesCited,
    missingData: args.context.missingData,
    emergencyReferral,
    disclaimer: AI_DISCLAIMER,
    attempts: outcome.attempts,
  };
}

function tryParseStructuredInsight(raw: string, fallback: AiInsightStructured, lang: AiLanguage): AiInsightStructured {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    const obj = JSON.parse(stripped);
    if (obj && typeof obj.headline === 'string' && typeof obj.summary === 'string') {
      const recs = Array.isArray(obj.recommendations)
        ? obj.recommendations.filter((r: unknown): r is string => typeof r === 'string' && Boolean(r.trim())).slice(0, 4)
        : fallback.recommendations;
      return {
        headline: obj.headline.trim().slice(0, 140),
        summary: obj.summary.trim().slice(0, 600),
        recommendations: recs.length > 0 ? recs : fallback.recommendations,
        historicalComparison:
          typeof obj.historicalComparison === 'string' && obj.historicalComparison.trim()
            ? obj.historicalComparison.trim().slice(0, 320)
            : fallback.historicalComparison,
        emergencyNote:
          typeof obj.emergencyNote === 'string' && obj.emergencyNote.trim()
            ? obj.emergencyNote.trim().slice(0, 260)
            : buildEmergencyNote(lang),
      };
    }
  } catch {
    // Non-JSON reply — wrap cleanly without crashing
  }
  return {
    ...fallback,
    summary: raw.trim().slice(0, 600),
  };
}

export async function runAiInsight(args: {
  surface: AiInsightSurface;
  context: GroundedHeatContext;
  requestedModel: AiModelChoice;
  language: AiLanguage;
  deps?: RouterDeps;
}): Promise<AiInsightResponse> {
  const coordKey = args.context.location.hasCoordinates
    ? `${args.context.location.lat!.toFixed(2)}:${args.context.location.lng!.toFixed(2)}`
    : 'nocoords';
  const cacheKey = `${args.surface}:${args.context.roleSummary.role}:${coordKey}:${args.language}:${args.requestedModel}`;

  const hit = insightCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < INSIGHT_CACHE_TTL_MS && !args.deps) {
    return { ...hit.value, cached: true };
  }

  const fallback = buildDeterministicInsightFallback(args.surface, args.context, args.language);
  const systemInstruction = buildSystemPrompt(args.context, args.language, 'insight');
  const prompt = `Generate a grounded insight JSON object for workspace surface "${args.surface}" (role: "${args.context.roleSummary.role}") for location "${args.context.location.name}". Include live vs NASA POWER 20-yr normal / ERA5 T-7d comparison when available.`;

  const outcome = await runFailover({
    requestedModel: args.requestedModel,
    systemInstruction,
    messages: [{ role: 'user', content: prompt }],
    deps: args.deps,
  });

  const usedFallback = outcome.text === null || outcome.providerUsed === 'fallback';
  const structured = usedFallback
    ? fallback
    : tryParseStructuredInsight(outcome.text!, fallback, args.language);

  const response: AiInsightResponse = {
    surface: args.surface,
    ...structured,
    providerUsed: outcome.providerUsed,
    modelUsed: outcome.modelUsed,
    requestedModel: args.requestedModel,
    fallbackUsed: usedFallback,
    cached: false,
    language: args.language,
    locationName: args.context.location.name,
    generatedAt: new Date().toISOString(),
    sourcesCited: args.context.sourcesCited,
    missingData: args.context.missingData,
    disclaimer: AI_DISCLAIMER,
  };

  if (!args.deps) {
    if (insightCache.size >= MAX_INSIGHT_CACHE) {
      const oldest = insightCache.keys().next().value;
      if (oldest !== undefined) insightCache.delete(oldest);
    }
    insightCache.set(cacheKey, { ts: Date.now(), value: response });
  }
  return response;
}
