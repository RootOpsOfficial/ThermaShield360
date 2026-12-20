/**
 * Heatwave classification against the India Meteorological Department (IMD)
 * published heat-wave criteria.
 *
 * IMPORTANT — what this is and is not:
 *  - It applies IMD's *numeric criteria* to a single point's daily maximum
 *    temperature (model-derived or observed, whichever the caller supplies).
 *  - It is NOT an official IMD declaration. IMD declares heat waves from
 *    station networks (criteria met at >= 2 stations in a meteorological
 *    sub-division) and uses its own 1981-2010 daily normals.
 *  - The "normal" maximum temperature is supplied by the caller. When it is
 *    unavailable, departure-based criteria are reported as INDETERMINATE
 *    instead of being guessed.
 *
 * IMD criteria implemented (Tmax = actual maximum temperature):
 *   Plains : Tmax >= 40 C AND departure >= 4.5 C  -> Heat Wave
 *                           departure >= 6.5 C  -> Severe Heat Wave
 *            Irrespective of normal: Tmax >= 45 C -> Heat Wave, >= 47 C -> Severe
 *   Coastal: Tmax >= 37 C AND departure >= 4.5 C  -> Heat Wave (>= 6.5 severe)
 *   Hilly  : Tmax >= 30 C AND departure >= 4.5 C  -> Heat Wave (>= 6.5 severe)
 */

export type HeatwaveRegion = 'PLAINS' | 'COASTAL' | 'HILLY';
export type HeatwaveCategory = 'NONE' | 'HEATWAVE' | 'SEVERE_HEATWAVE' | 'INDETERMINATE';
export type HeatwaveAlertCode = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';

export const IMD_HEATWAVE_CRITERIA = {
  minTmaxC: { PLAINS: 40, COASTAL: 37, HILLY: 30 } as Record<HeatwaveRegion, number>,
  departureHeatwaveC: 4.5,
  departureSevereC: 6.5,
  absoluteHeatwaveC: 45, // plains only
  absoluteSevereC: 47, // plains only
} as const;

/** Elevation above which a point is treated as "hilly" for criteria selection (documented assumption). */
export const HILLY_ELEVATION_M = 1000;

export interface HeatwaveDayAssessment {
  category: HeatwaveCategory;
  tmaxC: number | null;
  normalTmaxC: number | null;
  departureC: number | null;
  region: HeatwaveRegion;
  /** Which criterion triggered the category, or why it is indeterminate/none. */
  basis: string;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function regionFromElevation(elevationM: number | null | undefined): HeatwaveRegion {
  if (typeof elevationM === 'number' && Number.isFinite(elevationM) && elevationM >= HILLY_ELEVATION_M) {
    return 'HILLY';
  }
  // Coastal vs plains cannot be determined from coordinates alone; PLAINS is the
  // conservative default and is reported as an assumption by callers.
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

  const departureC =
    normalTmaxC !== null && Number.isFinite(normalTmaxC) ? round1(tmaxC - normalTmaxC) : null;

  // 1. Absolute criteria (plains only) — valid irrespective of the normal.
  if (region === 'PLAINS') {
    if (tmaxC >= C.absoluteSevereC) {
      return { ...base, departureC, category: 'SEVERE_HEATWAVE', basis: `Tmax >= ${C.absoluteSevereC} C (absolute criterion, plains)` };
    }
  }

  // 2. Departure-based criteria.
  const minT = C.minTmaxC[region];
  if (departureC !== null && tmaxC >= minT) {
    if (departureC >= C.departureSevereC) {
      return { ...base, departureC, category: 'SEVERE_HEATWAVE', basis: `Tmax >= ${minT} C and departure >= ${C.departureSevereC} C` };
    }
    if (departureC >= C.departureHeatwaveC) {
      return { ...base, departureC, category: 'HEATWAVE', basis: `Tmax >= ${minT} C and departure >= ${C.departureHeatwaveC} C` };
    }
  }

  // 3. Absolute heat-wave criterion (plains only).
  if (region === 'PLAINS' && tmaxC >= C.absoluteHeatwaveC) {
    return { ...base, departureC, category: 'HEATWAVE', basis: `Tmax >= ${C.absoluteHeatwaveC} C (absolute criterion, plains)` };
  }

  // 4. Cannot evaluate departure criterion although Tmax is high enough to matter.
  if (departureC === null && tmaxC >= minT) {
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
 * ThermaShield internal alert level (NOT an IMD colour-coded warning).
 *   RED    : today meets the SEVERE heat-wave criteria
 *   ORANGE : today meets heat-wave criteria
 *   YELLOW : criteria cannot be evaluated while Tmax is high, OR a qualifying run is forecast within 5 days
 *   GREEN  : criteria evaluated and not met, no run forecast within 5 days
 */
export function heatwaveAlertCode(episode: HeatwaveEpisode): HeatwaveAlertCode {
  if (episode.todayCategory === 'SEVERE_HEATWAVE') return 'RED';
  if (episode.todayCategory === 'HEATWAVE') return 'ORANGE';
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
