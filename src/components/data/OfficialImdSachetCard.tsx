import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  Radio,
  CloudSun,
  Calendar,
  MapPin,
  Clock,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  fetchImdCurrent,
  fetchImdForecast,
  fetchImdNowcast,
  fetchOfficialSachetAlerts,
  type ImdCurrentResponse,
  type ImdForecastResponse,
  type ImdNowcastResponse,
  type OfficialSachetResponse,
  type ImdGatewayStatusCode,
} from '../../lib/api.js';

export interface OfficialImdSachetCardProps {
  lat?: number;
  lng?: number;
  districtHint?: string;
  compact?: boolean;
  className?: string;
}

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

function formatAge(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 'age unknown';
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${m}m ago` : `${h}h ago`;
}

function formatDeparture(dep: number | null | undefined): string {
  if (typeof dep !== 'number' || !Number.isFinite(dep)) return '—';
  const sign = dep > 0 ? '+' : '';
  return `${sign}${dep.toFixed(1)}°C`;
}

function statusPill(status: ImdGatewayStatusCode | 'LOADING'): { label: string; cls: string } {
  switch (status) {
    case 'LOADING':
      return { label: 'LOADING', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'VERIFIED':
      return { label: 'VERIFIED', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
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

function freshnessPill(freshness: string | undefined, distanceKm: number | null): { label: string; cls: string } {
  if (freshness === 'FRESH') {
    const label =
      typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm > 50
        ? `FRESH · ${distanceKm.toFixed(0)} km`
        : 'FRESH';
    return {
      label,
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (freshness === 'AGING') {
    return { label: 'AGING', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  if (freshness === 'STALE') {
    return { label: 'STALE', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  return { label: 'UNKNOWN', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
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

function sachetStatusPill(status: OfficialSachetResponse['status'] | 'LOADING'): { label: string; cls: string } {
  switch (status) {
    case 'LOADING':
      return { label: 'LOADING', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'LIVE':
      return { label: 'ACTIVE FEED', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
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

export const OfficialImdSachetCard: React.FC<OfficialImdSachetCardProps> = ({
  lat,
  lng,
  districtHint,
  compact = false,
  className = '',
}) => {
  const hasCoords =
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0);

  const [loading, setLoading] = useState(true);
  const [imdCurrent, setImdCurrent] = useState<ImdCurrentResponse | null>(null);
  const [imdForecast, setImdForecast] = useState<ImdForecastResponse | null>(null);
  const [imdNowcast, setImdNowcast] = useState<ImdNowcastResponse | null>(null);
  const [sachet, setSachet] = useState<OfficialSachetResponse | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      const validLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : null;
      const validLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : null;
      const hasValidPair = validLat !== null && validLng !== null && !(validLat === 0 && validLng === 0);

      const [cur, fc, nc, sc] = await Promise.all([
        hasValidPair ? fetchImdCurrent(validLat, validLng, controller.signal) : Promise.resolve(null),
        hasValidPair ? fetchImdForecast(validLat, validLng, controller.signal) : Promise.resolve(null),
        fetchImdNowcast(
          districtHint ? { district: districtHint } : { activeOnly: true },
          controller.signal
        ),
        fetchOfficialSachetAlerts(
          hasValidPair ? { lat: validLat, lng: validLng, heatOnly: true } : { heatOnly: true },
          controller.signal
        ),
      ]);
      if (cancelled || controller.signal.aborted) return;
      setImdCurrent(cur);
      setImdForecast(fc);
      setImdNowcast(nc);
      setSachet(sc);
      setLoading(false);
    };

    load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [hasCoords, lat, lng, districtHint]);

  const st = imdCurrent?.station ?? null;
  const fc = imdForecast?.forecast ?? null;
  const obsBadge = loading
    ? statusPill('LOADING')
    : !hasCoords
    ? { label: 'NO LOCATION', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
    : st
    ? freshnessPill(st.freshness, imdCurrent?.distanceKm ?? null)
    : statusPill(imdCurrent?.status ?? 'UNAVAILABLE');
  const fcBadge = loading
    ? statusPill('LOADING')
    : !hasCoords
    ? { label: 'NO LOCATION', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
    : statusPill(imdForecast?.status ?? 'UNAVAILABLE');
  const ncBadge = loading ? statusPill('LOADING') : statusPill(imdNowcast?.status ?? 'UNAVAILABLE');
  const scBadge = loading ? sachetStatusPill('LOADING') : sachetStatusPill(sachet?.status ?? 'UNAVAILABLE');

  const topNowcasts = (imdNowcast?.districts ?? []).slice(0, compact ? 2 : 5);
  const topSachet = (sachet?.alerts ?? []).slice(0, compact ? 2 : 4);

  return (
    <section
      className={`bg-white rounded-3xl border border-black/5 shadow-xs ${compact ? 'p-4 sm:p-5 space-y-3.5' : 'p-5 sm:p-6 space-y-4'} ${className}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-700 shrink-0" />
            <h3 className={`${compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'} font-extrabold text-slate-900 tracking-tight`}>
              Official Government Weather & Warnings
            </h3>
          </div>
          <p className="text-[11px] text-slate-500">
            Official Bulletin (distinct from ThermaShield calculated risk) • IMD API v1 &amp; NDMA SACHET CAP v1.2
          </p>
        </div>
        {loading && (
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
            <RefreshCw className="w-3 h-3 animate-spin" /> Fetching
          </span>
        )}
      </div>

      {/* 4 Official Panels */}
      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4'} gap-3`}>
        {/* 1. IMD Surface Observation (current_wx) */}
        <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600">
              <CloudSun className="w-3.5 h-3.5 text-slate-500" />
              IMD Obs (current_wx)
            </span>
            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${obsBadge.cls}`}>
              {obsBadge.label}
            </span>
          </div>

          {!hasCoords ? (
            <p className="text-[11px] text-slate-500">Select a location to resolve nearest IMD station.</p>
          ) : loading ? (
            <p className="text-[11px] text-slate-400">Checking nearest synoptic station…</p>
          ) : st ? (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold text-slate-900 truncate">
                  {st.stationName || `Station ${st.stationId}`}
                </span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">#{st.stationId}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-0.5">
                  <MapPin className="w-2.5 h-2.5" />
                  {imdCurrent?.distanceKm != null ? `${imdCurrent.distanceKm.toFixed(1)} km` : 'distance —'}
                </span>
                <span>{imdCurrent?.isHyperlocal ? 'Hyperlocal' : 'Nearest regional'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                <div className="bg-white rounded-xl p-1.5 border border-slate-100">
                  <span className="text-[9px] text-slate-400 block">Temp</span>
                  <span className="font-black text-slate-900">{st.temperatureC != null ? `${st.temperatureC.toFixed(1)}°C` : '—'}</span>
                </div>
                <div className="bg-white rounded-xl p-1.5 border border-slate-100">
                  <span className="text-[9px] text-slate-400 block">RH</span>
                  <span className="font-black text-slate-900">{st.relativeHumidityPct != null ? `${st.relativeHumidityPct}%` : '—'}</span>
                </div>
                <div className="bg-white rounded-xl p-1.5 border border-slate-100">
                  <span className="text-[9px] text-slate-400 block">MSLP</span>
                  <span className="font-bold text-slate-800">{st.mslpHpa != null ? `${st.mslpHpa.toFixed(1)} hPa` : '—'}</span>
                </div>
                <div className="bg-white rounded-xl p-1.5 border border-slate-100">
                  <span className="text-[9px] text-slate-400 block">Wind</span>
                  <span className="font-bold text-slate-800">{st.windSpeedKmh != null ? `${st.windSpeedKmh.toFixed(1)} km/h` : '—'}</span>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 inline-flex items-center gap-1 pt-0.5">
                <Clock className="w-2.5 h-2.5 shrink-0" />
                <span>{formatIst(st.observedAtUtc)} ({formatAge(st.obsAgeMinutes)})</span>
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              {imdCurrent?.errorMessage || `Official IMD station observation ${imdCurrent?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
            </p>
          )}
        </div>

        {/* 2. IMD 7-Day City Forecast (cityforecastloc) */}
        <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              IMD Forecast (cityforecastloc)
            </span>
            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${fcBadge.cls}`}>
              {fcBadge.label}
            </span>
          </div>

          {!hasCoords ? (
            <p className="text-[11px] text-slate-500">Select a location to resolve nearest IMD city forecast.</p>
          ) : loading ? (
            <p className="text-[11px] text-slate-400">Loading official city forecast…</p>
          ) : fc ? (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold text-slate-900 truncate">{fc.stationName}</span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">#{fc.stationCode}</span>
              </div>
              <div className="text-[10px] text-slate-500">
                {imdForecast?.distanceKm != null ? `${imdForecast.distanceKm.toFixed(1)} km away` : 'distance —'}
                {fc.date ? ` • ${fc.date}` : ''}
              </div>
              <div className="flex items-center justify-between bg-white rounded-xl p-2 border border-slate-100">
                <div>
                  <span className="text-[9px] text-slate-400 block">Today Max</span>
                  <span className="font-black text-slate-900">
                    {fc.todayMaxTempC != null ? `${fc.todayMaxTempC.toFixed(1)}°C` : '—'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[9px] text-slate-400 block">Official Departure</span>
                  <span className="font-black text-orange-700">
                    {formatDeparture(fc.todayMaxDepartureC)}
                  </span>
                </div>
              </div>
              {fc.days.length > 0 && (
                <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
                  {fc.days.slice(0, compact ? 5 : 7).map((d) => (
                    <div
                      key={d.dayOffset}
                      className="min-w-[40px] text-center bg-white rounded-lg py-1 px-1 border border-slate-100"
                    >
                      <span className="text-[9px] text-slate-400 block">D+{d.dayOffset}</span>
                      <span className="text-[10px] font-bold text-slate-900">
                        {d.maxTempC != null ? `${Math.round(d.maxTempC)}°` : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              {imdForecast?.errorMessage || `Official IMD city forecast ${imdForecast?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
            </p>
          )}
        </div>

        {/* 3. IMD District Nowcast (districtnowcast) */}
        <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600">
              <Radio className="w-3.5 h-3.5 text-slate-500" />
              IMD Nowcast
            </span>
            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${ncBadge.cls}`}>
              {ncBadge.label}
            </span>
          </div>

          {loading ? (
            <p className="text-[11px] text-slate-400">Checking district nowcasts…</p>
          ) : imdNowcast && (imdNowcast.status === 'VERIFIED' || imdNowcast.status === 'STALE') ? (
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-600">
                <strong className="text-slate-900">{imdNowcast.activeWarningCount}</strong> active warnings across{' '}
                <strong>{imdNowcast.totalDistricts}</strong> districts
              </div>
              {topNowcasts.length > 0 ? (
                <div className="space-y-1">
                  {topNowcasts.map((nc) => (
                    <div
                      key={nc.objId}
                      className="bg-white rounded-xl px-2 py-1.5 border border-slate-100 flex items-center justify-between gap-2 text-[10px]"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 block truncate">{nc.district}</span>
                        {(nc.toi || nc.vupto) && (
                          <span className="text-slate-400 block">
                            {nc.toi || '—'}–{nc.vupto || '—'} (IMD local)
                          </span>
                        )}
                      </div>
                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border shrink-0 ${nowcastColorBadge(nc.alertColor)}`}>
                        {nc.alertColor}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  {districtHint ? `No matching nowcast for "${districtHint}".` : 'No active Yellow/Orange/Red district nowcasts.'}
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              {imdNowcast?.errorMessage || `IMD district nowcast ${imdNowcast?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
            </p>
          )}
        </div>

        {/* 4. NDMA SACHET CAP v1.2 */}
        <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600">
              <AlertTriangle className="w-3.5 h-3.5 text-slate-500" />
              NDMA SACHET CAP
            </span>
            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${scBadge.cls}`}>
              {scBadge.label}
            </span>
          </div>

          {loading ? (
            <p className="text-[11px] text-slate-400">Checking official CAP v1.2 bulletins…</p>
          ) : sachet && (sachet.status === 'LIVE' || sachet.status === 'NOT_MODIFIED_CACHED') ? (
            topSachet.length > 0 ? (
              <div className="space-y-1.5">
                {topSachet.map((al) => (
                  <div key={al.identifier} className="bg-white rounded-xl p-2 border border-slate-100 space-y-0.5 text-[10px]">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-black text-slate-800 truncate">
                        {al.senderName || al.issuingAuthorityType}
                      </span>
                      {al.severity && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 shrink-0">
                          {al.severity}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-900 line-clamp-2">
                      {al.headline || al.event || 'Official warning bulletin'}
                    </p>
                    <p className="text-[9px] text-slate-400">
                      Expires: {formatIst(al.expires)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                No active official heatwave bulletins ({sachet.feedEntryCount} feed entries scanned).
              </p>
            )
          ) : (
            <p className="text-[11px] text-slate-500">
              {sachet?.errorMessage || `Official SACHET feed ${sachet?.status?.toLowerCase().replace(/_/g, ' ') || 'unavailable'}.`}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

export default OfficialImdSachetCard;
