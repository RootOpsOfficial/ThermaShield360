import React, { useState } from 'react';
import { fmtInt, fmtThousands, fmtSignedPct, fmtOrNA } from '../../lib/fmt.js';
import { useHealthcare } from '../../context/HealthcareContext.js';
import {
  Activity,
  Calendar,
  Thermometer,
  TrendingUp,
  AlertTriangle,
  Info,
  Clock,
  ShieldAlert,
  ArrowRight,
} from 'lucide-react';

export type HealthForecastSection = 'forecast' | 'trend';

interface HealthForecastPageProps {
  initialSection?: HealthForecastSection;
}

export const HealthForecastPage: React.FC<HealthForecastPageProps> = ({ initialSection = 'forecast' }) => {
  const { summary, isLoading, apiError, currentLocation, setActiveHealthcarePage } = useHealthcare();
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<HealthForecastSection>(initialSection);

  React.useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  if (isLoading) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-800">Loading health forecast...</p>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-8 shadow-xs flex flex-col items-center justify-center min-h-[320px] text-center gap-3">
        <AlertTriangle className="w-6 h-6 text-amber-500" />
        <p className="text-sm font-bold text-slate-900">Health impact forecast unavailable</p>
        <p className="text-xs text-slate-500 max-w-md">
          {apiError || 'Select a monitoring location to load the 3–5 day health impact forecast.'}
        </p>
      </div>
    );
  }

  const outlook = summary.fiveDayOutlook || [];
  const selectedDay = outlook[selectedDayIndex] || outlook[0];

  // Real diurnal hourly WBGT series merged from RiskTrendPage
  const DIURNAL_LABELS: Record<string, { label: string; color: string }> = {
    Low: { label: 'Low', color: 'bg-emerald-500' },
    Moderate: { label: 'Moderate', color: 'bg-amber-400' },
    High: { label: 'High', color: 'bg-orange-500' },
    Extreme: { label: 'Extreme', color: 'bg-rose-600' },
  };
  const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`;
  const diurnalHours = (summary.diurnal || [])
    .filter((h): h is typeof h & { wbgt: number } => h.wbgt !== null)
    .map((h) => ({
      time: hourLabel(h.hour),
      temp: h.temp,
      wbgt: Math.round(h.wbgt * 10) / 10,
      label: DIURNAL_LABELS[h.riskLevel]?.label ?? h.riskLevel,
      color: DIURNAL_LABELS[h.riskLevel]?.color ?? 'bg-slate-400',
      alert: `Calculated heat-stress category: ${h.riskLevel}`,
      peak: false,
    }));
  const maxWbgt = diurnalHours.reduce((m, h) => Math.max(m, h.wbgt), -Infinity);
  diurnalHours.forEach((h) => { h.peak = h.wbgt === maxWbgt; });

  const clinicalStages = [
    {
      stage: 'Stage 1: Heat Rash & Cramps',
      wbgt: '26.0°C – 28.5°C',
      symptoms: 'Prickly heat, heavy perspiration, painful muscle spasms in calves/abdomen.',
      intervention: 'Rest in shade, oral fluids with sodium/electrolytes.',
      urgency: 'Outpatient Triage',
      color: 'border-amber-300 bg-amber-50/60 text-amber-900',
    },
    {
      stage: 'Stage 2: Heat Exhaustion',
      wbgt: '28.5°C – 30.5°C',
      symptoms: 'Profuse sweating, weakness, cold pale clammy skin, tachycardia, dizziness.',
      intervention: 'Active fan misting, elevate legs, cold oral rehydration, core temp check.',
      urgency: 'Immediate ER Bed',
      color: 'border-orange-300 bg-orange-50/60 text-orange-950',
    },
    {
      stage: 'Stage 3: Clinical Heatstroke',
      wbgt: '> 30.5°C Sustained',
      symptoms: 'Core body temp > 40°C (104°F), altered mental status, confusion, hot dry or wet skin, seizure/coma.',
      intervention: 'Medical emergency! Rapid ice-water immersion or cold saline IV infusion.',
      urgency: 'Resuscitation Bay',
      color: 'border-rose-400 bg-rose-50/70 text-rose-950',
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-xl border border-black/5 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              HEAT & HEALTH FORECAST
            </span>
            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
              MODELLED HEALTH-RISK ESTIMATE
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Forecast &amp; Trend
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
            3–5 day health impact outlook &amp; diurnal risk trajectory combining Open-Meteo model weather, WBGT/UTCI, and demographic vulnerability.
          </p>
        </div>

        <button
          onClick={() => setActiveHealthcarePage('facility-readiness')}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition-all shrink-0 self-start sm:self-center"
        >
          <span>Readiness &amp; Capacity</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Section Switcher: 5-Day Forecast vs Diurnal Risk Trend */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white rounded-2xl p-2 border border-black/5 shadow-xs">
        {([
          { id: 'forecast', label: '5-Day Health Forecast', page: 'forecast' },
          { id: 'trend', label: 'Diurnal WBGT Risk Trend', page: 'risk-trend' },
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

      {activeSection === 'trend' && (
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-200 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-black text-slate-900">Diurnal WBGT Trajectory — {currentLocation.shortName}</h2>
              <p className="text-xs text-slate-500">Hourly calculated WBGT stress curve highlighting peak physiological exposure window.</p>
            </div>
            <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
              {diurnalHours.length} Hourly Points
            </span>
          </div>
          {diurnalHours.length === 0 ? (
            <p className="text-xs text-slate-500">Hourly diurnal WBGT series is currently unavailable for this location.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
              {diurnalHours.map((h) => (
                <div
                  key={h.time}
                  className={`p-3 rounded-2xl border text-xs ${
                    h.peak ? 'bg-rose-50 border-rose-300 ring-1 ring-rose-300' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="font-bold text-slate-700 flex items-center justify-between">
                    <span>{h.time}</span>
                    {h.peak && <span className="text-[9px] font-black text-rose-700">PEAK</span>}
                  </div>
                  <div className="text-lg font-black text-slate-900 mt-0.5">{h.wbgt}°C</div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-1">
                    <span className={`w-2 h-2 rounded-full ${h.color}`} />
                    <span>{h.label}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5-Day Horizontal Selection Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {outlook.map((day, idx) => {
          const isSelected = selectedDayIndex === idx;
          return (
            <button
              key={idx}
              onClick={() => setSelectedDayIndex(idx)}
              className={`p-4 rounded-3xl border text-left transition-all relative overflow-hidden ${
                isSelected
                  ? 'bg-white border-emerald-500 shadow-md ring-2 ring-emerald-500/20'
                  : 'bg-white/80 hover:bg-white border-slate-200/80 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  {day.dayName}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">
                  {day.date.split('-').slice(1).join('/')}
                </span>
              </div>

              <div className="flex items-baseline gap-1 my-1">
                <span className="text-2xl font-black text-slate-900 tracking-tight">{day.tempMax}°C</span>
                <span className="text-xs font-bold text-slate-400">/ {day.tempMin}°C</span>
              </div>

              <div className="mt-2 flex flex-col gap-1">
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded-full inline-block text-center ${
                    day.healthRisk === 'Critical'
                      ? 'bg-rose-100 text-rose-800'
                      : day.healthRisk === 'High'
                      ? 'bg-orange-100 text-orange-800'
                      : day.healthRisk === 'Moderate'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {day.healthRisk} Risk
                </span>
                <span className="text-[10px] text-rose-700 font-bold text-center">
                  {day.hospitalizationIncreasePct === null ? 'Admissions: n/a' : `${fmtSignedPct(day.hospitalizationIncreasePct)} Admissions`}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Detailed Forecast Panel for Selected Day */}
      {selectedDay && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Main Clinical Breakdown (8 Cols) */}
          <div className="lg:col-span-8 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 gap-2">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Detailed Medical Impact • {selectedDay.dayName} ({selectedDay.date})
                </span>
                <h3 className="text-lg font-black text-slate-900 mt-0.5">
                  Clinical Heat-Stress Profile
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1 text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-xl">
                  <Clock className="w-3.5 h-3.5 text-orange-600" />
                  Peak Stress: {fmtOrNA(selectedDay.peakHours)}
                </span>
              </div>
            </div>

            {/* Metric Comparison Badges */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                  Max Ambient Temp
                </span>
                <span className="text-xl font-black text-slate-900 mt-0.5 block">
                  {selectedDay.tempMax}°C
                </span>
                <span className="text-[10px] text-slate-500 font-medium">Surface reading</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-orange-50/60 border border-orange-200/60">
                <span className="text-[10px] font-black text-orange-800 uppercase tracking-wider block">
                  Wet Bulb (WBGT)
                </span>
                <span className="text-xl font-black text-orange-900 mt-0.5 block">
                  {selectedDay.wbgt}°C
                </span>
                <span className="text-[10px] text-orange-700 font-medium">Physiological evaporative limit</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-rose-50/60 border border-rose-200/60">
                <span className="text-[10px] font-black text-rose-800 uppercase tracking-wider block">
                  UTCI Heat Stress
                </span>
                <span className="text-xl font-black text-rose-900 mt-0.5 block">
                  {selectedDay.utci}°C
                </span>
                <span className="text-[10px] text-rose-700 font-medium">Universal Thermal Index</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200/60">
                <span className="text-[10px] font-black text-blue-800 uppercase tracking-wider block">
                  Admission Surge
                </span>
                <span className="text-xl font-black text-blue-900 mt-0.5 block">
                  {fmtSignedPct(selectedDay.hospitalizationIncreasePct)}
                </span>
                <span className="text-[10px] text-blue-700 font-medium">No validated hospitalization model</span>
              </div>
            </div>

            {/* Clinical Synopsis & Expected Symptoms */}
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Clinical Synopsis
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  {selectedDay.clinicalNotes}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl border border-slate-100 bg-white shadow-2xs">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                    Primary Emergency Presentations
                  </span>
                  <ul className="space-y-1 text-slate-700 font-medium list-disc list-inside">
                    <li>Heat syncope & dehydration dizziness</li>
                    <li>Severe muscle spasms (heat cramps)</li>
                    <li>Hyperthermia with altered sensorium</li>
                    <li>Exacerbation of ischemic heart conditions</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-100 bg-white shadow-2xs">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                    Recommended Triage Protocols
                  </span>
                  <ul className="space-y-1 text-slate-700 font-medium list-disc list-inside">
                    <li>Pre-chill IV normal saline to 4°C</li>
                    <li>Oral rehydration solution at intake desk</li>
                    <li>Continuous core temperature monitoring</li>
                    <li>Rapid evaporative fan misting setup</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Model Provenance & Decision Support (4 Cols) */}
          <div className="lg:col-span-4 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  DECISION CONFIDENCE
                </span>
                <h4 className="text-base font-bold text-slate-900 mt-1">
                  Health Model Provenance
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Not calibrated against historical health outcomes: no validated outcome dataset is connected.
                </p>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-600 font-medium">Weather Ingest</span>
                  <span className="font-bold text-slate-900">Open-Meteo (model analysis)</span>
                </div>

                <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-600 font-medium">Health Signal</span>
                  <span className="font-bold text-amber-700">Modelled Estimate</span>
                </div>

                <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-600 font-medium">Confidence Score</span>
                  <span className="font-bold text-slate-500">Not available</span>
                </div>

                <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-600 font-medium">Target Location</span>
                  <span className="font-bold text-slate-900">{currentLocation?.shortName || 'Selected location'}</span>
                </div>
              </div>

              <div className="p-3 bg-amber-50/80 border border-amber-200/80 rounded-2xl text-[11px] text-amber-950 font-medium leading-relaxed">
                <strong>Data Notice:</strong> This forecast presents epidemiological heat-health signals designed for hospital surge preparedness. It is not an individual patient diagnostic tool.
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100">
              <button
                onClick={() => setActiveHealthcarePage('risk-areas')}
                className="w-full py-2.5 px-4 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-2"
              >
                <span>Examine High-Risk Wards</span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Diurnal Heat Exposure Curve (merged from RiskTrendPage) */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 mb-4 gap-2">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-orange-600">
              OPERATIONAL WINDOW
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Today&apos;s Diurnal Heat Exposure Curve
            </h3>
          </div>
          <span className="text-xs font-bold text-rose-700 bg-rose-50 px-3 py-1 rounded-xl border border-rose-200">
            {diurnalHours.length ? `Peak calculated WBGT: ${diurnalHours.find((h) => h.peak)?.time}` : 'Hourly data not available'}
          </span>
        </div>

        {diurnalHours.length === 0 ? (
          <p className="text-sm text-slate-500 font-medium">NOT AVAILABLE — no validated hourly forecast for this location.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-7 gap-3">
            {diurnalHours.map((h, i) => (
              <div
                key={i}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all ${
                  h.peak
                    ? 'bg-rose-50/60 border-rose-200 ring-1 ring-rose-400/30'
                    : 'bg-slate-50/80 border-slate-100'
                }`}
              >
                <div>
                  <div className="flex items-center gap-1 text-xs font-bold mb-1 text-slate-600">
                    <Clock className="w-3 h-3 text-slate-400" />
                    {h.time}
                  </div>
                  <div className="my-1">
                    <span className="text-lg font-black text-slate-900">{h.temp}°C</span>
                    <span className="text-[10px] text-slate-400 block font-medium">WBGT {h.wbgt}°C</span>
                  </div>
                  <div className="flex items-center gap-1.5 my-1.5">
                    <span className={`w-2 h-2 rounded-full ${h.color}`} />
                    <span className="text-[10px] font-extrabold text-slate-700">{h.label}</span>
                  </div>
                </div>
                <p className="text-[10px] text-slate-500 leading-snug mt-2 pt-2 border-t border-black/5">
                  {h.alert}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Clinical Heat-Illness Escalation Hierarchy */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        <div className="pb-3 border-b border-slate-100 mb-4">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            TRIAGE STANDARDS
          </span>
          <h3 className="text-base font-bold text-slate-900 mt-0.5">
            Clinical Heat-Illness Escalation Hierarchy
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            General physiological reference thresholds for hospital triage planning.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {clinicalStages.map((stage, idx) => (
            <div
              key={idx}
              className={`p-5 rounded-3xl border flex flex-col justify-between shadow-xs ${stage.color}`}
            >
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-black/5 mb-3">
                  <span className="text-[11px] font-black uppercase tracking-wider">{stage.urgency}</span>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-white/70 border border-black/5">
                    {stage.wbgt}
                  </span>
                </div>
                <h4 className="text-base font-extrabold text-slate-900 mb-2">{stage.stage}</h4>
                <div className="space-y-2 text-xs">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider opacity-70 block">Signs &amp; Symptoms:</span>
                    <p className="font-medium mt-0.5">{stage.symptoms}</p>
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider opacity-70 block">Emergency Intervention:</span>
                    <p className="font-bold mt-0.5">{stage.intervention}</p>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
