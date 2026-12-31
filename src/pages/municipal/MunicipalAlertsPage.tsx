import React, { useEffect, useState } from 'react';
import { useMunicipal, MUNICIPAL_READ_ONLY_NOTICE } from '../../context/MunicipalContext.js';
import { MunicipalAlertItem } from '../../types/municipal.js';
import { fetchOfficialSachetAlerts, OfficialSachetResponse } from '../../lib/api.js';
import {
  Bell,
  Radio,
  Shield,
  X,
  Send,
  Lock,
  AlertTriangle,
  Globe,
  RefreshCw,
} from 'lucide-react';

function formatIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d)} IST`;
  } catch {
    return d.toISOString();
  }
}

function sachetStatusBadge(status: OfficialSachetResponse['status'] | 'LOADING') {
  switch (status) {
    case 'LIVE':
      return { label: 'ACTIVE FEED', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'NOT_MODIFIED_CACHED':
      return { label: 'CACHED (304)', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    case 'BLOCKED':
      return { label: 'BLOCKED', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'ERROR':
      return { label: 'ERROR', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'LOADING':
      return { label: 'LOADING', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
    default:
      return { label: 'UNAVAILABLE', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

export const MunicipalAlertsPage: React.FC = () => {
  const {
    alerts,
    broadcastAlert,
    wards,
    isJudgePreview,
    readOnlyNotice,
    clearReadOnlyNotice,
  } = useMunicipal();
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);

  // Live NDMA SACHET CAP v1.2 official national bulletin state
  const [sachet, setSachet] = useState<OfficialSachetResponse | null>(null);
  const [sachetLoading, setSachetLoading] = useState<boolean>(true);
  const [heatOnlySachet, setHeatOnlySachet] = useState<boolean>(false);
  const [sachetReloadKey, setSachetReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setSachetLoading(true);
    fetchOfficialSachetAlerts({ heatOnly: heatOnlySachet ? true : false }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setSachet(res);
          setSachetLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSachetLoading(false);
        }
      });
    return () => controller.abort();
  }, [heatOnlySachet, sachetReloadKey]);

  // New alert form state
  const [newSeverity, setNewSeverity] = useState<MunicipalAlertItem['severity']>('High');
  const [newWhat, setNewWhat] = useState('');
  const [newWhere, setNewWhere] = useState('');
  const [newWhen, setNewWhen] = useState('');
  const [newWhy, setNewWhy] = useState('');
  const [newAction, setNewAction] = useState('');
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [modalNotice, setModalNotice] = useState<string | null>(null);

  const openBroadcastModal = () => {
    setPublishError(null);
    setModalNotice(isJudgePreview ? MUNICIPAL_READ_ONLY_NOTICE : null);
    setNewWhere((prev) => prev || wards[0]?.name || 'Jurisdiction-wide Municipal Grid');
    setIsBroadcastModalOpen(true);
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWhat.trim()) return;

    setPublishError(null);
    if (isJudgePreview) {
      setModalNotice(MUNICIPAL_READ_ONLY_NOTICE);
      await broadcastAlert({
        what: newWhat,
        where: newWhere || wards[0]?.name || 'Jurisdiction-wide Municipal Grid',
        when: newWhen || 'Immediate',
        why: newWhy,
        action: newAction,
        severity: newSeverity,
        status: 'Active',
      });
      return;
    }

    setIsBroadcasting(true);
    try {
      const ok = await broadcastAlert({
        what: newWhat,
        where: newWhere || wards[0]?.name || 'Jurisdiction-wide Municipal Grid',
        when: newWhen || 'Immediate',
        why: newWhy,
        action: newAction,
        severity: newSeverity,
        status: 'Active',
      });
      if (!ok) {
        setModalNotice(MUNICIPAL_READ_ONLY_NOTICE);
        return;
      }
      setIsBroadcastModalOpen(false);
      setNewWhat('');
      setNewWhen('');
      setNewWhy('');
      setNewAction('');
    } catch (err: any) {
      setPublishError(err?.message || 'Failed to publish municipal alert.');
    } finally {
      setIsBroadcasting(false);
    }
  };

  const severityBadgeClass = (severity: MunicipalAlertItem['severity']) => {
    switch (severity) {
      case 'Critical':
        return 'bg-rose-100 text-rose-800 border-rose-300';
      case 'Harmful + Confidence':
        return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'High':
        return 'bg-orange-100 text-orange-800 border-orange-300';
      case 'Developing':
        return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'Normal':
        return 'bg-emerald-100 text-emerald-800 border-emerald-300';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-300';
    }
  };

  const sachetBadge = sachetStatusBadge(sachetLoading ? 'LOADING' : sachet?.status || 'UNAVAILABLE');
  const sachetAlerts = sachet?.alerts || [];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
              EMERGENCY EARLY WARNING SYSTEM
            </span>
            {isJudgePreview && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                <Lock className="w-3 h-3" />
                Read-Only Preview
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
            Municipal Alerts
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Official NDMA SACHET national bulletins alongside internal municipal advisories
          </p>
        </div>

        <button
          onClick={openBroadcastModal}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 transition-all shrink-0 self-start sm:self-center"
        >
          <Radio className="w-4 h-4 animate-pulse" />
          <span>Issue Municipal Alert</span>
        </button>
      </div>

      {/* Read-only Judge Preview notice */}
      {readOnlyNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs text-amber-900"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{readOnlyNotice}</span>
          </div>
          <button
            onClick={clearReadOnlyNotice}
            className="text-amber-700 hover:text-amber-950 p-0.5 rounded-lg"
            aria-label="Dismiss read-only notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Official NDMA SACHET CAP v1.2 Section */}
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-sky-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                <Globe className="w-3 h-3" />
                NDMA SACHET CAP v1.2
              </span>
              <span
                className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${sachetBadge.cls}`}
              >
                {sachetBadge.label}
              </span>
            </div>
            <h2 className="text-base font-extrabold text-slate-900">
              Official National Bulletin — distinct from internal municipal advisories
            </h2>
            <p className="text-[11px] text-slate-500">
              {sachet?.attribution || 'National Disaster Management Authority (NDMA) SACHET'}
              {sachet?.retrievedAt ? ` · Checked ${formatIst(sachet.retrievedAt)}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setHeatOnlySachet((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                heatOnlySachet
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {heatOnlySachet ? 'Heat-Only' : 'All Official'}
            </button>
            <button
              onClick={() => setSachetReloadKey((k) => k + 1)}
              disabled={sachetLoading}
              className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              aria-label="Refresh NDMA SACHET alerts"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sachetLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {sachetLoading ? (
          <div className="py-6 text-center text-xs text-slate-500 font-medium">
            Checking live NDMA SACHET CAP v1.2 feed…
          </div>
        ) : sachet?.status === 'BLOCKED' || sachet?.status === 'UNAVAILABLE' || sachet?.status === 'ERROR' ? (
          <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-bold text-slate-800 mb-0.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>Official SACHET feed currently {sachet.status.toLowerCase()}</span>
            </div>
            <p className="text-[11px] text-slate-500">
              {sachet.errorMessage || 'Unable to retrieve official NDMA SACHET bulletins at this time.'}
            </p>
          </div>
        ) : sachetAlerts.length === 0 ? (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium">
            {heatOnlySachet
              ? 'No active heat-related official NDMA SACHET alerts in the latest feed.'
              : 'No active official NDMA SACHET alerts in the latest feed.'}
          </div>
        ) : (
          <div className="space-y-3">
            {sachetAlerts.slice(0, 8).map((alert) => (
              <div
                key={alert.identifier}
                className="p-4 rounded-2xl bg-sky-50/40 border border-sky-200/70 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-white border border-sky-200 text-sky-800">
                      {alert.issuingAuthorityType}
                    </span>
                    {alert.isHeatRelated && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-orange-100 border border-orange-200 text-orange-800">
                        Heat-Related
                      </span>
                    )}
                    {alert.severity && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        {alert.severity}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    Expires: {formatIst(alert.expires)}
                  </span>
                </div>
                <p className="text-xs font-extrabold text-slate-900">
                  {alert.headline || alert.event || 'Official Weather Warning'}
                </p>
                {alert.areaDesc && (
                  <p className="text-[11px] font-semibold text-slate-600">
                    Area: {alert.areaDesc}
                  </p>
                )}
                {alert.senderName && (
                  <p className="text-[10px] text-slate-500">
                    Issued by {alert.senderName} · Sent {formatIst(alert.sent || alert.effective)}
                  </p>
                )}
              </div>
            ))}
            {sachetAlerts.length > 8 && (
              <p className="text-[11px] text-slate-500 px-1">
                Showing 8 of {sachetAlerts.length} official bulletins from the latest feed.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Dissemination Channels Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-orange-50 text-orange-600">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">Citizen App Channel</p>
              <p className="text-[10px] text-slate-400">Push notifications &amp; safety banners</p>
            </div>
          </div>
          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
            NOT WIRED
          </span>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Radio className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">Field Squad Dispatches</p>
              <p className="text-[10px] text-slate-400">Mobile water tankers &amp; misting units</p>
            </div>
          </div>
          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
            NOT WIRED
          </span>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">Emergency Services (108)</p>
              <p className="text-[10px] text-slate-400">Hospital triage escalation</p>
            </div>
          </div>
          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
            MANUAL ONLY
          </span>
        </div>
      </div>

      {/* INTERNAL MUNICIPAL ADVISORIES LIST */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Internal Municipal Advisories ({alerts.length})
          </h3>
          <span className="text-[10px] font-semibold text-slate-400">
            Separate from official NDMA/IMD bulletins above
          </span>
        </div>

        {alerts.length === 0 ? (
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 text-center text-xs text-slate-500 font-medium">
            No internal municipal advisories have been published yet.
          </div>
        ) : (
          <div className="space-y-4">
            {alerts.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${severityBadgeClass(
                        item.severity
                      )}`}
                    >
                      {item.severity}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {item.where}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">
                    {item.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      WHAT
                    </span>
                    <p className="font-extrabold text-slate-900 mt-0.5">
                      {item.what}
                    </p>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      WHERE
                    </span>
                    <p className="font-extrabold text-slate-900 mt-0.5">
                      {item.where}
                    </p>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      WHEN
                    </span>
                    <p className="font-extrabold text-slate-900 mt-0.5">
                      {item.when}
                    </p>
                  </div>

                  <div className="p-3 bg-amber-50/60 rounded-2xl border border-amber-200/60">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                      WHY
                    </span>
                    <p className="font-semibold text-amber-950 mt-0.5">
                      {item.why}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-blue-50/60 rounded-2xl border border-blue-200/60 text-xs">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 block">
                    RECOMMENDED ACTION
                  </span>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {item.action}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Broadcast Alert Modal Dialog */}
      {isBroadcastModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-black/10 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Radio className="w-5 h-5 text-rose-600" />
                <h3 className="text-base font-extrabold text-slate-900">
                  Publish Internal Municipal Advisory
                </h3>
              </div>
              <button
                onClick={() => setIsBroadcastModalOpen(false)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalNotice && (
              <div
                role="status"
                className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs font-semibold text-amber-900"
              >
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{modalNotice}</span>
              </div>
            )}

            {publishError && (
              <div
                role="alert"
                className="flex items-start gap-2 bg-rose-50 border border-rose-200 rounded-2xl p-3 text-xs font-semibold text-rose-800"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{publishError}</span>
              </div>
            )}

            <form onSubmit={handleBroadcast} className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Severity / Risk Level</label>
                <select
                  value={newSeverity}
                  onChange={(e) => setNewSeverity(e.target.value as MunicipalAlertItem['severity'])}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-800"
                >
                  <option value="Critical">Critical</option>
                  <option value="Harmful + Confidence">Harmful + Confidence</option>
                  <option value="High">High</option>
                  <option value="Developing">Developing</option>
                  <option value="Normal">Normal</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">WHAT (Alert Directive)</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Severe heatwave alert with WBGT > 32°C"
                  value={newWhat}
                  onChange={(e) => setNewWhat(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">WHERE (Ward/Sector)</label>
                  <select
                    value={newWhere}
                    onChange={(e) => setNewWhere(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-800"
                  >
                    {wards.map((w) => (
                      <option key={w.id} value={w.name}>
                        {w.name}
                      </option>
                    ))}
                    <option value="Jurisdiction-wide Municipal Grid">Jurisdiction-wide Municipal Grid</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">WHEN (Operational Window)</label>
                  <input
                    type="text"
                    value={newWhen}
                    onChange={(e) => setNewWhen(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">WHY (Underlying Trigger)</label>
                <textarea
                  rows={2}
                  value={newWhy}
                  onChange={(e) => setNewWhy(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">RECOMMENDED ACTION</label>
                <textarea
                  rows={2}
                  value={newAction}
                  onChange={(e) => setNewAction(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBroadcastModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBroadcasting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-md shadow-rose-600/20 flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isBroadcasting ? 'Publishing...' : isJudgePreview ? 'Read-Only Preview' : 'Publish Advisory'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
