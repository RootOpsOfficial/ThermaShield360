import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  X,
  Send,
  Sparkles,
  Trash2,
  GripVertical,
  Phone,
  Database,
  Loader2,
  AlertTriangle,
  Copy,
  Check,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { MarkdownMessage } from './MarkdownMessage.js';
import { useAiAdvisor } from '../../context/AiAdvisorContext.js';
import { useWorkspace } from '../../context/WorkspaceContext.js';
import { useCitizen } from '../../context/CitizenContext.js';
import { useHealthcare } from '../../context/HealthcareContext.js';
import { useMunicipal } from '../../context/MunicipalContext.js';
import { useDisaster } from '../../context/DisasterContext.js';
import {
  AiChatMessage,
  AiChatResponse,
  AiLanguage,
  AiModelChoice,
  AiWorkspaceRole,
} from '../../types/ai.js';

interface UiChatEntry extends AiChatMessage {
  id: string;
  meta?: Omit<AiChatResponse, 'reply'>;
}

const POS_STORAGE_KEY = 'ts360_advisor_fab_pos_v1';
const FAB_SIZE = 56;
const MARGIN = 12;

const QUICK_PROMPTS: Record<AiWorkspaceRole, Array<{ en: string; hi: string; mr: string }>> = {
  citizen: [
    {
      en: 'Is it safe to walk outside right now?',
      hi: 'क्या अभी बाहर टहलना सुरक्षित है?',
      mr: 'आत्ता बाहेर चालणे सुरक्षित आहे का?',
    },
    {
      en: 'Compare today to the 20-yr normal',
      hi: 'आज की तुलना 20-वर्षीय सामान्य से करें',
      mr: 'आजची तुलना 20-वर्षांच्या सामान्य तापमानाशी करा',
    },
    {
      en: 'Nearest hospital & hydration advice',
      hi: 'निकटतम अस्पताल और पानी की सलाह',
      mr: 'जवळचे रुग्णालय आणि पाण्याचा सल्ला',
    },
  ],
  worker: [
    {
      en: 'Work/rest break guide for current WBGT?',
      hi: 'वर्तमान WBGT के लिए काम/आराम सलाह?',
      mr: 'सध्याच्या WBGT साठी काम/विश्रांती सल्ला?',
    },
    {
      en: 'Signs of heat exhaustion to watch for',
      hi: 'थकान/लू के शुरुआती लक्षण क्या हैं?',
      mr: 'उष्माघाताची सुरुवातीची लक्षणे कोणती?',
    },
  ],
  healthcare: [
    {
      en: 'Heatstroke triage readiness brief',
      hi: 'हीटस्ट्रोक ट्राइएज तैयारी सारांश',
      mr: 'उष्माघात ट्रायएज तयारी सारांश',
    },
    {
      en: 'Summarize live vs historical heat stress',
      hi: 'लाइव बनाम ऐतिहासिक ताप तनाव बताएं',
      mr: 'लाइव्ह आणि ऐतिहासिक उष्णता ताणाचा सारांश द्या',
    },
  ],
  municipal: [
    {
      en: 'Which wards need priority cooling action?',
      hi: 'किन वार्डों में प्राथमिक कूलिंग चाहिए?',
      mr: 'कोणत्या प्रभागांमध्ये त्वरित कूलिंग गरजेचे आहे?',
    },
    {
      en: 'Draft a short public heat advisory',
      hi: 'संक्षिप्त जन-सलाह तैयार करें',
      mr: 'थोडक्यात नागरिक उष्णता सल्ला तयार करा',
    },
  ],
  disaster: [
    {
      en: 'Draft concise EOC SitRep summary',
      hi: 'संक्षिप्त EOC सिटरेप सारांश बनाएं',
      mr: 'संक्षिप्त EOC सिटरेप सारांश तयार करा',
    },
    {
      en: 'Check official SACHET alerts & gaps',
      hi: 'आधिकारिक SACHET चेतावनियाँ और कमियाँ बताएं',
      mr: 'अधिकृत SACHET इशारे आणि डेटा त्रुटी सांगा',
    },
  ],
};

function clampFabPosition(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(MARGIN, window.innerWidth - FAB_SIZE - MARGIN);
  const bottomReserve = window.innerWidth < 768 ? 76 : 20; // keep clear of mobile bottom nav bar
  const maxY = Math.max(MARGIN, window.innerHeight - FAB_SIZE - bottomReserve);
  return {
    x: Math.min(maxX, Math.max(MARGIN, x)),
    y: Math.min(maxY, Math.max(MARGIN, y)),
  };
}

function getDefaultFabPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  const bottomReserve = window.innerWidth < 768 ? 82 : 24;
  return clampFabPosition(window.innerWidth - FAB_SIZE - 18, window.innerHeight - FAB_SIZE - bottomReserve);
}

export const HeatAdvisorWidget: React.FC = () => {
  const { isOpen, setIsOpen, language, setLanguage, modelChoice, setModelChoice, status } = useAiAdvisor();
  const { workspace } = useWorkspace();
  const { location: citizenLoc } = useCitizen();
  const { currentLocation: hcLoc } = useHealthcare();
  const { selectedWard: muniWard } = useMunicipal();
  const { selectedArea: eocArea, selectedRegion: eocRegion } = useDisaster();

  const role: AiWorkspaceRole =
    workspace === 'worker'
      ? 'worker'
      : workspace === 'healthcare'
      ? 'healthcare'
      : workspace === 'municipal'
      ? 'municipal'
      : workspace === 'disaster'
      ? 'disaster'
      : 'citizen';

  // Derive active grounded coordinates from the current role workspace (never silently invent Pune)
  let activeLat: number | undefined;
  let activeLng: number | undefined;
  let activeLocName: string | undefined;

  if (role === 'healthcare') {
    if (Number.isFinite(hcLoc?.lat) && Number.isFinite(hcLoc?.lng) && !(hcLoc.lat === 0 && hcLoc.lng === 0)) {
      activeLat = hcLoc.lat;
      activeLng = hcLoc.lng;
      activeLocName = hcLoc.name;
    }
  } else if (role === 'municipal') {
    if (muniWard?.center && Number.isFinite(muniWard.center[0]) && Number.isFinite(muniWard.center[1])) {
      activeLat = muniWard.center[0];
      activeLng = muniWard.center[1];
      activeLocName = muniWard.name;
    }
  } else if (role === 'disaster') {
    const c = eocArea?.geoCenter ?? eocRegion?.center;
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng) && !(c.lat === 0 && c.lng === 0)) {
      activeLat = c.lat;
      activeLng = c.lng;
      activeLocName = eocArea?.name ?? eocRegion?.name;
    }
  } else if (
    Number.isFinite(citizenLoc?.lat) &&
    Number.isFinite(citizenLoc?.lng) &&
    !(citizenLoc.lat === 0 && citizenLoc.lng === 0)
  ) {
    activeLat = citizenLoc.lat;
    activeLng = citizenLoc.lng;
    activeLocName = citizenLoc.ward?.name;
  }

  // Draggable / movable FAB state (clamped within viewport, persisted in sessionStorage only)
  const [fabPos, setFabPos] = useState<{ x: number; y: number }>(() => {
    try {
      const saved = sessionStorage.getItem(POS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampFabPosition(parsed.x, parsed.y);
        }
      }
    } catch {
      // ignore storage errors
    }
    return getDefaultFabPosition();
  });

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startY: 0, origX: 0, origY: 0, lastX: 0, lastY: 0, moved: false });

  useEffect(() => {
    const onResize = () => setFabPos((prev) => clampFabPosition(prev.x, prev.y));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setIsOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: fabPos.x,
      origY: fabPos.y,
      lastX: fabPos.x,
      lastY: fabPos.y,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore unsupported capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 6) {
      dragRef.current.moved = true;
    }
    if (dragRef.current.moved) {
      const next = clampFabPosition(dragRef.current.origX + dx, dragRef.current.origY + dy);
      dragRef.current.lastX = next.x;
      dragRef.current.lastY = next.y;
      setFabPos(next);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const didMove = dragRef.current.moved;
    const finalPos = { x: dragRef.current.lastX, y: dragRef.current.lastY };
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (didMove) {
      try {
        sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore
      }
    } else {
      setIsOpen(!isOpen);
    }
  };

  // Ephemeral chat state (never stored in DB or localStorage)
  const [messages, setMessages] = useState<UiChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || isSending) return;

    const userEntry: UiChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userEntry];
    setMessages(nextHistory);
    if (!textOverride) setInput('');
    setIsSending(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          lat: activeLat,
          lng: activeLng,
          locationName: activeLocName,
          role,
          modelChoice,
          language,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const data: AiChatResponse = await res.json();
      const { reply, ...meta } = data;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: reply,
          meta,
        },
      ]);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach AI Heat Advisor.');
    } finally {
      setIsSending(false);
    }
  };

  const models = status?.models ?? [
    { id: 'auto' as AiModelChoice, label: 'Auto Failover (Recommended)', provider: 'auto' as const, description: '', available: true },
    { id: 'gemini-3.5-flash-lite' as AiModelChoice, label: 'Gemini 3.5 Flash-Lite', provider: 'gemini' as const, description: '', available: false },
    { id: 'gemini-3.1-flash-lite' as AiModelChoice, label: 'Gemini 3.1 Flash-Lite', provider: 'gemini' as const, description: '', available: false },
    { id: 'gemini-3.8-flash' as AiModelChoice, label: 'Gemini 3.8 Flash', provider: 'gemini' as const, description: '', available: false },
    { id: 'openrouter/free' as AiModelChoice, label: 'OpenRouter Free Pool', provider: 'openrouter' as const, description: '', available: false },
    { id: 'freellmapi' as AiModelChoice, label: 'FreeLLMAPI Gateway', provider: 'freellmapi' as const, description: '', available: false },
  ];

  const langOptions: Array<{ id: AiLanguage; label: string }> = [
    { id: 'en', label: 'EN' },
    { id: 'hi', label: 'हिं' },
    { id: 'mr', label: 'मरा' },
  ];

  return (
    <>
      {/* Draggable Floating Action Button */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen(!isOpen);
          }
        }}
        style={{
          position: 'fixed',
          left: `${fabPos.x}px`,
          top: `${fabPos.y}px`,
          width: `${FAB_SIZE}px`,
          height: `${FAB_SIZE}px`,
          touchAction: 'none',
        }}
        aria-label={isOpen ? 'Close AI Heat Advisor' : 'Open or drag AI Heat Advisor'}
        title="Click to open Heat Advisor • Drag to move anywhere on screen"
        data-testid="ai-advisor-fab"
        className="z-50 rounded-full bg-gradient-to-tr from-slate-900 via-orange-700 to-amber-500 text-white shadow-xl shadow-orange-900/30 border border-white/25 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-grab active:cursor-grabbing select-none"
      >
        {isOpen ? (
          <X className="w-6 h-6 pointer-events-none" />
        ) : (
          <div className="relative pointer-events-none flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
            <Sparkles className="w-3 h-3 text-amber-200 absolute -top-2 -right-2" />
            <span
              className={`w-2.5 h-2.5 rounded-full border border-white absolute -bottom-2 -right-2 ${
                status?.available ? 'bg-emerald-400' : 'bg-amber-300'
              }`}
            />
          </div>
        )}
      </button>

      {/* Responsive Chat Drawer (Full-width safe on 360px mobile, expandable on desktop) */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ThermaShield 360 AI Heat Advisor"
          data-testid="ai-advisor-panel"
          className={`fixed z-50 right-2 left-2 sm:left-auto sm:right-5 bottom-[72px] md:bottom-20 w-auto ${
            isExpanded ? 'sm:w-[560px] max-h-[85vh] sm:h-[680px]' : 'sm:w-[420px] max-h-[75vh] sm:h-[580px]'
          } bg-white rounded-3xl shadow-2xl border border-black/10 flex flex-col overflow-hidden transition-[width,height] duration-150 animate-in fade-in zoom-in-95`}
        >
          {/* Header */}
          <div className="p-3.5 bg-gradient-to-r from-slate-900 via-slate-900 to-orange-900 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-orange-500/20 border border-orange-400/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-extrabold text-sm truncate">AI Heat Advisor</h3>
                  <GripVertical className="w-3 h-3 text-white/40 hidden sm:inline" />
                </div>
                <p className="text-[10px] text-white/70 truncate">
                  {activeLocName || 'General Safety Mode'} · {role.toUpperCase()}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                aria-label={isExpanded ? 'Compact chat panel' : 'Expand chat panel'}
                title={isExpanded ? 'Compact view' : 'Expand view'}
                className="hidden sm:inline-flex p-1.5 rounded-lg hover:bg-white/15 text-white/80 cursor-pointer"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  aria-label="Clear conversation"
                  title="Clear chat"
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close AI Heat Advisor"
                className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Model Selector + Language Bar */}
          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0">
            <select
              value={modelChoice}
              onChange={(e) => setModelChoice(e.target.value as AiModelChoice)}
              aria-label="Select AI model or failover mode"
              className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-orange-500"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.id !== 'auto' && !m.available ? ' (Fallback active)' : ''}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 shrink-0" role="group" aria-label="Language">
              {langOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLanguage(opt.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                    language === opt.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Provider Status Notice */}
          {status && !status.available && (
            <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[10px] text-amber-900 font-medium shrink-0">
              No external AI key on backend yet — answering with live grounded rule-based fallback.
            </div>
          )}

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs bg-white">
            {messages.length === 0 ? (
              <div className="space-y-3 py-2">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-700 leading-relaxed text-[11px]">
                  Ask anything about current heat stress (WBGT/UTCI/HI), 16-day forecast, 20-year NASA POWER normal vs today, NDMA SACHET alerts, nearest hospitals, or shift safety. Answers are strictly grounded in live backend telemetry — never fabricated.
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    Quick Questions
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_PROMPTS[role].map((qp, idx) => {
                      const txt = qp[language];
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void sendMessage(txt)}
                          className="text-left px-2.5 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-950 border border-orange-200 text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          {txt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-slate-900 text-white rounded-br-sm whitespace-pre-wrap break-words'
                        : 'bg-slate-50 border border-slate-200/80 text-slate-800 rounded-bl-sm shadow-2xs'
                    }`}
                  >
                    {m.role === 'user' ? m.content : <MarkdownMessage content={m.content} />}
                  </div>
                  {m.meta && (
                    <div className="mt-1 max-w-[94%] space-y-1.5 px-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                            m.meta.providerUsed === 'fallback'
                              ? 'bg-slate-100 text-slate-600 border-slate-300'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {m.meta.providerUsed === 'fallback'
                            ? 'Rule-Based Fallback'
                            : `${m.meta.providerUsed} · ${m.meta.modelUsed}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(m.id, m.content)}
                          aria-label="Copy response"
                          title="Copy response"
                          className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer transition-colors"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check className="w-2.5 h-2.5 text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-2.5 h-2.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        {m.meta.sourcesCited.slice(0, 3).map((src) => (
                          <span
                            key={src}
                            className="inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200"
                          >
                            <Database className="w-2.5 h-2.5" />
                            {src.split('(')[0].trim()}
                          </span>
                        ))}
                      </div>
                      {m.meta.emergencyReferral && (
                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                          <Phone className="w-3 h-3 shrink-0" />
                          <a href="tel:108" className="underline">Call 108 Ambulance</a>
                          <span>·</span>
                          <a href="tel:112" className="underline">Call 112 Emergency</a>
                        </div>
                      )}
                      {idx === messages.length - 1 && !isSending && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {QUICK_PROMPTS[role].map((qp, qIdx) => {
                            const txt = qp[language];
                            if (messages.some((prev) => prev.role === 'user' && prev.content === txt)) return null;
                            return (
                              <button
                                key={qIdx}
                                type="button"
                                onClick={() => void sendMessage(txt)}
                                className="text-left px-2 py-1 rounded-lg bg-orange-50/90 hover:bg-orange-100 text-orange-950 border border-orange-200/80 text-[10px] font-semibold transition-colors cursor-pointer"
                              >
                                {txt}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <p className="text-[9px] text-slate-400 leading-snug">{m.meta.disclaimer}</p>
                    </div>
                  )}
                </div>
              ))
            )}

            {isSending && (
              <div className="flex items-center gap-2 text-slate-500 text-[11px] px-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                <span>Grounding with live + historical data…</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Input Area */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              placeholder={
                language === 'hi'
                  ? 'गर्मी, जोखिम या इतिहास के बारे में पूछें…'
                  : language === 'mr'
                  ? 'उष्णता, धोका किंवा इतिहासाबद्दल विचारा…'
                  : 'Ask about heat risk, history, or safety…'
              }
              aria-label="Ask AI Heat Advisor"
              className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-xl bg-slate-900 hover:bg-black text-white disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
