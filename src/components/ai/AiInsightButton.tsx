import React, { useState } from 'react';
import { Sparkles, Loader2, AlertTriangle, ChevronDown, ChevronUp, Database } from 'lucide-react';
import { useAiAdvisor } from '../../context/AiAdvisorContext.js';
import { AiInsightResponse, AiInsightSurface, AiWorkspaceRole } from '../../types/ai.js';
import { MarkdownMessage } from './MarkdownMessage.js';

interface AiInsightButtonProps {
  surface: AiInsightSurface;
  role: AiWorkspaceRole;
  lat?: number | null;
  lng?: number | null;
  locationName?: string;
  label?: string;
  className?: string;
}

export const AiInsightButton: React.FC<AiInsightButtonProps> = ({
  surface,
  role,
  lat,
  lng,
  locationName,
  label = 'AI Insight (Live + Historic)',
  className = '',
}) => {
  const { language, modelChoice } = useAiAdvisor();
  const [isLoading, setIsLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [insight, setInsight] = useState<AiInsightResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasValidCoords =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0);

  const fetchInsight = async () => {
    setIsLoading(true);
    setError(null);
    setIsExpanded(true);
    try {
      const res = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surface,
          role,
          lat: hasValidCoords ? lat : undefined,
          lng: hasValidCoords ? lng : undefined,
          locationName,
          modelChoice,
          language,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const data: AiInsightResponse = await res.json();
      setInsight(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to generate insight right now.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={`w-full max-w-full min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void fetchInsight()}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-slate-900 to-orange-700 hover:from-black hover:to-orange-600 text-white text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-60"
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          )}
          <span>{isLoading ? 'Analyzing live + historic data…' : label}</span>
        </button>

        {insight && (
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
          >
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{isExpanded ? 'Hide' : 'Show'}</span>
          </button>
        )}
      </div>

      {isExpanded && (error || insight) && (
        <div className="mt-2.5 rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/60 via-white to-amber-50/40 p-4 text-xs space-y-2.5 shadow-2xs">
          {error ? (
            <div className="flex items-start gap-2 text-red-800">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="font-medium">{error}</p>
            </div>
          ) : insight ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm leading-snug">
                  {insight.headline}
                </h4>
                <div className="flex flex-wrap items-center gap-1">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      insight.providerUsed === 'fallback'
                        ? 'bg-slate-100 text-slate-700 border-slate-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    {insight.providerUsed === 'fallback'
                      ? 'Rule-Based Fallback'
                      : `${insight.providerUsed} · ${insight.modelUsed}`}
                  </span>
                  {insight.cached && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                      Cached
                    </span>
                  )}
                </div>
              </div>

              <div className="text-slate-700 leading-relaxed">
                <MarkdownMessage content={insight.summary} />
              </div>

              {insight.recommendations.length > 0 && (
                <ul className="space-y-1 text-slate-700">
                  {insight.recommendations.map((rec, i) => (
                    <li key={i} className="flex items-start gap-2 leading-relaxed">
                      <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <MarkdownMessage content={rec} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="p-2.5 rounded-xl bg-white/80 border border-slate-200/80 text-[11px] text-slate-600">
                <span className="font-bold text-slate-800">Historical Context: </span>
                <MarkdownMessage content={insight.historicalComparison} />
              </div>

              {insight.sourcesCited.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <Database className="w-3 h-3 text-slate-400 shrink-0" />
                  {insight.sourcesCited.map((s) => (
                    <span
                      key={s}
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}

              <p className="text-[10px] text-slate-500 border-t border-slate-100 pt-1.5 leading-snug">
                {insight.disclaimer} · {insight.emergencyNote}
              </p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
