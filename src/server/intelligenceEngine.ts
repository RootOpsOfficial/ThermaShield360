import {
  AdaptiveRecommendation,
  CitizenAlert,
  AlertHistoryItem,
  AlertSeverity,
  CitizenAlertType,
  RiskLevel,
  WardInfo,
} from './types.js';

export function getAdaptiveRecommendations(
  riskLevel: RiskLevel,
  ward: WardInfo,
  tempC: number,
  wbgt: number,
  userProfile?: {
    ageGroup?: string;
    isOutdoorWorker?: boolean;
    hasHealthCondition?: boolean;
  }
): AdaptiveRecommendation[] {
  const isVulnerable =
    userProfile?.ageGroup === 'Senior (65+)' ||
    userProfile?.ageGroup === 'Child (< 12)' ||
    userProfile?.hasHealthCondition;
  const isOutdoor = userProfile?.isOutdoorWorker;

  const recs: AdaptiveRecommendation[] = [];

  if (riskLevel === 'Extreme' || riskLevel === 'High') {
    recs.push({
      id: 'rec-1',
      priority: 'Immediate',
      category: 'Outdoor Activity',
      what: 'Halt all non-essential outdoor travel and strenuous physical exertion.',
      where: `${ward.highRiskAreas[0] || 'Unshaded public squares and asphalt corridors'} in ${ward.name}`,
      when: '12:00 PM – 04:30 PM (Peak solar and thermal radiation window)',
      why: `Wet Bulb Globe Temp is ${wbgt}°C, which exceeds human biological sweat evaporation thresholds. Core body temperature can rise dangerously within 25 minutes.`,
      actionButtonText: 'View High-Risk Zones on Map',
      actionRoute: 'map',
    });

    recs.push({
      id: 'rec-2',
      priority: 'Immediate',
      category: 'Cooling Centre',
      what: 'Utilize air-conditioned civic cooling sanctuaries for at least 45 minutes of thermal recovery.',
      where: `Shivajinagar Municipal Climate Shelter & ${ward.name} Civic Centre`,
      when: '1:00 PM – 5:00 PM or immediately upon experiencing dizziness, flushing, or headache',
      why: 'Rapid ambient temperature reduction prevents cellular heat shock proteins from degrading and restores cardiovascular equilibrium.',
      actionButtonText: 'Find Nearest Cooling Shelter',
      actionRoute: 'protection',
    });

    if (isOutdoor) {
      recs.push({
        id: 'rec-3',
        priority: 'Immediate',
        category: 'Outdoor Activity',
        what: 'Mandatory 15-minute rest breaks in deep shade for every 30 minutes of labor.',
        where: 'Covered arcades, shaded parks, or designated worker rest stations',
        when: 'All shift hours between 11:30 AM and 05:00 PM',
        why: 'Continuous metabolic heat generation in high humidity causes rapid dehydration and acute heat exhaustion.',
        actionButtonText: 'Locate Shaded Rest Arbours',
        actionRoute: 'protection',
      });
    }

    recs.push({
      id: 'rec-4',
      priority: 'Important',
      category: 'Hydration',
      what: 'Drink 300–400 ml of electrolyte-balanced water or ORS solution every 35 minutes.',
      where: 'Carry an insulated flask or refill at PMC municipal chilled kiosks',
      when: 'Continuously throughout the day, without waiting for the sensation of thirst',
      why: 'High thermal stress drains vital sodium and potassium electrolytes before thirst signals trigger in the brain.',
      actionButtonText: 'View Drinking Water Points',
      actionRoute: 'protection',
    });

    recs.push({
      id: 'rec-5',
      priority: 'Important',
      category: 'Shaded Route',
      what: 'Choose canopy-covered pedestrian routes with tree coverage rather than direct arterial roads.',
      where: `Mutha River greenway and park corridors connecting ${ward.name}`,
      when: 'Whenever travelling between 10:00 AM and 6:00 PM',
      why: 'Dense foliage shields up to 68% of solar radiation, reducing radiant temperature by 2.8°C to 4.2°C.',
      actionButtonText: 'Calculate Thermal-Safe Route',
      actionRoute: 'route',
    });
  } else {
    recs.push({
      id: 'rec-1',
      priority: 'Important',
      category: 'Hydration',
      what: 'Maintain routine hydration of at least 2.5 litres of water across the day.',
      where: 'Home, transit corridors, and work facilities',
      when: 'Morning through late evening',
      why: 'Dry atmospheric conditions and mild winds accelerate insensible water loss from the skin.',
      actionButtonText: 'View Water Points',
      actionRoute: 'protection',
    });

    recs.push({
      id: 'rec-2',
      priority: 'Advisory',
      category: 'Outdoor Activity',
      what: 'Schedule outdoor sports and heavy errands before 11:00 AM or after 5:30 PM.',
      where: `${ward.name} outdoor recreational facilities`,
      when: 'Early morning or dusk hours',
      why: 'Minimizes solar ultraviolet index exposure and optimizes cardiovascular comfort.',
      actionButtonText: 'View Thermal Stress Forecast',
      actionRoute: 'thermal',
    });
  }

  if (isVulnerable) {
    recs.push({
      id: 'rec-vuln',
      priority: 'Immediate',
      category: 'Vulnerable Care',
      what: 'Remain indoors in cross-ventilated or fan-cooled rooms; avoid midday cookstoves.',
      where: 'Residential interiors or ground-floor community centres',
      when: '11:00 AM – 5:00 PM',
      why: 'Seniors and individuals with chronic cardiovascular or respiratory conditions experience diminished thermoregulation capacity.',
      actionButtonText: 'View Healthcare & Emergency Centers',
      actionRoute: 'healthcare',
    });
  }

  return recs;
}

export interface AlertContextParams {
  /** Thermal indices computed from REAL inputs; null when an input was unavailable */
  wbgt: number | null;
  utci: number | null;
  humidity: number;
  solarIrradiance: number;
  city?: string;
  zone?: string;
  dataSource?: 'LIVE' | 'MODELLED' | 'ESTIMATED' | 'CURATED' | 'STALE';
  /** Time of the underlying data (ISO) and provider label, shown verbatim to the user */
  observedAt?: string;
  provider?: string;
  /** Derived peak thermal-stress window for today (from the hourly series), if known */
  peakPeriod?: string;
  /** IMD-criteria assessment for today, derived from real daily maximum temperature */
  heatwave?: {
    todayCategory: 'NONE' | 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'INDETERMINATE';
    basis: string;
    dayOfEpisode: number;
    episodeLengthDays: number;
    upcoming: { startDate: string; leadDays: number; lengthDays: number; peakCategory: 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'NONE' | 'INDETERMINATE' } | null;
  };
}

function formatIst(iso?: string): string {
  if (!iso) return 'time unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'time unavailable';
  return `${d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })} IST`;
}

/**
 * Generates citizen alerts strictly from real, validated inputs.
 *  - No alert is generated when the underlying data is unavailable or the hazard is absent.
 *  - Titles/sources never claim to be IMD: the heat-wave alert applies IMD's published numeric
 *    criteria to model data and says so. Only genuinely IMD-sourced records may carry IMD attribution.
 *  - No invented confidence scores, sensor arrays, road-surface temperatures or "updated N minutes ago".
 */
export function getCitizenAlerts(
  riskLevel: RiskLevel,
  ward: WardInfo,
  tempC: number,
  context: AlertContextParams
): CitizenAlert[] {
  const { wbgt, utci } = context;
  if (wbgt === null || utci === null || !Number.isFinite(tempC)) return [];

  const wbgtR = Math.round(wbgt * 10) / 10;
  const utciR = Math.round(utci * 10) / 10;
  const humidity = Math.round(context.humidity);
  const solar = Math.round(context.solarIrradiance);
  const city = context.city || ward.city || 'Local area';
  const zone = context.zone || ward.zone;
  const dataTag = context.dataSource || 'LIVE';
  const wardShort = ward.name.includes(':') ? ward.name.split(':')[1].trim() : ward.name;
  const provider = context.provider || 'Open-Meteo';
  const validAt = formatIst(context.observedAt);
  const issuedAt = `Based on data valid ${validAt} (${provider})`;
  const peak = context.peakPeriod;
  const hw = context.heatwave;
  const isExtreme = riskLevel === 'Extreme';
  const isHigh = riskLevel === 'High';
  const isModerate = riskLevel === 'Moderate';

  const locationDetails = (distanceRelevance: string) => ({ ward: ward.name, zone, city, distanceRelevance });
  const alerts: CitizenAlert[] = [];

  // 1. Heat-wave alert — only when IMD numeric criteria are met today, or a qualifying run is forecast.
  if (hw && (hw.todayCategory === 'HEATWAVE' || hw.todayCategory === 'SEVERE_HEATWAVE')) {
    const severe = hw.todayCategory === 'SEVERE_HEATWAVE';
    alerts.push({
      id: 'alert-hw-1',
      type: 'Heatwave Alert',
      title: `${severe ? 'SEVERE HEAT-WAVE' : 'HEAT-WAVE'} CRITERIA MET: ${city.toUpperCase()}`,
      shortMessage: `Today's maximum temperature of ${tempC}°C meets IMD ${severe ? 'severe ' : ''}heat-wave criteria (model-derived, not an IMD declaration).`,
      severity: severe ? 'Critical / Immediate Action' : 'Harmful / Heat Alert',
      riskLevel: severe ? 'Extreme' : 'High',
      whatIsHappening: `IMD's published numeric heat-wave criteria are satisfied at this location: ${hw.basis}. Day ${hw.dayOfEpisode} of a ${hw.episodeLengthDays}-day run in the available forecast.`,
      where: `${ward.name}, ${zone}, ${city}`,
      when: peak ? `Peak thermal stress today: ${peak}` : 'Today',
      peakPeriod: peak,
      why: `Criteria applied: ${hw.basis}. Derived from ${provider} model data and a climatological normal; IMD's own declaration is station-based and may differ.`,
      whatToDoNext: [
        'Avoid non-essential outdoor activity during the peak window.',
        'Drink water or oral rehydration solution regularly, even if not thirsty.',
        'Check on elderly neighbours, young children and outdoor workers.',
        'Use shaded routes and cooled public spaces; seek medical help for confusion, fainting or very hot dry skin (call 108).',
      ],
      issuedAt,
      isRead: false,
      urgent: severe,
      recommendedAction: 'View Heatwave Forecast',
      targetFeature: 'future',
      dataSource: `ThermaShield 360 using ${provider}; IMD heat-wave criteria applied (not an official IMD warning)`,
      status: severe ? 'Active - Urgent' : 'Active',
      dataTag: dataTag === 'LIVE' ? 'MODELLED' : dataTag,
      locationDetails: locationDetails('Regional criteria applied to your coordinates'),
    });
  } else if (hw?.upcoming && hw.upcoming.leadDays <= 5) {
    const u = hw.upcoming;
    alerts.push({
      id: 'alert-hw-upcoming',
      type: 'Heatwave Alert',
      title: `HEAT-WAVE CRITERIA FORECAST: ${city.toUpperCase()}`,
      shortMessage: `Model forecast meets IMD heat-wave criteria from ${u.startDate} (in ${u.leadDays} day${u.leadDays === 1 ? '' : 's'}) for ${u.lengthDays} day${u.lengthDays === 1 ? '' : 's'}.`,
      severity: 'Developing / Awareness',
      riskLevel: 'Moderate',
      whatIsHappening: `Forecast daily maxima are expected to satisfy IMD's numeric heat-wave criteria starting ${u.startDate}. Forecast skill falls with lead time.`,
      where: `${ward.name}, ${zone}, ${city}`,
      when: `Starting ${u.startDate}`,
      why: 'Derived from model forecast maximum temperature and a climatological normal; this is guidance, not an IMD warning.',
      whatToDoNext: ['Plan outdoor work and travel away from the afternoon peak.', 'Check the Heatwave Forecast page for daily updates.'],
      issuedAt,
      isRead: false,
      urgent: false,
      recommendedAction: 'View Heatwave Forecast',
      targetFeature: 'future',
      dataSource: `ThermaShield 360 using ${provider} forecast; IMD criteria applied (not an official IMD warning)`,
      status: 'Watching',
      dataTag: 'MODELLED',
      locationDetails: locationDetails('Forecast for your coordinates'),
    });
  }

  // 2. Thermal strain — only at Moderate or above, using the engine's own thresholds
  //    (WBGT >= 26 moderate, >= 29 high, >= 32 extreme; UTCI >= 32 / 38 / 42).
  if (isModerate || isHigh || isExtreme) {
    alerts.push({
      id: 'alert-hr-2',
      type: isHigh || isExtreme ? 'High Heat-Risk Alert' : 'Moderate Heat Advisory',
      title: `${isExtreme ? 'EXTREME' : isHigh ? 'HIGH' : 'MODERATE'} THERMAL STRAIN IN ${wardShort.toUpperCase()}`,
      shortMessage: `Calculated WBGT is ${wbgtR !== null ? `${wbgtR}°C` : 'unavailable'}${utciR !== null ? ` and UTCI ${utciR}°C` : ' (UTCI out of bounds)'} right now.`,
      severity: isExtreme ? 'Harmful / Heat Alert' : isHigh ? 'High / Prepare' : 'Developing / Awareness',
      riskLevel,
      whatIsHappening: `Calculated indices (WBGT ${wbgtR !== null ? `${wbgtR}°C` : 'unavailable'}, UTCI ${utciR !== null ? `${utciR}°C` : 'unavailable / out of bounds'}) from ${tempC}°C air temperature, ${humidity}% humidity and ${solar} W/m² irradiance indicate ${riskLevel.toLowerCase()} physiological heat strain.`,
      where: `${ward.name} (${zone})`,
      when: peak ? `Peak thermal stress today: ${peak}` : 'Current conditions',
      peakPeriod: peak,
      why: `WBGT ${wbgtR !== null ? `${wbgtR}°C` : 'unavailable'} / UTCI ${utciR !== null ? `${utciR}°C` : 'unavailable'} reach the ${riskLevel} band of ThermaShield's thermal-stress categories (WBGT 26 / 29 / 32 °C; UTCI 32 / 38 / 42 °C). WBGT and UTCI are calculated values using an estimated globe/radiant temperature, not direct measurements.`,
      whatToDoNext: [
        'Take shaded rest breaks during moderate physical activity.',
        'Carry water and refill at available public points.',
        'Wear loose, light clothing and a hat.',
        'Watch for heavy sweating, cramps, dizziness or nausea.',
      ],
      issuedAt,
      isRead: false,
      urgent: false,
      recommendedAction: 'View Heat Risk',
      targetFeature: 'risk',
      dataSource: `ThermaShield 360 calculation from ${provider} inputs`,
      status: 'Active',
      dataTag: dataTag === 'LIVE' ? 'MODELLED' : dataTag,
      locationDetails: locationDetails('Your selected location'),
    });
  }

  // 3. Critical warning — only when the engine categorises conditions as Extreme.
  if (isExtreme) {
    alerts.push({
      id: 'alert-crit-3',
      type: 'Critical Heat Warning',
      title: 'EXTREME THERMAL STRESS: LIMIT OUTDOOR EXPOSURE',
      shortMessage: `WBGT ${wbgtR !== null ? `${wbgtR}°C` : 'unavailable'}${utciR !== null ? ` and UTCI ${utciR}°C` : ' (UTCI out of bounds)'} are in the Extreme band.`,
      severity: 'Critical / Immediate Action',
      riskLevel: 'Extreme',
      whatIsHappening: `Calculated ${utciR !== null ? `UTCI is ${utciR}°C` : `WBGT is ${wbgtR !== null ? `${wbgtR}°C` : 'elevated'}`} with ${tempC}°C air temperature and ${solar} W/m² irradiance, a combination associated with rapid onset of heat illness during exertion.`,
      where: `${ward.name}, open and unshaded areas`,
      when: peak ? `Highest stress today: ${peak}` : 'Current conditions',
      peakPeriod: peak,
      why: `Calculated WBGT (${wbgtR !== null ? `${wbgtR}°C` : 'unavailable'}) or UTCI (${utciR !== null ? `${utciR}°C` : 'unavailable'}) exceeds the Extreme threshold (WBGT 32 °C / UTCI 42 °C).`,
      whatToDoNext: [
        'Halt non-essential outdoor work and sport.',
        'Move to a cool indoor or shaded space.',
        'Cool the neck, armpits and forehead with wet cloths.',
        'For confusion, collapse or dry skin, call 108 immediately.',
      ],
      issuedAt,
      isRead: false,
      urgent: true,
      recommendedAction: 'View Protection',
      targetFeature: 'protection',
      dataSource: `ThermaShield 360 calculation from ${provider} inputs`,
      status: 'Active - Urgent',
      dataTag: dataTag === 'LIVE' ? 'MODELLED' : dataTag,
      locationDetails: locationDetails('Your selected location'),
    });
  }

  // 4. Ward vulnerability context — static, curated ward attributes only; no sensor claims.
  if ((isHigh || isExtreme) && ward.profileAvailable && ward.uhiOffsetDegC !== null && ward.uhiOffsetDegC > 0) {
    alerts.push({
      id: 'alert-loc-4',
      type: 'Location-Specific Alert',
      title: `URBAN HEAT EXPOSURE FACTORS: ${wardShort.toUpperCase()}`,
      shortMessage: `Ward profile: built density ${ward.builtDensityPct}%, tree canopy ${ward.treeCanopyPct}%.`,
      severity: 'Developing / Awareness',
      riskLevel: 'Moderate',
      whatIsHappening: `This ward's curated profile (built density ${ward.builtDensityPct}%, tree canopy ${ward.treeCanopyPct}%, urban-heat-island offset +${ward.uhiOffsetDegC}°C) suggests street-level heat may exceed the area-wide forecast. These are static ward attributes, not live sensor readings.`,
      where: `${ward.name} (${ward.highRiskAreas[0] || zone})`,
      when: 'While high heat-risk conditions persist',
      why: 'Higher built density and lower canopy increase radiant heat load.',
      whatToDoNext: ['Prefer shaded, tree-lined routes.', 'Rest at shaded public spaces and water points.'],
      issuedAt: 'Static ward profile (curated); conditions from live data above',
      isRead: false,
      urgent: false,
      recommendedAction: 'View Safe Route',
      targetFeature: 'route',
      dataSource: 'Curated ward attributes (ThermaShield 360)',
      status: 'Active',
      dataTag: 'CURATED',
      locationDetails: locationDetails('Your ward'),
    });
  }

  return alerts;
}

/**
 * Real alert history: only records actually stored in `municipal_alerts` that have ended.
 * Returns an empty list when the table is empty or unreachable — never invented entries.
 */
export function mapAlertHistoryRows(
  rows: Array<{
    id: string;
    severity: string;
    lifecycle_status: string;
    valid_from?: string;
    dispatched_at?: string;
    what: string;
    where_location: string;
    why_reason: string;
    issuing_authority?: string;
  }>
): AlertHistoryItem[] {
  const sev = (s: string): AlertSeverity =>
    s === 'Critical' ? 'Critical / Immediate Action' : s === 'High' ? 'High / Prepare' : s === 'Developing' ? 'Developing / Awareness' : 'Normal';
  const risk = (s: string): RiskLevel => (s === 'Critical' ? 'Extreme' : s === 'High' ? 'High' : s === 'Developing' ? 'Moderate' : 'Low');
  return rows
    .filter((r) => ['Resolved', 'Expired', 'Revoked'].includes(r.lifecycle_status))
    .map((r) => ({
      id: r.id,
      title: r.what,
      dateTime: formatIst(r.dispatched_at || r.valid_from),
      location: r.where_location,
      severity: sev(r.severity),
      shortReason: r.why_reason,
      status: (r.lifecycle_status === 'Revoked' ? 'Archived' : r.lifecycle_status) as AlertHistoryItem['status'],
      dataSource: r.issuing_authority || 'Municipal alert record',
      riskLevel: risk(r.severity),
    }));
}
