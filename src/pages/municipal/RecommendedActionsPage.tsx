import React, { useMemo, useState } from 'react';
import { useMunicipal, MUNICIPAL_READ_ONLY_NOTICE } from '../../context/MunicipalContext.js';
import { MunicipalActionItem, MunicipalRiskLevel, MunicipalWardData } from '../../types/municipal.js';
import {
  ListChecks,
  FileText,
  Clock,
  Flame,
  Lock,
  X,
  AlertTriangle,
} from 'lucide-react';

const PRIORITY_RANK: Record<MunicipalActionItem['priority'], number> = {
  CRITICAL: 3,
  HIGH: 2,
  MEDIUM: 1,
};

const RISK_BADGE_CLASS: Record<MunicipalRiskLevel, string> = {
  Critical: 'bg-rose-100 text-rose-700 border border-rose-200',
  High: 'bg-orange-100 text-orange-700 border border-orange-200',
  Developing: 'bg-amber-100 text-amber-700 border border-amber-200',
  Normal: 'bg-emerald-100 text-emerald-700 border border-emerald-200',
  Unknown: 'bg-slate-100 text-slate-600 border border-slate-200',
};

export const RecommendedActionsPage: React.FC = () => {
  const {
    actions,
    wards,
    updateActionStatus,
    setSelectedWard,
    setActiveMunicipalPage,
    isJudgePreview,
    readOnlyNotice,
    clearReadOnlyNotice,
  } = useMunicipal();
  const [activeTab, setActiveTab] = useState<'actions' | 'hap'>('actions');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [actionError, setActionError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // Heat Action Plan checklist: generic steps only. Completion is tracked locally in this browser session
  // and starts unchecked; no step is pre-marked done and no resource counts or facility names are invented.
  const [hapTasks, setHapTasks] = useState([
    { id: '1-1', phase: '1. Prepare', task: 'Issue colour-coded heat warnings to ward officers and public channels.', done: false },
    { id: '1-2', phase: '1. Prepare', task: 'Confirm heat-illness supplies and cooling capacity at partner health facilities.', done: false },
    { id: '2-1', phase: '2. Deploy', task: 'Deploy water points and shade at identified high-exposure locations.', done: false },
    { id: '2-2', phase: '2. Deploy', task: 'Open civic cooling shelters and publish their hours.', done: false },
    { id: '3-1', phase: '3. Monitor', task: 'Apply outdoor-work advisories on construction sites per local rules.', done: false },
    { id: '3-2', phase: '3. Monitor', task: 'Track heat-illness reports and water-point replenishment.', done: false },
    { id: '4-1', phase: '4. Verify', task: 'Record interventions delivered and review outcomes.', done: false },
    { id: '4-2', phase: '4. Verify', task: 'Hold a debrief with the disaster-management lead.', done: false },
  ]);

  const toggleHap = (id: string) => {
    setHapTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  // Index live wards by ID and normalized name so action cards can highlight real calculated risk
  const wardLookup = useMemo(() => {
    const byId = new Map<string, MunicipalWardData>();
    const byName = new Map<string, MunicipalWardData>();
    wards.forEach((w) => {
      if (w.id) byId.set(w.id, w);
      if (w.name) byName.set(w.name.trim().toLowerCase(), w);
    });
    return { byId, byName };
  }, [wards]);

  const getWardForAction = (item: MunicipalActionItem): MunicipalWardData | null => {
    if (item.wardId && wardLookup.byId.has(item.wardId)) {
      return wardLookup.byId.get(item.wardId) || null;
    }
    const norm = (item.ward || '').trim().toLowerCase();
    return norm ? wardLookup.byName.get(norm) || null : null;
  };

  // Top live-risk wards sorted descending by calculated riskScore
  const prioritizedWards = useMemo(
    () =>
      [...wards]
        .sort((a, b) => {
          const scoreDiff = (b.riskScore ?? -1) - (a.riskScore ?? -1);
          if (scoreDiff !== 0) return scoreDiff;
          return (b.wbgt ?? -1) - (a.wbgt ?? -1);
        })
        .slice(0, 6),
    [wards]
  );

  // Filter and sort actions by live calculated ward risk descending, then action priority
  const filteredActions = useMemo(() => {
    const base = statusFilter === 'All' ? actions : actions.filter((a) => a.status === statusFilter);
    return [...base].sort((a, b) => {
      const wardA = getWardForAction(a);
      const wardB = getWardForAction(b);
      const scoreA = wardA && Number.isFinite(wardA.riskScore) ? wardA.riskScore : -1;
      const scoreB = wardB && Number.isFinite(wardB.riskScore) ? wardB.riskScore : -1;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0);
    });
  }, [actions, statusFilter, wardLookup]);

  const handleStatusChange = async (id: string, nextStatus: MunicipalActionItem['status']) => {
    setActionError(null);
    if (isJudgePreview) {
      setLocalNotice(MUNICIPAL_READ_ONLY_NOTICE);
      await updateActionStatus(id, nextStatus);
      return;
    }
    try {
      const ok = await updateActionStatus(id, nextStatus);
      if (!ok) {
        setLocalNotice(MUNICIPAL_READ_ONLY_NOTICE);
      } else {
        setLocalNotice(null);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update action status.');
    }
  };

  const activeNotice = readOnlyNotice || localNotice;
  const statuses: MunicipalActionItem['status'][] = ['Review', 'Approved', 'In Progress', 'Completed'];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
              OPERATIONAL RESPONSE COMMAND
            </span>
            {isJudgePreview && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                <Lock className="w-3 h-3" />
                Read-Only Preview
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
            Recommended Actions
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Interventions automatically prioritized by live calculated ward heat risk
          </p>
        </div>

        {/* Clean View Tabs */}
        <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-black/5 text-xs font-bold text-slate-600 overflow-x-auto">
          <button
            onClick={() => setActiveTab('actions')}
            className={`px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 shrink-0 ${
              activeTab === 'actions' ? 'bg-white text-slate-900 shadow-xs' : 'hover:text-slate-900'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Actions ({actions.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('hap')}
            className={`px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 shrink-0 ${
              activeTab === 'hap' ? 'bg-white text-slate-900 shadow-xs' : 'hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Action Plan</span>
          </button>
        </div>
      </div>

      {/* Read-only Judge Preview notice */}
      {activeNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs text-amber-900"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{activeNotice}</span>
          </div>
          <button
            onClick={() => {
              setLocalNotice(null);
              clearReadOnlyNotice();
            }}
            className="text-amber-700 hover:text-amber-950 p-0.5 rounded-lg"
            aria-label="Dismiss read-only notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 text-xs text-rose-800"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            onClick={() => setActionError(null)}
            className="text-rose-600 hover:text-rose-900 p-0.5 rounded-lg"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Wards Prioritized by Live Calculated Risk */}
      {prioritizedWards.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-orange-600" />
              <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Wards Ranked by Live Calculated Risk
              </h2>
            </div>
            <button
              onClick={() => setActiveMunicipalPage('ward-risk-map')}
              className="text-[11px] font-bold text-orange-600 hover:text-orange-700"
            >
              Open Risk Map →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {prioritizedWards.map((w, idx) => {
              const isElevated = w.riskLevel === 'Critical' || w.riskLevel === 'High';
              return (
                <button
                  key={w.id}
                  onClick={() => {
                    setSelectedWard(w);
                    setActiveMunicipalPage('ward-risk-map');
                  }}
                  className={`text-left bg-white rounded-2xl p-3.5 border transition-all hover:shadow-sm ${
                    w.riskLevel === 'Critical'
                      ? 'border-rose-300 bg-rose-50/30'
                      : w.riskLevel === 'High'
                      ? 'border-orange-300 bg-orange-50/30'
                      : 'border-slate-200/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-black text-slate-400">#{idx + 1}</span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        RISK_BADGE_CLASS[w.riskLevel] || RISK_BADGE_CLASS.Unknown
                      }`}
                    >
                      {w.riskLevel} · {w.riskScore}/100
                    </span>
                  </div>
                  <p className="text-xs font-extrabold text-slate-900 truncate">{w.name}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                    <span>
                      WBGT: <strong className={isElevated ? 'text-orange-700' : 'text-slate-700'}>{w.wbgt !== null && Number.isFinite(w.wbgt) ? `${w.wbgt}°C` : '—'}</strong>
                    </span>
                    <span>{w.zone}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 1: RECOMMENDED ACTIONS QUEUE */}
      {activeTab === 'actions' && (
        <div className="space-y-4">
          {/* Status Filter Pills */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {['All', ...statuses].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400 font-medium hidden sm:inline">
              Showing {filteredActions.length} Actions (sorted by live ward risk)
            </span>
          </div>

          {filteredActions.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-slate-200/80 text-center text-xs text-slate-500 font-medium">
              No recommended actions match the selected filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredActions.map((item) => {
                const matchedWard = getWardForAction(item);
                const isCritical = item.priority === 'CRITICAL' || matchedWard?.riskLevel === 'Critical';
                const isHigh = !isCritical && (item.priority === 'HIGH' || matchedWard?.riskLevel === 'High');

                return (
                  <div
                    key={item.id}
                    className={`bg-white rounded-3xl p-5 sm:p-6 border shadow-xs flex flex-col md:flex-row md:items-start justify-between gap-5 transition-all hover:border-slate-300 ${
                      isCritical
                        ? 'border-l-4 border-l-rose-500 border-slate-200/80'
                        : isHigh
                        ? 'border-l-4 border-l-orange-400 border-slate-200/80'
                        : 'border-slate-200/80'
                    }`}
                  >
                    <div className="flex-1 space-y-3">
                      {/* Header badge & Ward */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                            item.priority === 'CRITICAL'
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : item.priority === 'HIGH'
                              ? 'bg-orange-100 text-orange-700 border border-orange-200'
                              : 'bg-blue-100 text-blue-700 border border-blue-200'
                          }`}
                        >
                          {item.priority}
                        </span>
                        <span className="text-sm font-extrabold text-slate-900">
                          {item.ward}
                        </span>
                        {matchedWard && (
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                              RISK_BADGE_CLASS[matchedWard.riskLevel] || RISK_BADGE_CLASS.Unknown
                            }`}
                          >
                            Live Risk {matchedWard.riskScore}/100 · WBGT{' '}
                            {matchedWard.wbgt !== null && Number.isFinite(matchedWard.wbgt)
                              ? `${matchedWard.wbgt}°C`
                              : '—'}
                          </span>
                        )}
                        <span className="text-xs text-slate-400">•</span>
                        <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {item.time}
                        </span>
                      </div>

                      {/* WHAT, WHERE, WHEN, WHY */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                        <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            WHAT
                          </span>
                          <p className="font-bold text-slate-900 mt-0.5">
                            {item.action}
                          </p>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            WHERE
                          </span>
                          <p className="font-bold text-slate-900 mt-0.5">
                            {item.ward} Primary Transit &amp; Market Nodes
                          </p>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            WHEN
                          </span>
                          <p className="font-bold text-slate-900 mt-0.5">
                            {item.time} (Peak Solar &amp; Thermal Window)
                          </p>
                        </div>

                        <div className="p-3 bg-amber-50/60 rounded-2xl border border-amber-200/60">
                          <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                            WHY
                          </span>
                          <p className="font-semibold text-amber-950 mt-0.5">
                            {item.reason}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Status Dropdown / Action */}
                    <div className="flex md:flex-col items-center md:items-end justify-between md:justify-start gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Status
                      </span>
                      <select
                        value={item.status}
                        onChange={(e) => handleStatusChange(item.id, e.target.value as MunicipalActionItem['status'])}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
                      >
                        {statuses.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>

                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full mt-1 ${
                          item.status === 'Completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : item.status === 'In Progress'
                            ? 'bg-blue-100 text-blue-800'
                            : item.status === 'Approved'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: HEAT ACTION PLAN (1. Prepare, 2. Deploy, 3. Monitor, 4. Verify) */}
      {activeTab === 'hap' && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-lg font-bold text-slate-900">
              Municipal Heat Action Plan Protocols
            </h2>
            <p className="text-xs text-slate-500">
              Four standardized operational stages conforming to NDMA &amp; IMD guidelines
            </p>
          </div>

          <div className="space-y-3">
            {['1. Prepare', '2. Deploy', '3. Monitor', '4. Verify'].map((phase) => {
              const phaseTasks = hapTasks.filter((t) => t.phase === phase);
              return (
                <div key={phase} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                  <span className="text-xs font-black uppercase tracking-wider text-orange-600 block">
                    {phase}
                  </span>
                  <div className="space-y-1.5">
                    {phaseTasks.map((task) => (
                      <label
                        key={task.id}
                        className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer p-2 rounded-xl hover:bg-white transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => toggleHap(task.id)}
                          className="w-4 h-4 mt-0.5 accent-orange-600 rounded"
                        />
                        <span className={task.done ? 'line-through text-slate-400 font-medium' : 'font-semibold'}>
                          {task.task}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <p className="text-[11px] text-slate-500 px-1">
        Capacity what-if, budget and before/after verification tools were removed: they relied on invented capacities,
        costs and outcomes. They return when validated municipal inventory and cost data are integrated.
      </p>
    </div>
  );
};
