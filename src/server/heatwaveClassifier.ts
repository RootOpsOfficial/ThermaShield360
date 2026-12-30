/**
 * Heatwave classification against the India Meteorological Department (IMD)
 * published heat-wave criteria.
 *
 * IMPORTANT — what this is and is not:
 *  - It applies IMD's *numeric criteria* to a single point's daily maximum
 *    temperature (model-derived or observed, whichever the caller supplies).
 *  - It is NOT an official IMD declaration. IMD declares heat waves from
 *    station networks (criteria met at >= 2 stations in a meteorological
 *    sub-division) on 2 consecutive days, and uses its own 1991-2020 daily normals.
 *  - The "normal" maximum temperature is supplied by the caller (this app uses
 *    NASA POWER 2001-2020 coarse 0.5°×0.625° MERRA-2 reanalysis normals, NOT IMD
 *    station normals). When unavailable, departure-based criteria are reported as
 *    INDETERMINATE instead of being guessed.
 *
 * IMD criteria implemented (Tmax = actual maximum temperature):
 *   Plains : Tmax >= 40 C AND departure >= 4.5 C  -> Heat Wave
 *                           departure >= 6.5 C  -> Severe Heat Wave (> 6.4 C)
 *            Irrespective of normal: Tmax >= 45 C -> Heat Wave, >= 47 C -> Severe
 *   Coastal: Tmax >= 37 C AND departure >= 4.5 C  -> Heat Wave (>= 6.5 severe)
 *   Hilly  : Tmax >= 30 C AND departure >= 4.5 C  -> Heat Wave (>= 6.5 severe)
 *
 * Warm Night criteria (IMD, see classifyWarmNight):
 *   Active when daytime Tmax meets the regional floor (40 C plains / 37 C coastal / 30 C hilly):
 *   Tmin departure 4.5–6.4 C -> Warm Night; >= 6.5 C -> Severe Warm Night.
 */

export type HeatwaveRegion = 'PLAINS' | 'COASTAL' | 'HILLY';
export type HeatwaveCategory = 'NONE' | 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'INDETERMINATE';
export type HeatwaveAlertCode = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
export type HeatwaveAlertStage = 'NONE' | 'WATCH' | 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'INDETERMINATE';
export type WarmNightCategory = 'NONE' | 'WARM_NIGHT' | 'SEVERE_WARM_NIGHT' | 'INDETERMINATE';

export const IMD_HEATWAVE_CRITERIA = {
  minTmaxC: { PLAINS: 40, COASTAL: 37, HILLY: 30 } as Record<HeatwaveRegion, number>,
  departureHeatwaveC: 4.5,
  departureSevereC: 6.5,
  absoluteHeatwaveC: 45, // plains only
  absoluteSevereC: 47, // plains only
} as const;

/** Elevation above which a point is treated as "hilly" for criteria selection (documented assumption). */
export const HILLY_ELEVATION_M = 1000;

/**
 * Reference coordinates of major Indian coastal meteorological stations (IMD observatory cities,
 * within ~25 km of the coastline). This is a conservative fallback helper when callers do not
 * pass an explicit `isCoastal` / `regionOverride` flag — NOT an exhaustive IMD station registry.
 */
const KNOWN_INDIAN_COASTAL_STATIONS: ReadonlyArray<{ name: string; lat: number; lng: number }> = [
  { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { name: 'Alibag', lat: 18.6414, lng: 72.8722 },
  { name: 'Ratnagiri', lat: 16.9902, lng: 73.312 },
  { name: 'Panaji (Goa)', lat: 15.4909, lng: 73.8278 },
  { name: 'Karwar', lat: 14.8136, lng: 74.1297 },
  { name: 'Mangaluru', lat: 12.9141, lng: 74.856 },
  { name: 'Kozhikode', lat: 11.2588, lng: 75.7804 },
  { name: 'Kochi', lat: 9.9312, lng: 76.2673 },
  { name: 'Thiruvananthapuram', lat: 8.5241, lng: 76.9366 },
  { name: 'Kanniyakumari', lat: 8.0883, lng: 77.5385 },
  { name: 'Thoothukudi', lat: 8.7642, lng: 78.1348 },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Puducherry', lat: 11.9416, lng: 79.8083 },
  { name: 'Nellore', lat: 14.4426, lng: 79.9865 },
  { name: 'Machilipatnam', lat: 16.1875, lng: 81.1389 },
  { name: 'Kakinada', lat: 16.9891, lng: 82.2475 },
  { name: 'Visakhapatnam', lat: 17.6868, lng: 83.2185 },
  { name: 'Gopalpur', lat: 19.2647, lng: 84.9061 },
  { name: 'Puri', lat: 19.8135, lng: 85.8312 },
  { name: 'Paradip', lat: 20.3166, lng: 86.6114 },
  { name: 'Digha', lat: 21.6278, lng: 87.5074 },
  { name: 'Surat', lat: 21.1702, lng: 72.8311 },
  { name: 'Bhavnagar', lat: 21.7645, lng: 72.1519 },
  { name: 'Veraval', lat: 20.9077, lng: 70.3679 },
  { name: 'Porbandar', lat: 21.6417, lng: 69.6293 },
  { name: 'Dwarka', lat: 22.2442, lng: 68.9685 },
  { name: 'Kandla', lat: 23.0333, lng: 70.2167 },
];

export const COASTAL_STATION_MATCH_KM = 25;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findKnownCoastalStation(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  for (const s of KNOWN_INDIAN_COASTAL_STATIONS) {
    if (haversineKm(lat, lng, s.lat, s.lng) <= COASTAL_STATION_MATCH_KM) {
      return s.name;
    }
  }
  return null;
}

export function isKnownIndianCoastalCoordinate(lat: number | null | undefined, lng: number | null | undefined): boolean {
  return findKnownCoastalStation(lat, lng) !== null;
}

export interface HeatwaveDayAssessment {
  category: HeatwaveCategory;
  tmaxC: number | null;
  normalTmaxC: number | null;
  departureC: number | null;
  region: HeatwaveRegion;
  /** Which criterion triggered the category, or why it is indeterminate/none. */
  basis: string;
}

export interface WarmNightAssessment {
  category: WarmNightCategory;
  tminC: number | null;
  normalTminC: number | null;
  departureC: number | null;
  tmaxC: number | null;
  region: HeatwaveRegion;
  basis: string;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export interface RegionSelectionOptions {
  isCoastal?: boolean;
  regionOverride?: HeatwaveRegion;
  lat?: number | null;
  lng?: number | null;
}

export function regionFromElevation(
  elevationM: number | null | undefined,
  options?: RegionSelectionOptions
): HeatwaveRegion {
  if (options?.regionOverride) return options.regionOverride;
  if (options?.isCoastal === true) return 'COASTAL';
  if (typeof elevationM === 'number' && Number.isFinite(elevationM) && elevationM >= HILLY_ELEVATION_M) {
    return 'HILLY';
  }
  if (options?.isCoastal === undefined && isKnownIndianCoastalCoordinate(options?.lat, options?.lng)) {
    return 'COASTAL';
  }
  // Coastal vs plains cannot be determined reliably for arbitrary coordinates alone;
  // PLAINS is the default unless flagged coastal or matched to a known coastal station.
  return 'PLAINS';
}

export function classifyHeatwaveDay(
  tmaxC: number | null,
  normalTmaxC: number | null,
  region: HeatwaveRegion = 'PLAINS'
): HeatwaveDayAssessment {
  const C = IMD_HEATWAVE_CRITERIA;
  const base = { tmaxC, normalTmaxC, region };

  if (tmaxC === null || !Number.isFinite(tmaxC)) {
    return { ...base, tmaxC: null, departureC: null, category: 'INDETERMINATE', basis: 'No maximum temperature available' };
  }

  // Compare unrounded departure against IMD thresholds; round ONLY for display.
  const rawDepartureC =
    normalTmaxC !== null && Number.isFinite(normalTmaxC) ? tmaxC - normalTmaxC : null;
  const departureC = rawDepartureC !== null ? round1(rawDepartureC) : null;

  // 1. Absolute criteria (plains only) — valid irrespective of the normal.
  if (region === 'PLAINS') {
    if (tmaxC >= C.absoluteSevereC) {
      return { ...base, departureC, category: 'SEVERE_HEATWAVE', basis: `Tmax >= ${C.absoluteSevereC} C (absolute criterion, plains)` };
    }
  }

  // 2. Departure-based criteria (unrounded comparison).
  const minT = C.minTmaxC[region];
  if (rawDepartureC !== null && tmaxC >= minT) {
    if (rawDepartureC >= C.departureSevereC) {
      return { ...base, departureC, category: 'SEVERE_HEATWAVE', basis: `Tmax >= ${minT} C and departure >= ${C.departureSevereC} C` };
    }
    if (rawDepartureC >= C.departureHeatwaveC) {
      return { ...base, departureC, category: 'HEATWAVE', basis: `Tmax >= ${minT} C and departure >= ${C.departureHeatwaveC} C` };
    }
  }

  // 3. Absolute heat-wave criterion (plains only).
  if (region === 'PLAINS' && tmaxC >= C.absoluteHeatwaveC) {
    return { ...base, departureC, category: 'HEATWAVE', basis: `Tmax >= ${C.absoluteHeatwaveC} C (absolute criterion, plains)` };
  }

  // 4. Cannot evaluate departure criterion although Tmax is high enough to matter.
  if (rawDepartureC === null && tmaxC >= minT) {
    return {
      ...base,
      departureC: null,
      category: 'INDETERMINATE',
      basis: `Tmax >= ${minT} C but climatological normal unavailable, so the departure criterion cannot be evaluated`,
    };
  }

  return {
    ...base,
    departureC,
    category: 'NONE',
    basis:
      tmaxC < minT
        ? `Tmax below ${minT} C (minimum for IMD heat-wave consideration, ${region.toLowerCase()})`
        : `Departure ${departureC} C below ${C.departureHeatwaveC} C`,
  };
}

/**
 * IMD Warm Night classification (supplementary to daytime heat-wave criteria).
 * Applicable only when daytime maximum temperature meets the regional floor
 * (40 C plains / 37 C coastal / 30 C hilly).
 *   Tmin departure 4.5–6.4 C -> WARM_NIGHT
 *   Tmin departure >= 6.5 C  -> SEVERE_WARM_NIGHT
 */
export function classifyWarmNight(
  tminC: number | null,
  normalTminC: number | null,
  tmaxC: number | null,
  region: HeatwaveRegion = 'PLAINS'
): WarmNightAssessment {
  const C = IMD_HEATWAVE_CRITERIA;
  const minTmax = C.minTmaxC[region];
  const base = { tminC, normalTminC, tmaxC, region };

  if (tmaxC === null || !Number.isFinite(tmaxC)) {
    return { ...base, departureC: null, category: 'INDETERMINATE', basis: 'No daytime Tmax available to gate warm-night criteria' };
  }
  if (tmaxC < minTmax) {
    const dep = tminC !== null && Number.isFinite(tminC) && normalTminC !== null && Number.isFinite(normalTminC)
      ? round1(tminC - normalTminC)
      : null;
    return {
      ...base,
      departureC: dep,
      category: 'NONE',
      basis: `Daytime Tmax below ${minTmax} C (warm-night criteria not triggered for ${region.toLowerCase()})`,
    };
  }
  if (tminC === null || !Number.isFinite(tminC) || normalTminC === null || !Number.isFinite(normalTminC)) {
    return {
      ...base,
      departureC: null,
      category: 'INDETERMINATE',
      basis: 'Tmin or climatological normal Tmin unavailable for warm-night departure calculation',
    };
  }

  const rawDep = tminC - normalTminC;
  const departureC = round1(rawDep);
  if (rawDep >= C.departureSevereC) {
    return { ...base, departureC, category: 'SEVERE_WARM_NIGHT', basis: `Daytime Tmax >= ${minTmax} C and Tmin departure >= ${C.departureSevereC} C` };
  }
  if (rawDep >= C.departureHeatwaveC) {
    return { ...base, departureC, category: 'WARM_NIGHT', basis: `Daytime Tmax >= ${minTmax} C and Tmin departure >= ${C.departureHeatwaveC} C` };
  }
  return { ...base, departureC, category: 'NONE', basis: `Tmin departure ${departureC} C below ${C.departureHeatwaveC} C` };
}

export interface DatedAssessment {
  date: string; // YYYY-MM-DD
  assessment: HeatwaveDayAssessment;
}

export interface HeatwaveEpisode {
  /** Index in the supplied series of "today" */
  todayIndex: number;
  todayCategory: HeatwaveCategory;
  /** Consecutive qualifying days ending today, counting past days present in the series (0 if today does not qualify). */
  dayOfEpisode: number;
  /** Consecutive qualifying days after today (forecast). */
  forecastContinuationDays: number;
  /** Total length of the run containing today, past+future within the series (0 if today does not qualify). */
  episodeLengthDays: number;
  /** IMD declares a heat wave when criteria hold on >= 2 consecutive days. */
  meetsTwoDayCondition: boolean;
  /** First qualifying run starting after today (early warning). */
  upcoming: { startDate: string; leadDays: number; lengthDays: number; peakCategory: HeatwaveCategory } | null;
  indeterminateDays: number;
  /** Days in the series with a definitive (non-INDETERMINATE) assessment. */
  assessedDays: number;
}

const qualifies = (c: HeatwaveCategory) => c === 'HEATWAVE' || c === 'SEVERE_HEATWAVE';

export function detectHeatwaveEpisode(series: DatedAssessment[], todayDate: string): HeatwaveEpisode | null {
  const todayIndex = series.findIndex((s) => s.date === todayDate);
  if (todayIndex < 0) return null;

  const todayCategory = series[todayIndex].assessment.category;

  let dayOfEpisode = 0;
  if (qualifies(todayCategory)) {
    for (let i = todayIndex; i >= 0 && qualifies(series[i].assessment.category); i--) dayOfEpisode++;
  }

  let forecastContinuationDays = 0;
  if (qualifies(todayCategory)) {
    for (let i = todayIndex + 1; i < series.length && qualifies(series[i].assessment.category); i++) {
      forecastContinuationDays++;
    }
  }

  const episodeLengthDays = qualifies(todayCategory) ? dayOfEpisode + forecastContinuationDays : 0;

  // Next qualifying run after today (skipping the run that contains today).
  let upcoming: HeatwaveEpisode['upcoming'] = null;
  let i = todayIndex + 1;
  if (qualifies(todayCategory)) {
    while (i < series.length && qualifies(series[i].assessment.category)) i++;
  }
  for (; i < series.length; i++) {
    if (qualifies(series[i].assessment.category)) {
      let len = 0;
      let peak: HeatwaveCategory = 'HEATWAVE';
      for (let j = i; j < series.length && qualifies(series[j].assessment.category); j++) {
        len++;
        if (series[j].assessment.category === 'SEVERE_HEATWAVE') peak = 'SEVERE_HEATWAVE';
      }
      upcoming = { startDate: series[i].date, leadDays: i - todayIndex, lengthDays: len, peakCategory: peak };
      break;
    }
  }

  const futureAndToday = series.slice(todayIndex);
  return {
    todayIndex,
    todayCategory,
    dayOfEpisode,
    forecastContinuationDays,
    episodeLengthDays,
    meetsTwoDayCondition: episodeLengthDays >= 2,
    upcoming,
    indeterminateDays: futureAndToday.filter((s) => s.assessment.category === 'INDETERMINATE').length,
    assessedDays: futureAndToday.filter((s) => s.assessment.category !== 'INDETERMINATE').length,
  };
}

/**
 * Explicit operational stage distinguishing a 1-day exceedance (WATCH) from
 * a 2+ consecutive-day run satisfying IMD's persistence condition.
 */
export function heatwaveAlertStage(episode: HeatwaveEpisode): HeatwaveAlertStage {
  if (episode.todayCategory === 'SEVERE_HEATWAVE') {
    return episode.meetsTwoDayCondition ? 'SEVERE_HEATWAVE' : 'WATCH';
  }
  if (episode.todayCategory === 'HEATWAVE') {
    return episode.meetsTwoDayCondition ? 'HEATWAVE' : 'WATCH';
  }
  if (episode.todayCategory === 'INDETERMINATE') return 'INDETERMINATE';
  if (episode.upcoming && episode.upcoming.leadDays <= 5) return 'WATCH';
  return 'NONE';
}

/**
 * ThermaShield internal alert level (NOT an IMD colour-coded warning).
 * Respects IMD's 2-consecutive-day persistence condition (meetsTwoDayCondition):
 *   RED    : today meets SEVERE heat-wave criteria AND >= 2 consecutive days
 *   ORANGE : today meets heat-wave criteria (>= 2 days), OR single-day SEVERE exceedance
 *   YELLOW : single-day heat-wave exceedance (WATCH), OR INDETERMINATE while Tmax is high,
 *            OR a qualifying run is forecast within 5 days
 *   GREEN  : criteria evaluated and not met, no run forecast within 5 days
 */
export function heatwaveAlertCode(episode: HeatwaveEpisode): HeatwaveAlertCode {
  if (episode.todayCategory === 'SEVERE_HEATWAVE') {
    return episode.meetsTwoDayCondition ? 'RED' : 'ORANGE';
  }
  if (episode.todayCategory === 'HEATWAVE') {
    return episode.meetsTwoDayCondition ? 'ORANGE' : 'YELLOW';
  }
  if (episode.todayCategory === 'INDETERMINATE') return 'YELLOW';
  if (episode.upcoming && episode.upcoming.leadDays <= 5) return 'YELLOW';
  return 'GREEN';
}

/**
 * Linear interpolation of a monthly climatological normal to a calendar date.
 * Monthly means represent mid-month; interpolating avoids a step change on the 1st.
 * Returns null if either neighbouring month is unavailable.
 */
export function interpolateMonthlyNormal(
  monthlyNormals: Array<number | null>, // index 0 = January
  dateIso: string
): number | null {
  if (monthlyNormals.length !== 12) return null;
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return null;
  const monthIdx = m - 1;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pos = (d - 0.5) / daysInMonth; // 0..1 across the month
  const neighbourIdx = pos < 0.5 ? (monthIdx + 11) % 12 : (monthIdx + 1) % 12;
  const here = monthlyNormals[monthIdx];
  const other = monthlyNormals[neighbourIdx];
  if (here === null || other === null || here === undefined || other === undefined) return null;
  const w = Math.abs(pos - 0.5); // weight toward neighbour (0 at mid-month, 0.5 at boundary)
  return round1(here * (1 - w) + other * w);
}
