import React, { useState } from 'react';
import { useHealthcare } from '../../context/HealthcareContext.js';
import { useAuth } from '../../context/AuthContext.js';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Building,
  RefreshCw,
  HeartPulse,
  Save,
  Check,
  ArrowRight,
  Info,
  Scale,
  Users,
} from 'lucide-react';

export type FacilityReadinessSection = 'readiness' | 'demand';

interface FacilityReadinessPageProps {
  initialSection?: FacilityReadinessSection;
}

export const FacilityReadinessPage: React.FC<FacilityReadinessPageProps> = ({ initialSection = 'readiness' }) => {
  const { isJudgePreview } = useAuth();
  const { summary, isLoading, apiError, toggleChecklistItem, setActiveHealthcarePage } = useHealthcare();
  const [isUpdating, setIsUpdating] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<FacilityReadinessSection>(initialSection);

  React.useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  if (isLoading) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-800">Loading facility readiness...</p>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <AlertTriangle className="w-6 h-6 text-amber-500" />
        <p className="text-sm font-bold text-slate-900">Facility readiness data unavailable</p>
        <p className="text-xs text-slate-500 max-w-md">
          {apiError || 'Select a monitoring location to load readiness metrics for your facility.'}
        </p>
      </div>
    );
  }

  const readiness = summary.facilityReadiness;
  const metrics = readiness.metrics;
  const isEntered = readiness.isEntered;
  const demandCapacity = summary.demandCapacity;
  const isCapacityEntered = demandCapacity.isCapacityEntered && demandCapacity.availableCapacityBeds !== null;
  const projections = demandCapacity.projected3DayDemand || [];

  const handleToggleCheck = async (id: string, currentVal: boolean) => {
    if (isJudgePreview) {
      setPreviewNotice('Judge Preview is read-only — sign in with an approved institutional account to save changes.');
      return;
    }
    setPreviewNotice(null);
    await toggleChecklistItem(id, !currentVal);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              OPERATIONAL PREPAREDNESS
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                isEntered
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {isEntered ? 'FACILITY ENTERED' : 'CAPACITY NOT YET PROVIDED'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Readiness &amp; Capacity
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
            {readiness.facilityName} • {readiness.organization}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            onClick={() => setActiveHealthcarePage('facility-profile')}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all border border-slate-200"
          >
            <Building className="w-3.5 h-3.5 text-slate-600" />
            <span>Edit Facility Data</span>
          </button>

          <div
            className={`px-4 py-2 rounded-2xl border text-xs font-extrabold flex items-center gap-2 ${
              readiness.overallStatus === 'READY'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : readiness.overallStatus === 'NEEDS ATTENTION'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : readiness.overallStatus === 'NOT ENTERED'
                ? 'bg-slate-100 text-slate-700 border-slate-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {readiness.overallStatus} ({readiness.overallScorePct}%)
            </span>
          </div>
        </div>
      </div>

      {/* Section Switcher: Facility Readiness vs Demand & Capacity */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white rounded-2xl p-2 border border-black/5 shadow-xs">
        {([
          { id: 'readiness', label: 'Facility Readiness Checklist', page: 'facility-readiness' },
          { id: 'demand', label: 'Demand vs Capacity Gap', page: 'demand-capacity' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveSection(tab.id);
              setActiveHealthcarePage(tab.page);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeSection === tab.id
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeSection === 'demand' && (
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-200 shadow-xs space-y-3">
          <h2 className="text-base font-black text-slate-900">Demand vs Capacity Snapshot</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Entered Available Beds</span>
              <span className="text-xl font-black text-slate-900">
                {isCapacityEntered ? demandCapacity.availableCapacityBeds : 'Not entered'}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Capacity Gap</span>
              <span className="text-xl font-black text-slate-900">
                {typeof demandCapacity.capacityGapPatients === 'number'
                  ? `${demandCapacity.capacityGapPatients} patients`
                  : 'Unavailable'}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">3-Day Projections</span>
              <span className="text-xl font-black text-slate-900">{projections.length} days</span>
            </div>
          </div>
          {!isCapacityEntered && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Enter real bed/staff capacity in Facility Profile to evaluate demand gaps. No simulated capacities are generated.
            </p>
          )}
        </section>
      )}

      {/* Unentered Banner */}
      {!isEntered && (
        <div className="p-4 rounded-3xl bg-amber-50/80 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <span className="font-extrabold text-sm text-amber-950">Awaiting Facility Operational Entry</span>
              <p className="text-amber-800 text-xs mt-0.5">
                Hospital emergency inventory, ICU beds, ambulances, and staffing metrics have not been submitted for this shift.
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveHealthcarePage('facility-profile')}
            className="px-4 py-2 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 self-start sm:self-auto transition-all shadow-xs"
          >
            Complete Facility Profile
          </button>
        </div>
      )}

      {/* 5 Core Readiness Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Metric 1: Emergency Beds */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
              Emergency Beds
            </span>
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              {metrics.emergencyCapacity.label}
            </h4>
            <div className="my-2">
              {metrics.emergencyCapacity.current !== null ? (
                <>
                  <span className="text-2xl font-black text-slate-900">{metrics.emergencyCapacity.current}</span>
                  <span className="text-xs font-bold text-slate-400">
                    {' '}
                    / {metrics.emergencyCapacity.total} {metrics.emergencyCapacity.unit}
                  </span>
                </>
              ) : (
                <span className="text-sm font-bold text-amber-700">NOT ENTERED</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {metrics.emergencyCapacity.note}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center text-[10px]">
            <span className="text-slate-400">{metrics.emergencyCapacity.provenance}</span>
            <span
              className={`font-bold ${
                metrics.emergencyCapacity.status === 'READY'
                  ? 'text-emerald-700'
                  : metrics.emergencyCapacity.status === 'NOT ENTERED'
                  ? 'text-slate-500'
                  : 'text-amber-700'
              }`}
            >
              {metrics.emergencyCapacity.status}
            </span>
          </div>
        </div>

        {/* Metric 2: Staff Rostering */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
              Staff Rostering
            </span>
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              {metrics.staffReadiness.label}
            </h4>
            <div className="my-2">
              {metrics.staffReadiness.current !== null ? (
                <>
                  <span className="text-2xl font-black text-emerald-700">{metrics.staffReadiness.current}%</span>
                  <span className="text-xs font-bold text-slate-400"> Rostered</span>
                </>
              ) : (
                <span className="text-sm font-bold text-amber-700">NOT ENTERED</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {metrics.staffReadiness.note}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center text-[10px]">
            <span className="text-slate-400">{metrics.staffReadiness.provenance}</span>
            <span
              className={`font-bold ${
                metrics.staffReadiness.status === 'READY'
                  ? 'text-emerald-700'
                  : metrics.staffReadiness.status === 'NOT ENTERED'
                  ? 'text-slate-500'
                  : 'text-amber-700'
              }`}
            >
              {metrics.staffReadiness.status}
            </span>
          </div>
        </div>

        {/* Metric 3: Cold Saline / Ice Bays */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
              Cold Saline / Bays
            </span>
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              {metrics.heatCarePreparedness.label}
            </h4>
            <div className="my-2">
              {metrics.heatCarePreparedness.current !== null ? (
                <>
                  <span className="text-2xl font-black text-emerald-700">{metrics.heatCarePreparedness.current}</span>
                  <span className="text-xs font-bold text-slate-400"> {metrics.heatCarePreparedness.unit}</span>
                </>
              ) : (
                <span className="text-sm font-bold text-amber-700">NOT ENTERED</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {metrics.heatCarePreparedness.note}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center text-[10px]">
            <span className="text-slate-400">{metrics.heatCarePreparedness.provenance}</span>
            <span
              className={`font-bold ${
                metrics.heatCarePreparedness.status === 'READY'
                  ? 'text-emerald-700'
                  : metrics.heatCarePreparedness.status === 'NOT ENTERED'
                  ? 'text-slate-500'
                  : 'text-amber-700'
              }`}
            >
              {metrics.heatCarePreparedness.status}
            </span>
          </div>
        </div>

        {/* Metric 4: ICU Reserves */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
              ICU Reserves
            </span>
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              {metrics.availableCapacity.label}
            </h4>
            <div className="my-2">
              {metrics.availableCapacity.current !== null ? (
                <>
                  <span className="text-2xl font-black text-amber-700">{metrics.availableCapacity.current}</span>
                  <span className="text-xs font-bold text-slate-400">
                    {' '}
                    / {metrics.availableCapacity.total} {metrics.availableCapacity.unit}
                  </span>
                </>
              ) : (
                <span className="text-sm font-bold text-amber-700">NOT ENTERED</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {metrics.availableCapacity.note}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center text-[10px]">
            <span className="text-slate-400">{metrics.availableCapacity.provenance}</span>
            <span
              className={`font-bold ${
                metrics.availableCapacity.status === 'READY'
                  ? 'text-emerald-700'
                  : metrics.availableCapacity.status === 'NOT ENTERED'
                  ? 'text-slate-500'
                  : 'text-amber-700'
              }`}
            >
              {metrics.availableCapacity.status}
            </span>
          </div>
        </div>

        {/* Metric 5: 108 Ambulances */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
              108 Ambulances
            </span>
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              {metrics.outreachReadiness.label}
            </h4>
            <div className="my-2">
              {metrics.outreachReadiness.current !== null ? (
                <>
                  <span className="text-2xl font-black text-emerald-700">{metrics.outreachReadiness.current}</span>
                  <span className="text-xs font-bold text-slate-400">
                    {' '}
                    / {metrics.outreachReadiness.total} {metrics.outreachReadiness.unit}
                  </span>
                </>
              ) : (
                <span className="text-sm font-bold text-amber-700">NOT ENTERED</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {metrics.outreachReadiness.note}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center text-[10px]">
            <span className="text-slate-400">{metrics.outreachReadiness.provenance}</span>
            <span
              className={`font-bold ${
                metrics.outreachReadiness.status === 'READY'
                  ? 'text-emerald-700'
                  : metrics.outreachReadiness.status === 'NOT ENTERED'
                  ? 'text-slate-500'
                  : 'text-amber-700'
              }`}
            >
              {metrics.outreachReadiness.status}
            </span>
          </div>
        </div>
      </div>

      {/* Demand vs Capacity Summary (merged from DemandCapacityPage) */}
      <div className="space-y-4">
        {!isCapacityEntered && (
          <div className="p-4 rounded-3xl bg-amber-50/80 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <span className="font-extrabold text-sm text-amber-950">CAPACITY NOT YET PROVIDED</span>
                <p className="text-amber-800 text-xs mt-0.5">
                  Hospital operational beds have not been entered by authorized personnel. Expected demand is modelled from synoptic heat risk; available capacity requires facility entry.
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveHealthcarePage('facility-profile')}
              className="px-4 py-2 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 self-start sm:self-auto transition-all shadow-xs"
            >
              Enter Facility Capacity
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase">
                <span>Expected Patient Demand</span>
                <span className="p-2 rounded-xl bg-blue-50 text-blue-600"><Users className="w-4 h-4" /></span>
              </div>
              <div className="my-2">
                <span className="text-3xl font-black text-blue-700 tracking-tight">
                  {demandCapacity.expectedDemandPatients ?? '—'}
                </span>
                <span className="text-xs font-bold text-slate-400"> patients / day</span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Surge Status: <span className="font-bold text-blue-800">{demandCapacity.expectedDemandLevel || 'Not available'}</span>
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Source</span>
              <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">MODELLED</span>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase">
                <span>Available Emergency Beds</span>
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck className="w-4 h-4" /></span>
              </div>
              <div className="my-2">
                {isCapacityEntered ? (
                  <>
                    <span className="text-3xl font-black text-emerald-700 tracking-tight">
                      {demandCapacity.availableCapacityBeds}
                    </span>
                    <span className="text-xs font-bold text-slate-400"> beds</span>
                  </>
                ) : (
                  <span className="text-lg font-bold text-amber-700 tracking-tight block">Not Entered</span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium">
                {isCapacityEntered
                  ? `Updated ${demandCapacity.lastCapacityUpdate || '—'} by ${demandCapacity.updatedBy || 'Staff'}`
                  : 'Awaiting entry from hospital clinical roster'}
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Source</span>
              <span
                className={`font-bold px-2 py-0.5 rounded-md border ${
                  isCapacityEntered
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : 'text-amber-700 bg-amber-50 border-amber-200'
                }`}
              >
                {demandCapacity.capacityProvenance}
              </span>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase">
                <span>Capacity Gap</span>
                <span className="p-2 rounded-xl bg-rose-50 text-rose-600"><Scale className="w-4 h-4" /></span>
              </div>
              <div className="my-2">
                {demandCapacity.capacityGapPatients !== null ? (
                  <>
                    <span
                      className={`text-3xl font-black tracking-tight ${
                        demandCapacity.capacityGapPatients > 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {demandCapacity.capacityGapPatients > 0 ? `-${demandCapacity.capacityGapPatients}` : 'Balanced'}
                    </span>
                    <span className="text-xs font-bold text-slate-400">
                      {demandCapacity.capacityGapPatients > 0 ? ' patient deficit' : ''}
                    </span>
                  </>
                ) : (
                  <span className="text-lg font-bold text-amber-700 tracking-tight block">Not Entered</span>
                )}
              </div>
              <p className="text-xs font-semibold text-slate-600">{demandCapacity.capacityGapStatus}</p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Calculation</span>
              <span className="font-semibold text-slate-600">Demand vs Capacity</span>
            </div>
          </div>
        </div>

        {projections.length > 0 && (
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between pb-2 border-b border-slate-100 gap-2">
              <h3 className="text-sm font-bold text-slate-900">Demand vs Capacity Projection</h3>
              <span className="text-[11px] text-slate-400 font-medium">Modelled Demand vs Facility Capacity</span>
            </div>
            <div className="space-y-3">
              {projections.map((p, idx) => {
                const demandPct = Math.min(100, p.demand === null ? 0 : Math.round((p.demand / 150) * 100));
                const hasCap = p.capacity !== null;
                const capacityPct = hasCap ? Math.min(100, Math.round(((p.capacity as number) / 150) * 100)) : 0;
                const hasDeficit = p.gap !== null && p.gap > 0;
                return (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                    <div className="flex flex-wrap items-center justify-between mb-2 gap-2 text-xs">
                      <span className="font-bold text-slate-800">{p.day}</span>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-blue-700 font-bold">Demand: {p.demand ?? '—'}</span>
                        <span className="text-emerald-700 font-bold">Capacity: {hasCap ? `${p.capacity} beds` : 'Not Entered'}</span>
                        <span
                          className={`font-black px-2 py-0.5 rounded-full text-[10px] ${
                            !hasCap ? 'bg-amber-100 text-amber-800' : hasDeficit ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {!hasCap ? 'NOT ENTERED' : hasDeficit ? `Deficit: -${p.gap}` : 'Balanced'}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="w-16">Demand:</span>
                        <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-600 rounded-full" style={{ width: `${demandPct}%` }} />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="w-16">Capacity:</span>
                        <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${hasCap ? 'bg-emerald-600' : 'bg-slate-300'}`} style={{ width: `${capacityPct}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Protocol Verification Checklist */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        {previewNotice && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            {previewNotice}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 mb-4 gap-2">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              OPERATIONAL PROTOCOL VERIFICATION
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Heatwave Resuscitation & Facility Checklist
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Authorized clinical supervisors can toggle items in real-time. Changes automatically recalibrate preparedness scores.
            </p>
          </div>

          <button
            onClick={() => setActiveHealthcarePage('facility-profile')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold self-start sm:self-auto transition-all"
          >
            <Building className="w-3.5 h-3.5" />
            <span>Update All Facility Resources</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {readiness.checklist.map((item) => (
            <div
              key={item.id}
              onClick={() => handleToggleCheck(item.id, item.isReady)}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                item.isReady
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-lg border flex items-center justify-center mt-0.5 shrink-0 transition-all ${
                  item.isReady
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-slate-300'
                }`}
              >
                {item.isReady && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-0.5">
                  {item.category}
                </span>
                <p className="text-xs font-semibold leading-relaxed">{item.item}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
