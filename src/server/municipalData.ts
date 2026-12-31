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
import { supabase, isSupabaseConfigured } from './supabase.js';
import { isDemoActionRow, isDemoAlertRow } from './demoSeed.js';
import { DataUnavailableError } from './dataStatus.js';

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
    targetWards = ALL_REGIONAL_WARDS.filter(
      (w) => (w.city || '').toLowerCase() === cityFilter.toLowerCase()
    );
    if (targetWards.length === 0) {
      return [];
    }
  }

  return targetWards.map((ward) => {
    const hasProfile = ward.uhiOffsetDegC !== null && ward.vulnerabilityIndex !== null;
    // Ward microclimate: add curated UHI offset ONLY when present; otherwise use raw ambient weather honestly.
    const wardTemp =
      ward.uhiOffsetDegC !== null
        ? Math.round((weather.temp + ward.uhiOffsetDegC) * 10) / 10
        : weather.temp;
    const wardWbgt = calculateWBGT(wardTemp, weather.humidity, weather.solarIrradiance, baseWind);
    const wardUtci = calculateUTCI(wardTemp, weather.humidity, baseWind, weather.solarIrradiance);
    const thermalStressCategory = categorizeThermalStress(wardWbgt, wardUtci, wardTemp);

    const demo = demographics?.find((d) => d.ward_id === ward.id);
    const vulnerableCount: number | null = typeof demo?.vulnerable_count === 'number' ? demo.vulnerable_count : null;

    // Capacity only from registered, active assets that state a daily capacity.
    const wardAssets = (assets || []).filter((a) => a.ward_id === ward.id && a.is_active);
    const stated = wardAssets.filter((a) => typeof a.daily_capacity === 'number');
    const capacity: number | null = stated.length > 0 ? stated.reduce((sum, a) => sum + (a.daily_capacity as number), 0) : null;

    // Pass uhiOffset=0 here because wardWbgt already incorporates ward.uhiOffsetDegC via wardTemp (prevents double-counting UHI).
    const composite = calculateCompositeRiskScore(wardWbgt, wardUtci, ward.vulnerabilityIndex, hour, 0);
    const riskScore = composite.available ? composite.score : 0;
    const riskLevel: MunicipalWardData['riskLevel'] =
      !composite.available || thermalStressCategory === 'UNKNOWN' ? 'Unknown' : (RISK_TO_MUNICIPAL[composite.level] ?? 'Unknown');

    const whyAttention = hasProfile
      ? `Calculated WBGT ${wardWbgt}°C (${thermalStressCategory}). Ward profile (${ward.builtDensityPct ?? 'n/a'}% built density, +${ward.uhiOffsetDegC}°C UHI offset, vulnerability index ${ward.vulnerabilityIndex}) is an unverified project estimate.`
      : `Calculated WBGT ${wardWbgt}°C (${thermalStressCategory}) from ambient weather. Municipal demographic/UHI profile not yet published for this ward.`;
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
          subtitle: `Calculated WBGT ${priorityWard.wbgt !== null ? `${priorityWard.wbgt}°C` : 'N/A'}. Protection demand and gap are not available (no validated demand model).`,
          recommendation: priorityWard.recommendedAction,
          severity: priorityWard.riskLevel === 'Unknown' ? 'Normal' : priorityWard.riskLevel,
        }
      : null,
  };
}

// Actions exist only in Supabase (municipal_action_queue). No volatile in-memory store or seeding.
function mapActionRow(d: any): MunicipalActionItem {
  return {
    id: d.id,
    priority: d.priority,
    ward: d.ward_display_name,
    wardId: d.ward_id,
    action: d.action_title,
    time: d.time_window_display || d.time_window,
    reason: d.rationale,
    status: d.status,
  };
}

function mapAlertRow(d: any): MunicipalAlertItem {
  return {
    id: d.id,
    severity: d.severity,
    what: d.what,
    where: d.where_location,
    when: d.when_time,
    why: d.why_reason,
    action: d.action_directive,
    status: d.lifecycle_status || d.status || 'Active',
  };
}

export async function getMunicipalActions(): Promise<MunicipalActionItem[]> {
  if (!isSupabaseConfigured) {
    throw new DataUnavailableError('supabase', 'NOT_AVAILABLE', 'Database is not configured; municipal actions unavailable.');
  }

  const { data, error } = await supabase
    .from('municipal_action_queue')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[MunicipalData] Failed to fetch municipal actions:', error.message);
    throw new DataUnavailableError('supabase', 'FAILED', `Database error fetching municipal actions: ${error.message}`);
  }

  return (data || []).filter((d) => !isDemoActionRow(d)).map(mapActionRow);
}

export async function updateMunicipalActionStatus(
  id: string,
  status: MunicipalActionItem['status']
): Promise<MunicipalActionItem | null> {
  if (!isSupabaseConfigured) {
    throw new DataUnavailableError('supabase', 'NOT_AVAILABLE', 'Database is not configured; cannot update municipal action.');
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {
    status,
    updated_at: now,
  };
  if (status === 'Completed') {
    updates.resolved_at = now;
  }

  const { data, error } = await supabase
    .from('municipal_action_queue')
    .update(updates)
    .eq('id', id)
    .select()
    .maybeSingle();

  if (error) {
    console.error('[MunicipalData] Failed to update action status:', error.message);
    throw new DataUnavailableError('supabase', 'FAILED', `Database error updating action status: ${error.message}`);
  }

  return data ? mapActionRow(data) : null;
}

/**
 * No validated municipal inventory of cooling centres, water points, shade areas or heat-stroke beds is
 * integrated. The previous hard-coded counts/capacities (24 / 142 / 38 / 16 ...) were invented and removed.
 */
export function getProtectionResources(): ProtectionResourceItem[] {
  return [];
}

// Alerts exist only in Supabase (municipal_alerts). No volatile in-memory store or seeding.
export async function getMunicipalAlertsList(): Promise<MunicipalAlertItem[]> {
  if (!isSupabaseConfigured) {
    throw new DataUnavailableError('supabase', 'NOT_AVAILABLE', 'Database is not configured; municipal alerts unavailable.');
  }

  const { data, error } = await supabase
    .from('municipal_alerts')
    .select('*')
    .order('dispatched_at', { ascending: false });

  if (error) {
    console.error('[MunicipalData] Failed to fetch municipal alerts:', error.message);
    throw new DataUnavailableError('supabase', 'FAILED', `Database error fetching municipal alerts: ${error.message}`);
  }

  return (data || []).filter((d) => !isDemoAlertRow(d)).map(mapAlertRow);
}

export async function addMunicipalAlert(
  alert: Omit<MunicipalAlertItem, 'id'> & { wardId?: string | null }
): Promise<MunicipalAlertItem> {
  if (!isSupabaseConfigured) {
    throw new DataUnavailableError('supabase', 'NOT_AVAILABLE', 'Database is not configured; cannot persist municipal alert.');
  }

  const now = new Date().toISOString();
  const id = `al-${Date.now()}`;

  const { data, error } = await supabase
    .from('municipal_alerts')
    .insert({
      id,
      ward_id: alert.wardId ?? null,
      severity: alert.severity,
      lifecycle_status: alert.status || 'Active',
      valid_from: now,
      what: alert.what,
      where_location: alert.where,
      when_time: alert.when,
      why_reason: alert.why,
      action_directive: alert.action,
      is_imd_official_declaration: false,
      issuing_authority: 'ThermaShield Early Warning System / Municipal User',
    })
    .select()
    .single();

  if (error || !data) {
    console.error('[MunicipalData] Failed to insert municipal alert:', error?.message);
    throw new DataUnavailableError(
      'supabase',
      'FAILED',
      `Database error persisting municipal alert: ${error?.message || 'no row returned'}`
    );
  }

  return mapAlertRow(data);
}

