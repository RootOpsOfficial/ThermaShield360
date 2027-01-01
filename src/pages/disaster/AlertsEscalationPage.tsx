import React, { useCallback, useEffect, useState } from 'react';
import { NoValidatedFeed } from '../../components/disaster/NoValidatedFeed.js';
import { useDisaster } from '../../context/DisasterContext.js';
import { useAuth } from '../../context/AuthContext.js';
import { DisasterRegionSelector } from '../../components/disaster/DisasterRegionSelector.js';
import { ActiveLocationSpotlightBar } from '../../components/disaster/ActiveLocationSpotlightBar.js';
import { DisasterAlert, AlertRiskState, AlertWorkflowAction } from '../../types/disaster.js';
import {
  fetchOfficialSachetAlerts,
  fetchImdNowcast,
  type OfficialSachetResponse,
  type ImdNowcastResponse,
  type ImdGatewayStatusCode,
} from '../../lib/api.js';
import {
  ShieldAlert,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Radio,
  Building,
  HeartPulse,
  Eye,
  Check,
  TrendingUp,
  XCircle,
  Users,
  RefreshCw,
} from 'lucide-react';

const JUDGE_PREVIEW_READ_ONLY_MSG =
  'Judge Preview is read-only — sign in with an approved institutional account to save changes.';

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

function sachetStatusBadge(status: OfficialSachetResponse['status'] | 'LOADING'): { label: string; cls: string } {
  switch (status) {
    case 'LOADING':
      return { label: 'LOADING', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'LIVE':
      return { label: 'OFFICIAL LIVE FEED', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'NOT_MODIFIED_CACHED':
      return { label: 'CACHED (304)', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'BLOCKED':
      return { label: 'BLOCKED', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'ERROR':
      return { label: 'ERROR', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    default:
      return { label: 'UNAVAILABLE', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

function imdStatusBadge(status: ImdGatewayStatusCode | 'LOADING'): { label: string; cls: string } {
  switch (status) {
    case 'LOADING':
      return { label: 'LOADING', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'VERIFIED':
      return { label: 'IMD VERIFIED', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'STALE':
      return { label: 'STALE', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'NOT_CONFIGURED':
      return { label: 'NOT CONFIGURED', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'MISSING_JWT':
      return { label: 'MISSING JWT', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'BLOCKED':
      return { label: 'BLOCKED', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'FAILED':
      return { label: 'FAILED', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    default:
      return { label: 'UNAVAILABLE', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

function nowcastColorBadge(color: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED'): string {
  switch (color) {
    case 'RED':
      return 'bg-red-600 text-white border-red-700';
    case 'ORANGE':
      return 'bg-orange-500 text-white border-orange-600';
    case 'YELLOW':
      return 'bg-amber-400 text-amber-950 border-amber-500';
    default:
      return 'bg-emerald-600 text-white border-emerald-700';
  }
}

export const AlertsEscalationPage: React.FC = () => {
  const {
    selectedRegion,
    selectedArea,
    alerts,
    handleAlertAction,
    coordinationStatus,
  } = useDisaster();
  const { isJudgePreview } = useAuth();

  const [filterRisk, setFilterRisk] = useState<string>('all');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Live official bulletins state (NDMA SACHET CAP v1.2 + IMD District Nowcast)
  const [officialLoading, setOfficialLoading] = useState<boolean>(true);
  const [sachet, setSachet] = useState<OfficialSachetResponse | null>(null);
  const [imdNowcast, setImdNowcast] = useState<ImdNowcastResponse | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const loadOfficialFeeds = useCallback(async (signal: AbortSignal) => {
    setOfficialLoading(true);
    const [sachetRes, nowcastRes] = await Promise.all([
      fetchOfficialSachetAlerts({ heatOnly: false }, signal),
      fetchImdNowcast({ activeOnly: true }, signal),
    ]);
    if (signal.aborted) return;
    setSachet(sachetRes);
    setImdNowcast(nowcastRes);
    setOfficialLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadOfficialFeeds(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadOfficialFeeds, refreshTick]);

  const filteredAlerts =
    filterRisk === 'all'
      ? alerts
      : alerts.filter((a) => a.riskState === filterRisk);

  const getRiskBadge = (state: AlertRiskState) => {
    switch (state) {
      case 'Critical':
        return 'bg-red-600 text-white';
      case 'Harmful + Confidence':
        return 'bg-rose-600 text-white';
      case 'High':
        return 'bg-orange-500 text-white';
      case 'Developing':
        return 'bg-amber-400 text-amber-950';
      case 'Normal':
      default:
        return 'bg-emerald-600 text-white';
    }
  };

  const triggerAction = (alertItem: DisasterAlert, action: AlertWorkflowAction) => {
    if (isJudgePreview) {
      setActionNotice(JUDGE_PREVIEW_READ_ONLY_MSG);
      setTimeout(() => setActionNotice(null), 4000);
      return;
    }
    handleAlertAction(alertItem.id, action);
    setActionNotice(
      `Workflow Action [${action}] applied to Alert #${alertItem.id}. Internal operational status updated.`
    );
    setTimeout(() => setActionNotice(null), 3500);
  };

  const scBadge = officialLoading
    ? sachetStatusBadge('LOADING')
    : sachetStatusBadge(sachet?.status ?? 'UNAVAILABLE');
  const ncBadge = officialLoading
    ? imdStatusBadge('LOADING')
    : imdStatusBadge(imdNowcast?.status ?? 'UNAVAILABLE');

  const sachetAlerts = sachet?.alerts ?? [];
  const nowcastDistricts = imdNowcast?.districts ?? [];

  return (
    <div className="space-y-6 pb-16 animate-in fade-in duration-200">
      {/* 0. Location Selector Bar */}
      <DisasterRegionSelector />

      {/* Action Notification Banner */}
      {actionNotice && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-2 shadow-lg animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Title Header */}
      <div className="bg-white rounded-3xl p-5 sm:p-7 border border-black/5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-100 text-red-800 border border-red-200">
              OPERATIONAL ESCALATION CONSOLE
            </span>
            <span className="text-xs font-bold text-slate-400">
              {selectedRegion.name} • Official Bulletins &amp; Calculated Stress
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            Alerts &amp; Escalation
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
            Live official NDMA SACHET CAP &amp; IMD district nowcasts alongside internal ThermaShield operational advisories
          </p>
        </div>

        {/* Broadcast Trigger Button */}
        <button
          onClick={() => {
            setActionNotice(
              isJudgePreview
                ? JUDGE_PREVIEW_READ_ONLY_MSG
                : `Inter-Agency Emergency Heat Broadcast queued for ${selectedRegion.name} (District Magistrate, Municipal Commissioner, Police, and 108 Emergency Services).`
            );
            setTimeout(() => setActionNotice(null), 4000);
          }}
          className="px-5 py-3 rounded-2xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-bold shadow-md shadow-red-700/20 flex items-center justify-center gap-2 transition-all shrink-0"
        >
          <Radio className="w-4 h-4 animate-pulse" />
          <span>Dispatch Regional Escalation</span>
        </button>
      </div>

      {/* Active Location Spotlight Bar */}
      <ActiveLocationSpotlightBar />

      {/* ========================================================================= */}
      {/* LIVE OFFICIAL BULLETINS — NDMA SACHET CAP v1.2 & IMD DISTRICT NOWCAST     */}
      {/* ========================================================================= */}
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-black/5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
              <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                Official Government Bulletins — NDMA SACHET &amp; IMD Nowcast
              </span>
              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
                Official Bulletin
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-medium">
              Sourced directly from NDMA SACHET CAP v1.2 and IMD District Nowcast API. Clearly distinct from ThermaShield calculated thermal stress.
            </p>
          </div>
          <button
            onClick={() => setRefreshTick((n) => n + 1)}
            disabled={officialLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${officialLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Feeds</span>
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* NDMA SACHET CAP v1.2 Feed (all hazards: heatOnly: false) */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 block">
                  NDMA SACHET CAP v1.2 (All Active Hazards)
                </span>
                {sachet?.retrievedAt && (
                  <span className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Retrieved {formatIst(sachet.retrievedAt)}
                  </span>
                )}
              </div>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${scBadge.cls}`}>
                {scBadge.label}
              </span>
            </div>

            {officialLoading ? (
              <p className="text-xs text-slate-500 py-4">Fetching live NDMA SACHET CAP v1.2 feed…</p>
            ) : sachet && (sachet.status === 'LIVE' || sachet.status === 'NOT_MODIFIED_CACHED') ? (
              sachetAlerts.length > 0 ? (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {sachetAlerts.slice(0, 12).map((al) => (
                    <div
                      key={al.identifier}
                      className="p-3 rounded-2xl bg-white border border-slate-200/80 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                            {al.issuingAuthorityType}
                          </span>
                          <span className="text-[10px] font-bold text-slate-700 truncate">
                            {al.senderName || 'Official Authority'}
                          </span>
                          {al.isHeatRelated && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-red-600 text-white">
                              Heat-Related
                            </span>
                          )}
                        </div>
                        {al.severity && (
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 shrink-0">
                            {al.severity}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-extrabold text-slate-900 leading-snug">
                        {al.headline || al.event || 'Official warning bulletin'}
                      </p>
                      {al.areaDesc && (
                        <p className="text-[11px] font-medium text-slate-600 line-clamp-2">
                          <strong className="text-slate-700">Area:</strong> {al.areaDesc}
                        </p>
                      )}
                      {al.instruction && (
                        <p className="text-[11px] text-slate-600 line-clamp-2">
                          <strong className="text-slate-700">Advisory:</strong> {al.instruction}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400 pt-0.5">
                        <span>Sent: {formatIst(al.sent)}</span>
                        <span>Effective: {formatIst(al.effective)}</span>
                        <span>Expires: {formatIst(al.expires)}</span>
                      </div>
                    </div>
                  ))}
                  {sachetAlerts.length > 12 && (
                    <p className="text-[10px] font-semibold text-slate-500 text-center pt-1">
                      Showing 12 of {sachetAlerts.length} active official bulletins ({sachet.feedEntryCount} feed entries scanned).
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-white border border-slate-200/70 text-xs text-slate-600">
                  No active official CAP v1.2 warnings returned ({sachet.feedEntryCount} feed entries scanned).
                </div>
              )
            ) : (
              <div className="p-3.5 rounded-2xl bg-white border border-dashed border-slate-300 text-xs text-slate-600">
                {sachet?.errorMessage || `Official NDMA SACHET feed ${sachet?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
              </div>
            )}
          </div>

          {/* IMD District Nowcast Feed (activeOnly: true) */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 block">
                  IMD District Nowcast (Active Warnings)
                </span>
                {imdNowcast?.retrievedAt && (
                  <span className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Retrieved {formatIst(imdNowcast.retrievedAt)}
                  </span>
                )}
              </div>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${ncBadge.cls}`}>
                {ncBadge.label}
              </span>
            </div>

            {officialLoading ? (
              <p className="text-xs text-slate-500 py-4">Fetching live IMD district nowcast warnings…</p>
            ) : imdNowcast && (imdNowcast.status === 'VERIFIED' || imdNowcast.status === 'STALE') ? (
              <div className="space-y-2.5">
                <div className="text-[11px] text-slate-600">
                  <strong className="text-slate-900">{imdNowcast.activeWarningCount}</strong> active warning{imdNowcast.activeWarningCount === 1 ? '' : 's'} across{' '}
                  <strong className="text-slate-900">{imdNowcast.totalDistricts}</strong> districts
                  {imdNowcast.fromCache ? ' • served from cache' : ''}
                </div>

                {nowcastDistricts.length > 0 ? (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {nowcastDistricts.slice(0, 15).map((nc) => (
                      <div
                        key={nc.objId}
                        className="p-3 rounded-2xl bg-white border border-slate-200/80 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900 truncate">
                            {nc.district}
                          </span>
                          <span
                            className={`text-[9px] font-black px-2 py-0.5 rounded border shrink-0 ${nowcastColorBadge(
                              nc.alertColor
                            )}`}
                          >
                            {nc.alertColor}
                          </span>
                        </div>
                        {nc.message && (
                          <p className="text-[11px] text-slate-600 leading-snug">{nc.message}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                          {nc.date && <span>Date: {nc.date}</span>}
                          {(nc.toi || nc.vupto) && (
                            <span>
                              Valid: {nc.toi || '—'} – {nc.vupto || '—'} (IST)
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                    {nowcastDistricts.length > 15 && (
                      <p className="text-[10px] font-semibold text-slate-500 text-center pt-1">
                        Showing 15 of {nowcastDistricts.length} active district nowcasts.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-white border border-slate-200/70 text-xs text-slate-600">
                    No active Yellow, Orange, or Red district nowcasts currently reported by IMD.
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-white border border-dashed border-slate-300 text-xs text-slate-600">
                {imdNowcast?.errorMessage || `IMD district nowcast ${imdNowcast?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* COMMON OPERATING PICTURE (COORDINATION VIEW)                              */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-black/5 shadow-xs">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-700" />
            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
              COMMON OPERATING PICTURE — INTER-AGENCY STATUS
            </span>
          </div>
          <span className="text-[10px] font-bold text-slate-400">
            Internal Coordination View
          </span>
        </div>

        {coordinationStatus ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. MUNICIPAL */}
            <div className="p-4 rounded-2xl bg-orange-50/60 border border-orange-200/80">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-orange-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-orange-950">
                    MUNICIPAL
                  </span>
                </div>
                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-orange-600 text-white">
                  {coordinationStatus.municipalStatus.state}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-800">
                Lead: {coordinationStatus.municipalStatus.leadOfficer}
              </p>
              <div className="mt-2 pt-2 border-t border-orange-100 flex items-center justify-between text-[11px] text-slate-600">
                <span>{coordinationStatus.municipalStatus.activeTeams} Intervention Teams</span>
                <span className="text-slate-400">{coordinationStatus.municipalStatus.lastUpdate}</span>
              </div>
            </div>

            {/* 2. HEALTHCARE */}
            <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <HeartPulse className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-950">
                    HEALTHCARE
                  </span>
                </div>
                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-emerald-700 text-white">
                  {coordinationStatus.healthcareStatus.state}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-800">
                Emergency Trauma Grid &amp; 108 Fleet
              </p>
              <div className="mt-2 pt-2 border-t border-emerald-100 flex items-center justify-between text-[11px] text-slate-600">
                <span>{coordinationStatus.healthcareStatus.availableHeatBeds} Dedicated Ice-Beds</span>
                <span className="text-slate-400">{coordinationStatus.healthcareStatus.lastUpdate}</span>
              </div>
            </div>

            {/* 3. DISASTER MANAGEMENT */}
            <div className="p-4 rounded-2xl bg-red-50/60 border border-red-200/80">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-red-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-red-950">
                    DISASTER MANAGEMENT
                  </span>
                </div>
                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-red-600 text-white">
                  {coordinationStatus.disasterManagementStatus.state}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-800">
                Lead: {coordinationStatus.disasterManagementStatus.eocLeader}
              </p>
              <div className="mt-2 pt-2 border-t border-red-100 flex items-center justify-between text-[11px] text-slate-600">
                <span>{coordinationStatus.disasterManagementStatus.activeDirectives} Active Directives</span>
                <span className="text-slate-400">{coordinationStatus.disasterManagementStatus.lastUpdate}</span>
              </div>
            </div>
          </div>
        ) : (
          <NoValidatedFeed note="Inter-agency status not available — no validated coordination feed." />
        )}
      </div>

      {/* ========================================================================= */}
      {/* THERMASHIELD CALCULATED / INTERNAL ESCALATION QUEUE                       */}
      {/* ========================================================================= */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                ThermaShield Calculated Stress &amp; Escalation Queue
              </span>
              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                Calculated / Internal
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Internal operational alerts derived from thermal stress monitoring — not official government CAP warnings.
            </p>
          </div>
        </div>

        {/* Filter Tabs by Risk State */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'Critical', 'Harmful + Confidence', 'High', 'Developing', 'Normal'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterRisk(st)}
              className={`text-xs font-bold px-3 py-1.5 rounded-xl border transition-all ${
                filterRisk === st
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {st === 'all' ? `All Internal Alerts (${alerts.length})` : st}
            </button>
          ))}
        </div>

        {/* Alerts Directory */}
        {filteredAlerts.length === 0 ? (
          <NoValidatedFeed note="No internal ThermaShield escalation alerts match the current filter." />
        ) : (
          <div className="space-y-4">
            {filteredAlerts.map((alertItem) => {
              const impactsActiveLocation =
                selectedArea &&
                alertItem.where.toLowerCase().includes(selectedArea.name.split('-')[0].trim().toLowerCase());

              return (
                <div
                  key={alertItem.id}
                  className={`bg-white rounded-3xl p-5 sm:p-6 border shadow-xs transition-all ${
                    impactsActiveLocation
                      ? 'border-red-500 ring-2 ring-red-400/50 bg-gradient-to-b from-red-50/20 to-white'
                      : alertItem.riskState === 'Critical'
                      ? 'border-red-200 hover:border-red-400'
                      : 'border-slate-200/90 hover:border-slate-300'
                  }`}
                >
                  {/* Alert Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${getRiskBadge(
                          alertItem.riskState
                        )}`}
                      >
                        {alertItem.riskState}
                      </span>
                      {impactsActiveLocation && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-600 text-white flex items-center gap-1 shadow-xs">
                          <Radio className="w-2.5 h-2.5 animate-pulse" /> Active Location Priority: {selectedArea.name.split('-')[0].trim()}
                        </span>
                      )}
                      <span className="text-[11px] font-bold text-slate-400">
                        Lead: {alertItem.leadAuthority}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-400 font-medium flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {alertItem.issuedAt}
                      </span>
                      {alertItem.forecastConfidence && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                          {alertItem.forecastConfidence} Confidence
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Alert Structure (WHAT, WHERE, WHEN, WHY, REQUIRED COORDINATION) */}
                  <div className="space-y-3 text-xs">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-red-700 block mb-0.5">
                        WHAT
                      </span>
                      <h3 className="text-sm sm:text-base font-black text-slate-900 leading-snug">
                        {alertItem.what}
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-0.5">
                          WHERE
                        </span>
                        <p className="font-bold text-slate-800 leading-relaxed">
                          {alertItem.where}
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-0.5">
                          WHEN
                        </span>
                        <p className="font-bold text-slate-800 leading-relaxed">
                          {alertItem.when}
                        </p>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-0.5">
                        WHY
                      </span>
                      <p className="text-slate-700 font-medium leading-relaxed">
                        {alertItem.why}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-red-50/80 border border-red-200">
                      <span className="text-[10px] font-black uppercase tracking-wider text-red-800 block mb-1">
                        REQUIRED COORDINATION
                      </span>
                      <p className="text-slate-900 font-semibold leading-relaxed">
                        {alertItem.requiredCoordination}
                      </p>
                    </div>
                  </div>

                  {/* Authority Action Interface */}
                  <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 text-xs">
                      {alertItem.acknowledged ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Acknowledged by Operational Command</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-bold bg-amber-50 px-2.5 py-1 rounded-xl border border-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Pending Authority Acknowledgment</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => triggerAction(alertItem, 'REVIEW')}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all flex items-center gap-1"
                        title="Review complete meteorological diagnostics"
                      >
                        <Eye className="w-3 h-3" />
                        <span>REVIEW</span>
                      </button>

                      {!alertItem.acknowledged && (
                        <button
                          onClick={() => triggerAction(alertItem, 'ACKNOWLEDGE')}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-xs font-bold transition-all flex items-center gap-1"
                          title="Acknowledge official receipt"
                        >
                          <Check className="w-3 h-3" />
                          <span>ACKNOWLEDGE</span>
                        </button>
                      )}

                      <button
                        onClick={() => triggerAction(alertItem, 'ESCALATE')}
                        className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-all flex items-center gap-1 shadow-2xs"
                        title="Escalate alert to critical red directive"
                      >
                        <TrendingUp className="w-3 h-3" />
                        <span>ESCALATE</span>
                      </button>

                      <button
                        onClick={() => triggerAction(alertItem, 'COORDINATE')}
                        className="px-2.5 py-1.5 rounded-xl bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 text-xs font-bold transition-all flex items-center gap-1"
                        title="Dispatch coordination instructions"
                      >
                        <Users className="w-3 h-3" />
                        <span>COORDINATE</span>
                      </button>

                      <button
                        onClick={() => triggerAction(alertItem, 'CLOSE')}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 text-xs font-bold transition-all flex items-center gap-1"
                        title="Close alert once conditions return to normal"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>CLOSE</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
