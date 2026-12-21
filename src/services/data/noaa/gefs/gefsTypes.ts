export interface GefsMemberData {
  memberId: string;
  runTime: string;
  validTime: string;
  variable: string;
  value: number;
  source: string;
  model: string;
}

/** Per-day ensemble statistics of daily maximum 2 m temperature (one value per member). */
export interface GefsDailyTmax {
  /** Local calendar date (YYYY-MM-DD) in the grid cell's timezone */
  date: string;
  /** Whole days after the location's current local date (0 = today) */
  leadDays: number;
  memberCount: number;
  /** One daily-maximum value per member (°C), ascending */
  memberTmaxC: number[];
  meanC: number;
  /** Sample standard deviation across members (°C) */
  spreadC: number | null;
  p10C: number;
  p50C: number;
  p90C: number;
  minC: number;
  maxC: number;
}

export interface NoaaGefsRawData {
  model: 'GEFS-Global-Ensemble';
  ensembleMemberCount: number;
  run: string;
  issuedAt: string;
  validTime: string;
  leadHours: number;
  latitude: number;
  longitude: number;
  ensembleMeanTempC: number | null;
  ensembleSpreadDegC: number | null; // Real standard deviation across ensemble members
  ensembleP10TempC: number | null;
  ensembleP50TempC: number | null;
  ensembleP90TempC: number | null;
  ensembleMaxTempC: number | null;
  ensembleMinTempC: number | null;
  /** Deprecated: instantaneous 40°C exceedance was not a heat-wave criterion; always null. Use dailyTmax with the shared classifier. */
  heatwaveExceedanceProbabilityPct: number | null;
  /** Ensemble daily-maximum temperature statistics for the whole forecast range (GFS 0.5° ensemble, 31 members). */
  dailyTmax: GefsDailyTmax[];
  relativeHumidityMeanPct: number | null;
  windSpeedMeanMs: number | null;
  /** Members at the current local hour (used only for the near-term consensus temperature) */
  members: GefsMemberData[];
  sourceUrl: string;
}
