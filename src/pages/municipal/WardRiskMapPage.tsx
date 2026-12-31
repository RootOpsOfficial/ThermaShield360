import React, { useMemo, useState } from 'react';
import { fmtInt } from '../../lib/fmt.js';
import { useMunicipal } from '../../context/MunicipalContext.js';
import { ThermalRiskMap } from '../../components/maps/ThermalRiskMap.js';
import { PuneWardMap } from '../../components/PuneWardMap.js';
import { MunicipalWardRealMap } from '../../components/municipal/MunicipalWardRealMap.js';
import { NoValidatedFeed } from '../../components/disaster/NoValidatedFeed.js';
import { WardDetailModal } from '../../components/WardDetailModal.js';
import { MunicipalRiskLevel } from '../../types/municipal.js';
import {
  Flame,
  Thermometer,
  Users,
  ArrowRight,
  Maximize2,
  Layers,
  ShieldAlert,
  Map as MapIcon,
  Boxes,
  Activity,
} from 'lucide-react';

const RISK_BADGE_CLASS: Record<MunicipalRiskLevel, string> = {
  Critical: 'bg-rose-100 text-rose-700 border border-rose-200',
  High: 'bg-orange-100 text-orange-700 border border-orange-200',
  Developing: 'bg-amber-100 text-amber-700 border border-amber-200',
  Normal: 'bg-emerald-100 text-emerald-700 border border-emerald-200',
  Unknown: 'bg-slate-100 text-slate-600 border border-slate-200',
};

export type WardRiskMapViewMode = 'map' | 'gap';

interface WardRiskMapPageProps {
  initialView?: WardRiskMapViewMode;
}

export const WardRiskMapPage: React.FC<WardRiskMapPageProps> = ({ initialView = 'map' }) => {
  const { summary, wards, selectedWard, setSelectedWard, setActiveMunicipalPage } = useMunicipal();
  const [filterRisk, setFilterRisk] = useState<string>('All');
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  // Default view: free ThermalRiskMap live heat grid with ward centroids (zero Google Maps key)
  const [mapView, setMapView] = useState<'thermal' | 'boundaries' | 'vector'>('thermal');
  const [activeTab, setActiveTab] = useState<WardRiskMapViewMode>(initialView);

  React.useEffect(() => {
    setActiveTab(initialView);
  }, [initialView]);

  const activeWard = selectedWard || (wards.length > 0 ? wards[0] : null);

  const filteredWards = useMemo(
    () => (filterRisk === 'All' ? wards : wards.filter((w) => w.riskLevel === filterRisk)),
    [wards, filterRisk]
  );

  // Sort capacity table rows by live calculated risk score (highest first)
  const sortedTableWards = useMemo(
    () => [...filteredWards].sort((a, b) => (b.riskScore ?? -1) - (a.riskScore ?? -1)),
    [filteredWards]
  );

  const handleSelectWardId = (wardId: string) => {
    const matched = wards.find((w) => w.id === wardId);
    if (matched) setSelectedWard(matched);
  };

  if (wards.length === 0) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 shadow-xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-orange-600 bg-orange-50 px-2 py-0.5 rounded-md border border-orange-200">
            SPATIAL RISK &amp; CAPACITY
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
            Ward Risk &amp; Capacity
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            Live thermal stress map and honest ward capacity readiness
          </p>
        </div>

        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs">
          <ThermalRiskMap role="municipal" showWards heightClass="h-[420px]" />
        </div>

        <NoValidatedFeed
          title="Ward risk & protection gap"
          note="Not available — awaiting live weather observation or validated ward-level data."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 shadow-xs">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-orange-600 bg-orange-50 px-2 py-0.5 rounded-md border border-orange-200">
            WHERE IS THE PROBLEM?
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
            Ward Risk &amp; Capacity
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            Spatial thermal stress, ward WBGT levels, and honest registered asset capacity
          </p>
        </div>

        {/* Quick Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {['All', 'Critical', 'High', 'Developing', 'Normal'].map((lvl) => (
            <button
              key={lvl}
              onClick={() => setFilterRisk(lvl)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                filterRisk === lvl
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      {/* Sub-route switcher: Ward Risk Map vs Protection Gap */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white rounded-2xl p-2 border border-black/5 shadow-xs">
        {([
          { id: 'map', label: 'Ward Risk Map', page: 'ward-risk-map' },
          { id: 'gap', label: 'Protection Gap & Capacity', page: 'protection-gap' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setActiveMunicipalPage(tab.page);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'gap' && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-3xl p-4 sm:p-5 text-xs text-amber-950 space-y-1">
          <p className="font-black uppercase tracking-wider text-[10px] text-amber-800">Protection Gap Summary</p>
          <p>
            Monitoring {wards.length} ward(s). Verified municipal cooling-centre and water-point asset gaps require live asset-registry feeds; unverified gaps are never invented or shown as zero.
          </p>
        </section>
      )}

      {/* Main Grid: Map (8 Cols) + Decision Side Panel (4 Cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-orange-600" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Municipal Ward Heat Intensity &amp; Boundaries
              </h2>
            </div>
            <span className="text-[11px] font-medium text-slate-400">
              Showing {filteredWards.length} of {wards.length} Wards
            </span>
          </div>

          {/* View mode toggle: Live Heat Grid (default) / Ward Boundaries / Vector Schematic */}
          <div className="flex items-center gap-1.5 mb-3 overflow-x-auto">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
              <button
                onClick={() => setMapView('thermal')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap ${
                  mapView === 'thermal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Live Heat Grid</span>
              </button>
              <button
                onClick={() => setMapView('boundaries')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap ${
                  mapView === 'boundaries' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Ward Boundaries</span>
              </button>
              <button
                onClick={() => setMapView('vector')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap ${
                  mapView === 'vector' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Boxes className="w-3.5 h-3.5" />
                <span>Vector Schematic</span>
              </button>
            </div>
          </div>

          {mapView === 'thermal' ? (
            <ThermalRiskMap
              role="municipal"
              showWards
              heightClass="h-[420px]"
              onSelectWardId={handleSelectWardId}
            />
          ) : mapView === 'boundaries' ? (
            <MunicipalWardRealMap
              wards={filteredWards}
              selectedWardId={activeWard?.id}
              onSelectWard={(w) => setSelectedWard(w)}
              heightClass="h-[420px]"
            />
          ) : (
            <PuneWardMap
              wards={filteredWards}
              selectedWardId={activeWard?.id}
              onSelectWard={(ward) => setSelectedWard(ward)}
              compact={false}
            />
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Click any ward on the map or table below to inspect immediate decision indicators.</span>
            <span className="text-[11px] font-semibold text-emerald-600">
              {mapView === 'thermal'
                ? 'Free Basemap · Live Spatial Heat Grid'
                : mapView === 'boundaries'
                ? 'Real Basemap · OpenStreetMap'
                : 'Vector Schematic View'}
            </span>
          </div>
        </div>

        {/* Decision Side Panel */}
        <div className="lg:col-span-4 space-y-4">
          {activeWard ? (
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  SELECTED WARD
                </span>
                <span
                  className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full ${
                    RISK_BADGE_CLASS[activeWard.riskLevel] || RISK_BADGE_CLASS.Unknown
                  }`}
                >
                  {activeWard.riskLevel} Risk
                </span>
              </div>

              <div>
                <h3 className="text-xl font-black text-slate-900 tracking-tight leading-snug">
                  {activeWard.name}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  {activeWard.zone} • Population: {fmtInt(activeWard.population)}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-orange-100 text-orange-700">
                    <Flame className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Heat Risk Level</span>
                    <p className="text-sm font-black text-slate-800">
                      {activeWard.riskLevel} ({activeWard.riskScore}/100)
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Temp</span>
                  <p className="text-sm font-bold text-slate-800">
                    {Number.isFinite(activeWard.temp) ? `${activeWard.temp}°C` : '—'}
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                <div className="flex items-center gap-2 mb-1">
                  <Thermometer className="w-4 h-4 text-orange-600" />
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Thermal Stress</span>
                </div>
                <p className="text-xs font-bold text-slate-900 leading-snug">
                  {activeWard.thermalStress}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                <div className="flex items-center gap-2 mb-1">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Vulnerable Exposure</span>
                </div>
                <p className="text-xs font-bold text-slate-900 leading-snug">
                  {activeWard.vulnerableExposure}
                </p>
              </div>

              <div className="p-3.5 bg-rose-50/70 border border-rose-200/80 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-700" />
                    <span className="text-[10px] font-bold text-rose-700 uppercase">Protection Gap</span>
                  </div>
                  <span className="text-xs font-extrabold text-rose-700">
                    {fmtInt(activeWard.protectionGap)}
                  </span>
                </div>
                <div className="w-full bg-rose-200/60 rounded-full h-2 mt-2 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, activeWard.fulfillmentPct ?? 0)}%` }}
                  ></div>
                </div>
                <div className="flex justify-between text-[10px] text-slate-500 mt-1.5">
                  <span>Registered capacity: {fmtInt(activeWard.capacity)}</span>
                  <span>Demand: {fmtInt(activeWard.demand)}</span>
                </div>
              </div>

              <div className="p-3.5 bg-blue-50/70 border border-blue-200/80 rounded-2xl">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
                  Recommended Action
                </span>
                <p className="text-xs font-semibold text-slate-900 mt-1 leading-snug">
                  {activeWard.recommendedAction}
                </p>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  onClick={() => setIsDetailOpen(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>View Additional Details</span>
                </button>
                <button
                  onClick={() => setActiveMunicipalPage('recommended-actions')}
                  className="w-full py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 transition-all"
                >
                  <span>Dispatch Interventions</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 text-center text-slate-400 text-xs">
              Select a ward on the map to inspect indicators.
            </div>
          )}
        </div>
      </div>

      {/* Merged Protection Gap & Registered Capacity Section (previously ProtectionGapPage) */}
      <section className="space-y-4">
        <div className="bg-white/80 border border-black/5 rounded-3xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                PROTECTION CAPACITY READINESS
              </span>
              <h2 className="text-xl font-extrabold text-slate-900 mt-1">
                Protection Gap &amp; Registered Capacity
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Demand, capacity, and protection gap require a validated municipal inventory and demand model.
                Only registered-asset capacity entered in the database and calculated ward heat stress are shown below.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <NoValidatedFeed
            title="Protection demand"
            note="Not available — no validated demand model integrated"
          />
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              Registered capacity
            </div>
            <div className="text-xl font-black text-slate-900">
              {fmtInt(summary?.totalCapacity ?? null)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Sum of daily capacities stated on active registered assets
            </div>
          </div>
          <NoValidatedFeed
            title="Protection gap"
            note="Not available — demand unknown (municipal inventory unavailable)"
          />
        </div>

        <div className="overflow-x-auto bg-white rounded-3xl border border-slate-200/80 shadow-xs">
          <table className="w-full text-xs">
            <caption className="text-left p-4 pb-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Ward heat stress &amp; registered capacity (calculated WBGT; ward profile is an unverified project estimate)
            </caption>
            <thead>
              <tr className="text-slate-500 text-[10px] uppercase border-b border-slate-100 bg-slate-50/70">
                <th className="p-3 text-left">Ward</th>
                <th className="p-3 text-right">WBGT</th>
                <th className="p-3 text-right">Risk</th>
                <th className="p-3 text-right">Registered capacity</th>
              </tr>
            </thead>
            <tbody>
              {sortedTableWards.map((w) => {
                const isSelected = activeWard?.id === w.id;
                return (
                  <tr
                    key={w.id}
                    onClick={() => setSelectedWard(w)}
                    className={`border-t border-slate-100 cursor-pointer transition-colors ${
                      isSelected ? 'bg-orange-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="p-3 font-semibold text-slate-900">
                      <span>{w.name}</span>
                      {w.zone && (
                        <span className="ml-2 text-[10px] font-medium text-slate-400">
                          {w.zone}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right font-semibold text-slate-700">
                      {w.wbgt !== null && Number.isFinite(w.wbgt) ? `${w.wbgt}°C` : '—'}
                    </td>
                    <td className="p-3 text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          RISK_BADGE_CLASS[w.riskLevel] || RISK_BADGE_CLASS.Unknown
                        }`}
                      >
                        {w.riskLevel} ({w.riskScore})
                      </span>
                    </td>
                    <td className="p-3 text-right font-semibold text-slate-700">
                      {fmtInt(w.capacity)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Progressive Disclosure Modal for Additional Ward Details */}
      <WardDetailModal
        ward={activeWard}
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        onActionClick={() => {
          setIsDetailOpen(false);
          setActiveMunicipalPage('recommended-actions');
        }}
      />
    </div>
  );
};
