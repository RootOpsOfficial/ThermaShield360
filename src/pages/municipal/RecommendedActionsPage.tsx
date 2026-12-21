import React, { useState } from 'react';
import { useMunicipal } from '../../context/MunicipalContext.js';
import { MunicipalActionItem } from '../../types/municipal.js';
import {
  ListChecks,
  Sparkles,
  DollarSign,
  FileText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowRight,
  Plus,
  Minus,
  Check,
  RotateCcw,
} from 'lucide-react';

export const RecommendedActionsPage: React.FC = () => {
  const { actions, updateActionStatus } = useMunicipal();
  const [activeTab, setActiveTab] = useState<'actions' | 'hap'>('actions');
  const [statusFilter, setStatusFilter] = useState<string>('All');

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

  // Filter actions
  const filteredActions = statusFilter === 'All'
    ? actions
    : actions.filter((a) => a.status === statusFilter);

  const statuses = ['Suggested', 'Review', 'Approved', 'In Progress', 'Completed'];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
            OPERATIONAL RESPONSE COMMAND
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
            Recommended Actions
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Prioritized operational interventions and decision tools for municipal field teams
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
              Showing {filteredActions.length} Actions
            </span>
          </div>

          {/* Action Cards (Answering WHAT, WHERE, WHEN, WHY) */}
          <div className="space-y-3">
            {filteredActions.map((item) => {
              const isCritical = item.priority === 'CRITICAL';
              const isHigh = item.priority === 'HIGH';

              return (
                <div
                  key={item.id}
                  className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-start justify-between gap-5 transition-all hover:border-slate-300"
                >
                  <div className="flex-1 space-y-3">
                    {/* Header badge & Ward */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                          isCritical
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : isHigh
                            ? 'bg-orange-100 text-orange-700 border border-orange-200'
                            : 'bg-blue-100 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {item.priority}
                      </span>
                      <span className="text-sm font-extrabold text-slate-900">
                        {item.ward}
                      </span>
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
                          {item.ward} Primary Transit & Market Nodes
                        </p>
                      </div>

                      <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          WHEN
                        </span>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {item.time} (Peak Solar & Thermal Window)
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
                      onChange={(e) => updateActionStatus(item.id, e.target.value as any)}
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
        </div>
      )}

      {/* TAB 4: HEAT ACTION PLAN (1. Prepare, 2. Deploy, 3. Monitor, 4. Verify) */}
      {activeTab === 'hap' && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-lg font-bold text-slate-900">
              Municipal Heat Action Plan Protocols
            </h2>
            <p className="text-xs text-slate-500">
              Four standardized operational stages conforming to NDMA & IMD guidelines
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
