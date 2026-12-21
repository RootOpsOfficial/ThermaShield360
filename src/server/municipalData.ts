import { ALL_REGIONAL_WARDS, PUNE_WARDS } from './geoData.js';
import {
  MunicipalSummary,
  MunicipalWardData,
  MunicipalActionItem,
  ProtectionResourceItem,
  MunicipalAlertItem,
} from '../types/municipal.js';
import { WeatherCurrent, WeatherDailyForecast } from './types.js';
import { calculateWBGT, calculateUTCI, categorizeThermalStress, calculateCompositeRiskScore } from './thermalEngine.js';
import { CivicProtectionAssetRow, WardDemographicsRow } from './databaseService.js';

const RISK_TO_MUNICIPAL: Record<string, MunicipalWardData['riskLevel']> = {
  Low: 'Normal',
  Moderate: 'Developing',
  High: 'High',
  Extreme: 'Critical',
};

function istHourNow(): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
}

/**
 * Ward risk from LIVE weather only. Without a validated current observation no ward is assessed (empty list);
 * the previous seasonal defaults (32 °C / 48 % RH), the invented protection-demand ratios, the default asset
 * capacities (150 per asset, 1420-2400 per ward) and the 0.45/0.35/0.20 gap-weighted score were removed.
 *
 * Ward population / vulnerability / UHI come from the curated project dataset, which is an UNVERIFIED
 * estimate (see docs). Demand cannot be modelled validly, so demand / gap / fulfilment are null; capacity is
 * known only when registered civic assets in the database state a daily capacity.
 */
export function getMunicipalWards(
  weather?: WeatherCurrent,
  assets?: CivicProtectionAssetRow[],
  demographics?: WardDemographicsRow[],
  cityFilter?: string
): MunicipalWardData[] {
  if (!weather) return [];
  const baseWind = weather.windSpeed / 3.6; // m/s
  const hour = istHourNow();

  let targetWards = ALL_REGIONAL_WARDS;
  if (cityFilter && cityFilter !== 'All') {
    const filtered = ALL_REGIONAL_WARDS.filter(
      (w) => (w.city || '').toLowerCase() === cityFilter.toLowerCase()
    );
    if (filtered.length > 0) {
      targetWards = filtered;
    }
  }

  return targetWards.map((ward) => {
    // Ward microclimate: ambient + the ward's (unverified) UHI offset. Humidity is left as observed.
    const wardTemp = Math.round((weather.temp + ward.uhiOffsetDegC) * 10) / 10;
    const wardWbgt = calculateWBGT(wardTemp, weather.humidity, weather.solarIrradiance, baseWind);
    const wardUtci = calculateUTCI(wardTemp, weather.humidity, baseWind, weather.solarIrradiance);
    const thermalStressCategory = categorizeThermalStress(wardWbgt, wardUtci, wardTemp);

    const demo = demographics?.find((d) => d.ward_id === ward.id);
    const vulnerableCount: number | null = typeof demo?.vulnerable_count === 'number' ? demo.vulnerable_count : null;

    // Capacity only from registered, active assets that state a daily capacity.
    const wardAssets = (assets || []).filter((a) => a.ward_id === ward.id && a.is_active);
    const stated = wardAssets.filter((a) => typeof a.daily_capacity === 'number');
    const capacity: number | null = stated.length > 0 ? stated.reduce((sum, a) => sum + (a.daily_capacity as number), 0) : null;

    // Shared composite engine (hazard / vulnerability / exposure); vulnerability index is the curated estimate.
    const composite = calculateCompositeRiskScore(wardWbgt, wardUtci, ward.vulnerabilityIndex, hour, ward.uhiOffsetDegC);
    const riskScore = composite.score;
    const riskLevel = RISK_TO_MUNICIPAL[composite.level] ?? 'Normal';

    const whyAttention = `Calculated WBGT ${wardWbgt}°C (${thermalStressCategory}). Ward profile (${ward.builtDensityPct}% built density, +${ward.uhiOffsetDegC}°C UHI offset, vulnerability index ${ward.vulnerabilityIndex}) is an unverified project estimate.`;
    const recommendedAction =
      riskLevel === 'Critical' || riskLevel === 'High'
        ? 'Review cooling-shelter hours, drinking-water points and outdoor-work advisories for this ward.'
        : 'Maintain routine water-point and shade provisioning.';

    return {
      id: ward.id,
      name: ward.name,
      zone: ward.zone,
      city: ward.city,
      state: ward.state,
      center: ward.center,
      bounds: ward.bounds,
      population: ward.population,
      vulnerableCount,
      riskLevel,
      riskScore,
      thermalStress: `WBGT ${wardWbgt}°C (${thermalStressCategory} Load)`,
      wbgt: wardWbgt,
      temp: wardTemp,
      vulnerableExposure: vulnerableCount === null ? 'Vulnerable-resident count not available' : `${vulnerableCount.toLocaleString()} At-Risk Residents (${ward.zone})`,
      demand: null,
      capacity,
      protectionGap: null,
      fulfillmentPct: null,
      whyAttention,
      recommendedAction,
    };
  }).sort((a, b) => b.riskScore - a.riskScore); // Highest risk ward first
}

export function getMunicipalSummary(
  weather?: WeatherCurrent,
  forecast?: WeatherDailyForecast[],
  assets?: CivicProtectionAssetRow[],
  demographics?: WardDemographicsRow[],
  cityFilter?: string
): MunicipalSummary {
  const wards = getMunicipalWards(weather, assets, demographics, cityFilter);
  const highRiskWards = wards.filter((w) => w.riskLevel === 'High' || w.riskLevel === 'Critical');
  const priorityWard = wards[0] ?? null;
  const capacities = wards.map((w) => w.capacity).filter((c): c is number => c !== null);

  const now = new Date();
  const dateTimeStr =
    now.toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' }) +
    ' • ' +
    now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) +
    ' IST';

  // Outlook comes only from the real forecast days (as many as exist; never padded).
  const fiveDayOutlook = (forecast ?? []).slice(0, 5).map((f, idx) => ({
    day: idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : f.dayName,
    date: f.date,
    tempMax: f.tempMax,
    riskLevel: RISK_TO_MUNICIPAL[f.riskLevel] ?? 'Normal',
  }));

  const cityName = cityFilter && cityFilter !== 'All' ? `${cityFilter} Municipal Corporation` : 'Maharashtra & National Municipal Grid';

  return {
    cityName,
    department: 'Disaster Management & Heat Action Cell',
    dateTime: dateTimeStr,
    dataStatus: weather?.source === 'LIVE' ? 'LIVE' : weather?.status === 'STALE' ? 'STALE' : 'UNAVAILABLE',
    currentHeatRisk: priorityWard ? priorityWard.riskLevel : null,
    currentRiskScore: priorityWard ? priorityWard.riskScore : null,
    highRiskWardsCount: highRiskWards.length,
    totalWardsCount: wards.length,
    totalProtectionGap: null,
    totalDemand: null,
    totalCapacity: capacities.length ? capacities.reduce((a, b) => a + b, 0) : null,
    priorityWard,
    priorityAction: priorityWard ? `Review heat-protection measures in ${priorityWard.name}.` : null,
    fiveDayOutlook,
    currentAlert: priorityWard
      ? {
          title: `${priorityWard.name.toUpperCase()} — ${priorityWard.riskLevel.toUpperCase()} CALCULATED HEAT RISK`,
          subtitle: `Calculated WBGT ${priorityWard.wbgt}°C. Protection demand and gap are not available (no validated demand model).`,
          recommendation: priorityWard.recommendedAction,
          severity: priorityWard.riskLevel,
        }
      : null,
  };
}

import { supabase } from './supabase.js';
import { isDemoActionRow, isDemoAlertRow } from './demoSeed.js';

// Actions exist only when entered in the database (municipal_action_queue). Nothing is seeded in code.
let actionsStore: MunicipalActionItem[] = [];

export async function getMunicipalActions(): Promise<MunicipalActionItem[]> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('municipal_action_queue')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data && data.length > 0) {
        return data.filter((d: any) => !isDemoActionRow(d)).map((d: any) => ({
          id: d.id,
          priority: d.priority,
          ward: d.ward_display_name,
          wardId: d.ward_id,
          action: d.action_title,
          time: d.time_window_display || d.time_window,
          reason: d.rationale,
          status: d.status,
        }));
      }
    } catch (err) {
      console.warn('[Supabase] Failed to fetch municipal actions, using fallback store:', err);
    }
  }
  return actionsStore;
}

export async function updateMunicipalActionStatus(
  id: string,
  status: MunicipalActionItem['status']
): Promise<MunicipalActionItem | null> {
  const item = actionsStore.find((a) => a.id === id);
  if (item) {
    item.status = status;
  }

  if (supabase) {
    try {
      await supabase
        .from('municipal_action_queue')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id);
    } catch (err) {
      console.warn('[Supabase] Failed to update action status in DB:', err);
    }
  }

  return item || null;
}

/**
 * No validated municipal inventory of cooling centres, water points, shade areas or heat-stroke beds is
 * integrated. The previous hard-coded counts/capacities (24 / 142 / 38 / 16 ...) were invented and removed.
 */
export function getProtectionResources(): ProtectionResourceItem[] {
  return [];
}

// In-memory store ONLY for alerts authored through the API while the database is unreachable.
// It starts empty: no alerts are ever seeded.
let alertsStore: MunicipalAlertItem[] = [];

export async function getMunicipalAlertsList(): Promise<MunicipalAlertItem[]> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('municipal_alerts')
        .select('*')
        .order('dispatched_at', { ascending: false });

      if (!error && data && data.length > 0) {
        return data.filter((d: any) => !isDemoAlertRow(d)).map((d: any) => ({
          id: d.id,
          severity: d.severity,
          what: d.what,
          where: d.where_location,
          when: d.when_time,
          why: d.why_reason,
          action: d.action_directive,
          status: d.lifecycle_status || d.status || 'Active',
        }));
      }
    } catch (err) {
      console.warn('[Supabase] Failed to fetch municipal alerts, using fallback store:', err);
    }
  }
  return alertsStore;
}

export async function addMunicipalAlert(
  alert: Omit<MunicipalAlertItem, 'id'>
): Promise<MunicipalAlertItem> {
  const newAlert: MunicipalAlertItem = {
    ...alert,
    id: `al-${Date.now()}`,
  };
  alertsStore.unshift(newAlert);

  if (supabase) {
    try {
      await supabase.from('municipal_alerts').insert({
        id: newAlert.id,
        severity: newAlert.severity,
        lifecycle_status: (newAlert.status as any) || 'Active',
        what: newAlert.what,
        where_location: newAlert.where,
        when_time: newAlert.when,
        why_reason: newAlert.why,
        action_directive: newAlert.action,
      });
    } catch (err) {
      console.warn('[Supabase] Failed to insert alert into DB:', err);
    }
  }

  return newAlert;
}

