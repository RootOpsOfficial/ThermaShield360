import React, { useEffect, useState } from 'react';
import { useHealthcare } from '../../context/HealthcareContext.js';
import { fetchOfficialSachetAlerts, type OfficialSachetResponse } from '../../lib/api.js';
import {
  Bell,
  AlertTriangle,
  Clock,
  MapPin,
  ShieldAlert,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

function formatIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  })} IST`;
}

export const HealthAlertsPage: React.FC = () => {
  const { summary, isLoading, apiError, setActiveHealthcarePage } = useHealthcare();
  const [sachet, setSachet] = useState<OfficialSachetResponse | null>(null);
  const [sachetLoading, setSachetLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setSachetLoading(true);
    fetchOfficialSachetAlerts({ heatOnly: false }, controller.signal).then((res) => {
      if (cancelled || controller.signal.aborted) return;
      setSachet(res);
      setSachetLoading(false);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  if (isLoading) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-800">Loading health alerts...</p>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <AlertTriangle className="w-6 h-6 text-amber-500" />
        <p className="text-sm font-bold text-slate-900">Health alerts unavailable</p>
        <p className="text-xs text-slate-500 max-w-md">
          {apiError || 'Select a monitoring location to view clinical heat alerts and directives.'}
        </p>
      </div>
    );
  }

  const activeAlert = summary.activeAlert;

  // Previously a hardcoded list of invented past advisories. No validated healthcare incident-log source exists.
  const alertHistory: Array<{ id: string; title: string; severity: string; what: string; where: string; when: string; why: string; action: string; status: string; issued: string }> = [];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
              OPERATIONAL CLINICAL ADVISORIES
            </span>
            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
              {activeAlert ? '1 ACTIVE ALERT' : 'NO ACTIVE ALERT'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Health Alerts & Directives
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
            Operational alerts issued to hospital emergency departments, ambulance triage networks, and municipal health outposts.
          </p>
        </div>

        <button
          onClick={() => setActiveHealthcarePage('facility-readiness')}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition-all shrink-0 self-start sm:self-center"
        >
          <span>Verify Protocol Compliance</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active Operational Alert Card */}
      {activeAlert && (
        <div className="bg-gradient-to-br from-rose-50/80 via-white to-white rounded-3xl p-6 border-2 border-rose-300 shadow-md">
          <div className="flex items-center justify-between pb-3 border-b border-rose-200 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-600 text-white shadow-xs">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-rose-700">
                  CRITICAL OPERATIONAL DIRECTIVE
                </span>
                <h3 className="text-lg font-black text-slate-900 leading-tight">
                  {activeAlert.title}
                </h3>
              </div>
            </div>

            <span className="flex items-center gap-1.5 text-xs font-black text-rose-700 bg-rose-100 px-3 py-1 rounded-full border border-rose-200">
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span>
              ACTIVE DIRECTIVE
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-white/90 border border-rose-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  WHAT:
                </span>
                <p className="font-bold text-slate-900 mt-0.5">{activeAlert.what}</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/90 border border-rose-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  WHERE:
                </span>
                <p className="font-bold text-slate-900 mt-0.5">{activeAlert.where}</p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-white/90 border border-rose-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  WHEN:
                </span>
                <p className="font-bold text-slate-900 mt-0.5">{activeAlert.when}</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/90 border border-rose-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  WHY:
                </span>
                <p className="font-bold text-slate-900 mt-0.5">{activeAlert.why}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 p-4 rounded-2xl bg-rose-100/70 border border-rose-200 text-xs">
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 block mb-0.5">
              MANDATORY RECOMMENDED ACTION:
            </span>
            <p className="text-slate-900 font-extrabold text-sm leading-snug">
              {activeAlert.recommendedAction}
            </p>
          </div>
        </div>
      )}

      {/* Official NDMA SACHET CAP v1.2 Bulletins */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-700" />
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                Official NDMA SACHET Bulletin
              </h3>
              <p className="text-[11px] text-slate-500">
                Government CAP v1.2 advisories — distinct from ThermaShield calculated clinical alerts.
              </p>
            </div>
          </div>
          <span
            className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border ${
              sachetLoading
                ? 'bg-slate-100 text-slate-600 border-slate-200'
                : sachet?.status === 'LIVE' || sachet?.status === 'NOT_MODIFIED_CACHED'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : sachet?.status === 'BLOCKED' || sachet?.status === 'ERROR'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {sachetLoading
              ? 'LOADING'
              : sachet?.status === 'LIVE'
              ? 'ACTIVE FEED'
              : sachet?.status === 'NOT_MODIFIED_CACHED'
              ? 'CACHED (304)'
              : sachet?.status || 'UNAVAILABLE'}
          </span>
        </div>

        {sachetLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>Checking official NDMA SACHET feed…</span>
          </div>
        ) : sachet && (sachet.status === 'LIVE' || sachet.status === 'NOT_MODIFIED_CACHED') ? (
          sachet.alerts.length > 0 ? (
            <div className="space-y-2.5">
              {sachet.alerts.slice(0, 6).map((al) => (
                <div key={al.identifier} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-black text-slate-900">
                      {al.senderName || al.issuingAuthorityType}
                      {al.event ? ` • ${al.event}` : ''}
                    </span>
                    {al.severity && (
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                        {al.severity}
                      </span>
                    )}
                  </div>
                  <p className="font-semibold text-slate-800">{al.headline || al.description || 'Official CAP bulletin'}</p>
                  {al.areaDesc && <p className="text-[11px] text-slate-500">{al.areaDesc}</p>}
                  <p className="text-[10px] text-slate-400">Expires: {formatIst(al.expires)}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-1">
              No active official SACHET bulletins ({sachet.feedEntryCount} feed entries scanned).
            </p>
          )
        ) : (
          <p className="text-xs text-slate-500 py-1">
            {sachet?.errorMessage || 'Official SACHET feed unavailable right now.'}
          </p>
        )}
      </div>

      {/* Alert Log / Historical Register */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800 mb-3">
          Advisory History & Incident Log
        </h3>

        {alertHistory.length === 0 ? (
          <p className="text-xs text-slate-500">
            No archived healthcare incident logs available — no validated hospital incident-log source is connected.
          </p>
        ) : (
        <div className="space-y-3">
          {alertHistory.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                      item.status === 'ACTIVE'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {item.status}
                  </span>
                  <span className="font-black text-slate-900">{item.title}</span>
                </div>
                <p className="text-slate-600 font-medium">{item.action}</p>
                <div className="text-[11px] text-slate-400 flex items-center gap-2">
                  <span>{item.where}</span>
                  <span>•</span>
                  <span>{item.issued}</span>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] font-bold text-slate-500 bg-white px-2.5 py-1 rounded-xl border border-slate-200">
                  {item.severity} Severity
                </span>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>
    </div>
  );
};
