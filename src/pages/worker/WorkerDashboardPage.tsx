import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCitizen } from '../../context/CitizenContext.js';
import { useAuth, OnboardingPayload, UserProfile } from '../../context/AuthContext.js';
import { supabase } from '../../lib/supabase.js';
import { OfficialImdSachetCard } from '../../components/data/OfficialImdSachetCard.js';
import { AiInsightButton } from '../../components/ai/AiInsightButton.js';
import { ThermalRiskMap } from '../../components/maps/ThermalRiskMap.js';
import { ALL_LOCATIONS } from '../../data/allLocations.js';
import { WeatherHourly } from '../../types.js';
import {
  HardHat,
  ThermometerSun,
  Sun,
  Wind,
  Droplets,
  Gauge,
  AlertTriangle,
  RefreshCw,
  MapPin,
  Navigation,
  Search,
  Clock,
  ShieldAlert,
  Info,
  Briefcase,
  CalendarRange,
  Map as MapIcon,
} from 'lucide-react';

type WorkerUserWithOptionalOnboarding = UserProfile & Partial<OnboardingPayload>;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function formatMetric(value: number | null | undefined, digits = 1, suffix = ''): string {
  if (!isFiniteNumber(value)) return '—';
  return `${value.toFixed(digits)}${suffix}`;
}

function formatHourLabel(item: WeatherHourly): string {
  if (item.time) {
    const parsed = new Date(item.time);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      });
    }
  }
  if (isFiniteNumber(item.hour)) {
    const h = ((Math.floor(item.hour) % 24) + 24) % 24;
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:00 ${suffix}`;
  }
  return '—';
}

interface ReferenceGuidance {
  bandLabel: string;
  toneClass: string;
  badgeClass: string;
  summary: string;
  actions: string[];
}

function getGeneralReferenceGuidance(wbgt: number): ReferenceGuidance {
  if (wbgt >= 32) {
    return {
      bandLabel: 'Extreme Heat Stress Band (WBGT ≥ 32.0°C)',
      toneClass: 'bg-red-50 border-red-200 text-red-950',
      badgeClass: 'bg-red-600 text-white',
      summary:
        'Within the upper NIOSH/ISO 7243 reference range for unacclimatized and heavy outdoor tasks, continuous work carries elevated thermal strain risk.',
      actions: [
        'Consider deferring non-essential heavy outdoor exertion until cooler hours.',
        'Coordinate with site safety supervisors regarding statutory heat advisories and rest-break pauses.',
        'Keep shaded/cooled recovery areas, potable water, and emergency response contacts immediately accessible.',
      ],
    };
  }
  if (wbgt >= 30) {
    return {
      bandLabel: 'High Heat Stress Band (WBGT 30.0 – 31.9°C)',
      toneClass: 'bg-orange-50 border-orange-200 text-orange-950',
      badgeClass: 'bg-orange-600 text-white',
      summary:
        'Reference screening levels suggest elevated exertional heat strain for moderate-to-heavy work in direct sun.',
      actions: [
        'Favor shortened continuous work intervals paired with frequent shaded or cooled recovery breaks.',
        'Encourage regular small-volume drinking water intake and electrolyte replenishment per site health guidance.',
        'Use a buddy check system, especially for newly assigned or unacclimatized workers.',
      ],
    };
  }
  if (wbgt >= 28) {
    return {
      bandLabel: 'Elevated Heat Stress Band (WBGT 28.0 – 29.9°C)',
      toneClass: 'bg-amber-50 border-amber-200 text-amber-950',
      badgeClass: 'bg-amber-500 text-white',
      summary:
        'General occupational reference guidance begins flagging elevated risk for sustained moderate-to-heavy manual labor.',
      actions: [
        'Plan heavier tasks earlier or later in the day when solar load and WBGT are lower.',
        'Provide accessible shade and cool drinking water close to the work zone.',
        'Watch for early heat illness symptoms (dizziness, headache, nausea, heavy fatigue).',
      ],
    };
  }
  if (wbgt >= 25) {
    return {
      bandLabel: 'Moderate Caution Band (WBGT 25.0 – 27.9°C)',
      toneClass: 'bg-yellow-50/70 border-yellow-200 text-yellow-950',
      badgeClass: 'bg-yellow-500 text-white',
      summary:
        'General reference screening indicates lower-to-moderate thermal load, though heavy exertion or PPE can increase heat strain.',
      actions: [
        'Maintain regular hydration and scheduled shade breaks during sustained physical work.',
        'Monitor rising afternoon solar radiation and humidity trends.',
        'Account for protective clothing or unacclimatized staff, which raise effective heat load.',
      ],
    };
  }
  return {
    bandLabel: 'Lower Baseline Band (WBGT < 25.0°C)',
    toneClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
    badgeClass: 'bg-emerald-600 text-white',
    summary:
      'Current modelled WBGT is below typical elevated NIOSH/ISO 7243 screening thresholds for light-to-moderate work.',
    actions: [
      'Continue routine hydration and standard sun protection.',
      'Re-check hourly exposure windows as ambient heat or workload changes.',
      'Follow employer safety protocols if wearing heavy PPE or working near heat-generating equipment.',
    ],
  };
}

function getRiskBadgeStyle(level: string | null | undefined): string {
  switch (level) {
    case 'Extreme':
      return 'bg-red-100 text-red-800 border-red-200';
    case 'High':
      return 'bg-orange-100 text-orange-800 border-orange-200';
    case 'Moderate':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Low':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const WorkerDashboardPage: React.FC = () => {
  const {
    location,
    weatherCurrent,
    weatherHourly,
    weatherForecast,
    thermalCurrent,
    riskCurrent,
    heatwaveStatus,
    isLoading,
    isRefreshing,
    apiError,
    lastUpdatedTime,
    refreshData,
    formatTemp,
    requestGpsLocation,
    setCustomLocation,
  } = useCitizen();
  const { user, isAuthenticated, isJudgePreview } = useAuth();

  const [cityQuery, setCityQuery] = useState('');
  const [onboardingFields, setOnboardingFields] = useState<Partial<OnboardingPayload> | null>(null);
  const autoRequestedGpsRef = useRef(false);

  const hasCoords =
    isFiniteNumber(location.lat) &&
    isFiniteNumber(location.lng) &&
    !(location.lat === 0 && location.lng === 0);

  // Trigger GPS location request once when entering Worker workspace directly while authenticated
  useEffect(() => {
    if (!isAuthenticated || autoRequestedGpsRef.current) return;
    if (!hasCoords && location.gpsStatus === 'idle') {
      autoRequestedGpsRef.current = true;
      requestGpsLocation();
    }
  }, [isAuthenticated, hasCoords, location.gpsStatus, requestGpsLocation]);

  // Read-only fetch of user onboarding occupational fields when an authenticated Supabase token exists
  // Skip completely in Judge Preview mode so zero spurious 401 requests are logged.
  useEffect(() => {
    if (!isAuthenticated || isJudgePreview || !user || !supabase) {
      if (isJudgePreview) {
        setOnboardingFields(null);
      }
      return;
    }
    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (!token || cancelled) return;

        const res = await fetch('/api/auth/onboarding', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || cancelled) return;
        const body = await res.json();
        if (body && typeof body === 'object' && !cancelled) {
          setOnboardingFields(body as Partial<OnboardingPayload>);
        }
      } catch {
        // Silent — occupational onboarding fields are optional enhancements
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isAuthenticated, isJudgePreview, user?.id]);

  const userWithOnboarding = user as WorkerUserWithOptionalOnboarding | null;

  const occupationalDetails = useMemo(() => {
    const items: { label: string; value: string }[] = [];
    const pushIfPresent = (label: string, val: string | undefined | null) => {
      if (typeof val === 'string' && val.trim().length > 0) {
        items.push({ label, value: val.trim() });
      }
    };

    pushIfPresent('Occupation', onboardingFields?.occupation ?? userWithOnboarding?.occupation);
    pushIfPresent('Shift Hours', onboardingFields?.work_hours ?? userWithOnboarding?.work_hours);
    pushIfPresent('Peak Sun Window', onboardingFields?.peak_sun_exposure ?? userWithOnboarding?.peak_sun_exposure);
    pushIfPresent('Outdoor Exposure', onboardingFields?.outdoor_exposure ?? userWithOnboarding?.outdoor_exposure);
    pushIfPresent('Physical Demand', onboardingFields?.physical_demand ?? userWithOnboarding?.physical_demand);
    pushIfPresent('Water Access', onboardingFields?.water_access ?? userWithOnboarding?.water_access);
    pushIfPresent('Rest Area Access', onboardingFields?.rest_area_access ?? userWithOnboarding?.rest_area_access);
    pushIfPresent('Organization', user?.organization);
    pushIfPresent('Department', user?.department);
    pushIfPresent('Registered City', user?.city);
    return items;
  }, [onboardingFields, userWithOnboarding, user]);

  const matchingLocations = useMemo(() => {
    const q = cityQuery.trim().toLowerCase();
    if (!q) return ALL_LOCATIONS.slice(0, 8);
    return ALL_LOCATIONS.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.shortName.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.state.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [cityQuery]);

  // Strict null-safe reading of live intelligence values (never fabricate fallbacks!)
  const wbgt = isFiniteNumber(thermalCurrent?.wbgt) ? thermalCurrent.wbgt : null;
  const utci = isFiniteNumber(thermalCurrent?.utci) ? thermalCurrent.utci : null;
  const heatIndex = isFiniteNumber(thermalCurrent?.heatIndex) ? thermalCurrent.heatIndex : null;
  const airTemp = isFiniteNumber(weatherCurrent?.temp) ? weatherCurrent.temp : null;
  const humidity = isFiniteNumber(weatherCurrent?.humidity) ? weatherCurrent.humidity : null;
  const windSpeedKmh = isFiniteNumber(weatherCurrent?.windSpeed) ? weatherCurrent.windSpeed : null;
  const solarIrradiance = isFiniteNumber(weatherCurrent?.solarIrradiance) ? weatherCurrent.solarIrradiance : null;

  const hasSolarAndWind = solarIrradiance !== null && windSpeedKmh !== null;
  const referenceGuidance = wbgt !== null ? getGeneralReferenceGuidance(wbgt) : null;

  // Hourly exposure window slice (up to next 24 entries from real weatherHourly)
  const hourlySlice = Array.isArray(weatherHourly) ? weatherHourly.slice(0, 24) : [];
  const highOrExtremeHours = hourlySlice.filter(
    (h) =>
      h.riskLevel === 'High' ||
      h.riskLevel === 'Extreme' ||
      (isFiniteNumber(h.wbgt) && h.wbgt >= 28)
  );

  const forecastSlice = Array.isArray(weatherForecast) ? weatherForecast.slice(0, 5) : [];

  const heatwaveCodeColor =
    heatwaveStatus?.alertCode === 'RED'
      ? 'bg-red-100 text-red-800 border-red-200'
      : heatwaveStatus?.alertCode === 'ORANGE'
      ? 'bg-orange-100 text-orange-800 border-orange-200'
      : heatwaveStatus?.alertCode === 'YELLOW'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-black uppercase tracking-wider mb-2">
            <HardHat className="w-3.5 h-3.5 text-amber-700" />
            <span>Dedicated Outdoor Worker Workspace</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            Occupational Heat Exposure
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-amber-600" />
              {hasCoords ? location.ward?.name || `${location.lat.toFixed(3)}, ${location.lng.toFixed(3)}` : 'Location not set'}
            </span>
            {weatherCurrent?.source && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600">
                Source: {weatherCurrent.source}
              </span>
            )}
            <span className="text-[11px] text-slate-400">Updated: {lastUpdatedTime}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {heatwaveStatus && (
            <span className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${heatwaveCodeColor}`}>
              {heatwaveStatus.alertCode} · {heatwaveStatus.status}
            </span>
          )}
          <button
            onClick={() => refreshData()}
            disabled={!hasCoords || isRefreshing || isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-black/10 text-xs font-bold text-slate-800 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || isLoading ? 'animate-spin text-amber-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Location Picker Card when coordinates are absent */}
      {!hasCoords && (
        <section className="bg-white rounded-3xl border border-amber-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-slate-900">Select your work location</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {location.gpsErrorMsg ||
                  'Enable GPS or choose a city below to load live atmospheric conditions and hourly WBGT windows.'}
              </p>
            </div>
            <button
              onClick={requestGpsLocation}
              disabled={location.gpsStatus === 'requesting'}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-60 shrink-0"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{location.gpsStatus === 'requesting' ? 'Detecting GPS…' : 'Use GPS Location'}</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="Search Indian cities or work zones…"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {matchingLocations.map((loc) => (
              <button
                key={loc.id}
                onClick={() => setCustomLocation(loc.name, loc.lat, loc.lng)}
                className="text-left p-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 transition-all cursor-pointer"
              >
                <p className="text-xs font-bold text-slate-900 truncate">{loc.shortName}</p>
                <p className="text-[10px] text-slate-500 truncate">
                  {loc.city}, {loc.state}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* API Error Banner */}
      {apiError && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 flex items-start gap-3 text-xs text-red-900">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold">Live weather intelligence unavailable</p>
            <p className="text-red-800/90 mt-0.5">{apiError}</p>
          </div>
        </div>
      )}

      {/* Primary Thermal & Atmospheric Telemetry Grid */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        {/* WBGT */}
        <div className="col-span-2 sm:col-span-1 lg:col-span-1 bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">WBGT</span>
            <ThermometerSun className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 tracking-tight">
            {wbgt !== null ? `${wbgt.toFixed(1)}°C` : '—'}
          </div>
          <div className="mt-1 text-[10px] font-semibold text-slate-500">
            {wbgt !== null
              ? thermalCurrent?.overallLevel || riskCurrent?.overallRiskLevel || 'Modelled'
              : 'Unavailable'}
          </div>
        </div>

        {/* UTCI */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">UTCI</span>
            <Gauge className="w-4 h-4 text-orange-500" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {utci !== null ? `${utci.toFixed(1)}°C` : '—'}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {utci !== null ? 'Universal index' : 'Unavailable'}
          </div>
        </div>

        {/* Heat Index */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Heat Index</span>
            <ShieldAlert className="w-4 h-4 text-red-500" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {heatIndex !== null ? `${heatIndex.toFixed(1)}°C` : '—'}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {heatIndex !== null ? 'Apparent shade' : 'Unavailable'}
          </div>
        </div>

        {/* Air Temperature */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Air Temp</span>
            <Sun className="w-4 h-4 text-orange-400" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {airTemp !== null ? formatTemp(airTemp) : '—'}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {airTemp !== null ? 'Dry-bulb' : 'Unavailable'}
          </div>
        </div>

        {/* Relative Humidity */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">RH</span>
            <Droplets className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {formatMetric(humidity, 0, '%')}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {humidity !== null ? 'Rel. humidity' : 'Unavailable'}
          </div>
        </div>

        {/* Wind Speed */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Wind</span>
            <Wind className="w-4 h-4 text-sky-500" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {windSpeedKmh !== null ? `${windSpeedKmh.toFixed(1)}` : '—'}
            {windSpeedKmh !== null && <span className="text-xs font-bold text-slate-500 ml-0.5">km/h</span>}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {windSpeedKmh !== null ? 'Surface wind' : 'Unavailable'}
          </div>
        </div>

        {/* Solar Irradiance */}
        <div className="bg-white rounded-3xl border border-black/5 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider">Solar</span>
            <Sun className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {solarIrradiance !== null ? `${Math.round(solarIrradiance)}` : '—'}
            {solarIrradiance !== null && <span className="text-xs font-bold text-slate-500 ml-0.5">W/m²</span>}
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-400">
            {solarIrradiance !== null ? 'GHI irradiance' : 'Unavailable'}
          </div>
        </div>
      </section>

      {/* Missing solar/wind honesty notice */}
      {wbgt !== null && !hasSolarAndWind && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-2.5 text-xs text-amber-950">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p>
            <strong>Input completeness notice:</strong> Solar irradiance and/or surface wind speed are currently unavailable for this location. Do not treat the displayed WBGT as a validated outdoor solar-wind WBGT measurement.
          </p>
        </div>
      )}

      {/* General NIOSH / ISO 7243 Reference Guidance — ONLY rendered when wbgt !== null */}
      {wbgt !== null && referenceGuidance && (
        <section id="worker-hydration" className={`scroll-mt-24 rounded-3xl border p-5 sm:p-6 shadow-2xs space-y-3 ${referenceGuidance.toneClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider opacity-80">
                <Info className="w-3.5 h-3.5" />
                General reference only — not a site-specific occupational measurement or certified schedule
              </span>
              <h2 className="text-lg font-black tracking-tight mt-1">
                NIOSH / ISO 7243 Reference Guidance
              </h2>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold self-start sm:self-center ${referenceGuidance.badgeClass}`}>
              {referenceGuidance.bandLabel}
            </span>
          </div>

          <p className="text-xs sm:text-sm leading-relaxed opacity-90">{referenceGuidance.summary}</p>

          <ul className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
            {referenceGuidance.actions.map((item, idx) => (
              <li
                key={idx}
                className="bg-white/75 rounded-2xl border border-black/5 p-3 text-xs font-medium text-slate-800 leading-relaxed"
              >
                {item}
              </li>
            ))}
          </ul>

          <p className="text-[11px] opacity-75 pt-1 border-t border-black/5">
            {hasSolarAndWind
              ? 'Values are derived from gridded meteorological inputs, not on-site globe/wet-bulb instrumentation. Defer to certified site WBGT measurements, safety officers, and local statutory work-hour orders.'
              : 'Because solar irradiance or wind speed is missing, outdoor WBGT cannot be treated as fully validated. Defer to certified on-site WBGT measurements and local statutory directives.'}
          </p>
        </section>
      )}

      {/* Site-Level Live Thermal Risk Map (Zero Google Maps Key Required) */}
      <section id="worker-ppe-shelters" className="scroll-mt-24 bg-white rounded-3xl border border-black/5 p-5 sm:p-6 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <MapIcon className="w-4 h-4 text-amber-600" />
              <span>Site-Level Thermal Risk Map</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live spatial heat grid around your selected work location using open satellite and street basemaps.
            </p>
          </div>
          {hasCoords && (
            <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600 self-start sm:self-center">
              {location.lat.toFixed(3)}, {location.lng.toFixed(3)}
            </span>
          )}
        </div>
        <div className="rounded-2xl overflow-hidden border border-slate-200/80">
          <ThermalRiskMap
            role="worker"
            initialLat={hasCoords ? location.lat : undefined}
            initialLon={hasCoords ? location.lng : undefined}
            heightClass="h-[340px]"
          />
        </div>
      </section>

      {/* Hourly Occupational Exposure Window Timeline */}
      <section id="worker-shift-planner" className="scroll-mt-24 bg-white rounded-3xl border border-black/5 p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <span>Hourly Occupational Exposure Window</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real hourly forecast series highlighting High and Extreme WBGT exposure periods.
              {riskCurrent?.peakPeriod ? ` Peak risk window: ${riskCurrent.peakPeriod}.` : ''}
            </p>
          </div>

          {hourlySlice.length > 0 && (
            <span
              className={`px-3 py-1 rounded-full border text-[11px] font-bold self-start sm:self-center ${
                highOrExtremeHours.length > 0
                  ? 'bg-orange-50 border-orange-200 text-orange-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {highOrExtremeHours.length > 0
                ? `${highOrExtremeHours.length} High/Extreme hr${highOrExtremeHours.length === 1 ? '' : 's'} ahead`
                : 'No High/Extreme WBGT hrs in window'}
            </span>
          )}
        </div>

        {hourlySlice.length === 0 ? (
          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-6 text-center text-xs text-slate-500">
            Hourly exposure timeline is unavailable for this location right now.
            {!hasCoords ? ' Select a work location above to load forecast data.' : ' Click Refresh to retry.'}
          </div>
        ) : (
          <div className="overflow-x-auto pb-2 -mx-1 px-1">
            <div className="flex gap-2.5 min-w-max">
              {hourlySlice.map((h, idx) => {
                const isExtreme = h.riskLevel === 'Extreme' || (isFiniteNumber(h.wbgt) && h.wbgt >= 32);
                const isHigh = !isExtreme && (h.riskLevel === 'High' || (isFiniteNumber(h.wbgt) && h.wbgt >= 28));
                const cardClass = isExtreme
                  ? 'bg-red-50 border-red-300 text-red-950'
                  : isHigh
                  ? 'bg-orange-50 border-orange-300 text-orange-950'
                  : 'bg-slate-50 border-slate-200/80 text-slate-800';

                return (
                  <div
                    key={`${h.time || idx}-${idx}`}
                    className={`w-[126px] rounded-2xl border p-3 flex flex-col justify-between gap-2 shrink-0 ${cardClass}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-extrabold">{formatHourLabel(h)}</span>
                      <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${getRiskBadgeStyle(h.riskLevel)}`}>
                        {h.riskLevel === 'UNKNOWN' ? 'N/A' : h.riskLevel}
                      </span>
                    </div>

                    <div>
                      <div className="text-[10px] uppercase tracking-wider font-bold opacity-60">WBGT</div>
                      <div className="text-base font-black leading-tight">
                        {isFiniteNumber(h.wbgt) ? `${h.wbgt.toFixed(1)}°C` : '—'}
                      </div>
                    </div>

                    <div className="space-y-0.5 text-[10px] font-medium opacity-80 border-t border-black/5 pt-1.5">
                      <div className="flex justify-between">
                        <span>Air</span>
                        <span className="font-bold">{isFiniteNumber(h.temp) ? formatTemp(h.temp) : '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>UTCI</span>
                        <span className="font-bold">{isFiniteNumber(h.utci) ? `${h.utci.toFixed(1)}°C` : '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>RH</span>
                        <span className="font-bold">{isFiniteNumber(h.humidity) ? `${Math.round(h.humidity)}%` : '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Solar</span>
                        <span className="font-bold">
                          {isFiniteNumber(h.solarRadiation) ? `${Math.round(h.solarRadiation)} W/m²` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Two-column row: Official IMD / SACHET Card + Worker Occupational Profile & Multi-Day Outlook */}
      <div id="worker-alerts" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <OfficialImdSachetCard
            lat={hasCoords ? location.lat : undefined}
            lng={hasCoords ? location.lng : undefined}
            compact
          />
          <div className="mt-4">
            <AiInsightButton
              surface="worker_shift"
              role="worker"
              lat={hasCoords ? location.lat : undefined}
              lng={hasCoords ? location.lng : undefined}
              locationName={location.ward?.name}
              label="AI Shift & Hydration Brief"
            />
          </div>
        </div>

        <div className="space-y-6">
          {/* Worker Occupational Profile */}
          <section className="bg-white rounded-3xl border border-black/5 p-5 shadow-2xs space-y-3">
            <div className="flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-black text-slate-900">Your Occupational Profile</h2>
            </div>

            {isJudgePreview && (
              <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2">
                Judge Preview · showing live weather &amp; thermal exposure for selected site
              </p>
            )}

            {occupationalDetails.length === 0 ? (
              !isJudgePreview && (
                <p className="text-xs text-slate-500">
                  No occupational onboarding fields are attached to this session yet.
                </p>
              )
            ) : (
              <dl className="divide-y divide-slate-100 text-xs">
                {occupationalDetails.map((item) => (
                  <div key={item.label} className="py-2 flex items-start justify-between gap-3">
                    <dt className="text-slate-500 font-medium shrink-0">{item.label}</dt>
                    <dd className="text-slate-900 font-bold text-right">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {/* Compact Multi-day Shift Outlook */}
          <section className="bg-white rounded-3xl border border-black/5 p-5 shadow-2xs space-y-3">
            <div className="flex items-center gap-2">
              <CalendarRange className="w-4 h-4 text-orange-500" />
              <h2 className="text-sm font-black text-slate-900">Multi-Day Outlook</h2>
            </div>

            {forecastSlice.length === 0 ? (
              <p className="text-xs text-slate-500">Daily forecast data is currently unavailable.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {forecastSlice.map((day) => (
                  <div key={day.date} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{day.dayName}</p>
                      <p className="text-[10px] text-slate-500 truncate">
                        Peak: {day.peakPeriod || '—'} · Feels like:{' '}
                        {isFiniteNumber(day.feelsLikeMax) ? formatTemp(day.feelsLikeMax) : '—'}
                      </p>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-2">
                      <div>
                        <p className="font-black text-slate-900">
                          {isFiniteNumber(day.tempMax) ? formatTemp(day.tempMax) : '—'}
                        </p>
                        {isFiniteNumber(day.wbgtMax) && (
                          <p className="text-[10px] text-amber-700 font-semibold">
                            WBGT {day.wbgtMax.toFixed(1)}°C
                          </p>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${getRiskBadgeStyle(day.riskLevel)}`}>
                        {day.riskLevel === 'UNKNOWN' ? 'N/A' : day.riskLevel}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
