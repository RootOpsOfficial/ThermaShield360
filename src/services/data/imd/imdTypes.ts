export type ImdAlertCode = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';

/** Numeric severity codes published in IMD warning/nowcast feeds (1=Green, 2=Yellow, 3=Orange, 4=Red). */
export type ImdColorCodeNumber = 1 | 2 | 3 | 4;

/**
 * Station observation aligned with the official IMD API Management Platform
 * (`https://api.imd.gov.in/api/v1/*`). Official IMD station identifiers are
 * 5-digit WMO station IDs (e.g. '42182' New Delhi Safdarjung, '43063' Pune).
 * Every meteorological measurement is nullable so missing fields are never fabricated.
 */
export interface ImdStationObservation {
  /** Official 5-digit WMO station ID (e.g. '42182', '43063'). Kept as `stationCode` for backward compatibility. */
  stationCode: string;
  /** Explicit alias for the official 5-digit WMO station ID when mapped from api.imd.gov.in. */
  wmoStationId?: string | null;
  stationName: string;
  /** Observation timestamp supplied by IMD (null if absent; never substituted with retrieval time). */
  observedAt: string | null;
  /** Explicit timezone of `observedAt` as supplied by IMD (typically 'IST' / 'UTC+05:30' or 'UTC'). */
  rawTimestampTz?: string | null;
  /** null when the official feed did not supply the field (never fabricated) */
  maxTemperatureC: number | null;
  minTemperatureC: number | null;
  currentTemperatureC: number | null;
  /** IMD climatological normal max temperature (1991–2020) when supplied by the official bulletin. */
  normalMaxTempC?: number | null;
  /** IMD climatological normal min temperature (1991–2020) when supplied by the official bulletin. */
  normalMinTempC?: number | null;
  /** Wet-bulb temperature (°C) if directly reported by the observatory. */
  wetBulbC?: number | null;
  departureFromNormalDegC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  rainfallPast24hMm: number | null;
  pressureHpa: number | null;
}

/**
 * District-level warning aligned with IMD API v1 district warning/nowcast feeds
 * (color codes 1–4, `toi` issued time, `Vupto` validity end, OBJ_ID / LGD code).
 */
export interface ImdDistrictWarning {
  /** IMD internal district object ID (`OBJ_ID`) when provided. */
  districtId?: string | null;
  /** India Local Government Directory (LGD) district code when mapped (matches NDMA SACHET CAP geocodes). */
  lgdCode?: string | null;
  district: string;
  state: string;
  warningDate: string;
  /** Issuance timestamp (`toi`) supplied by IMD. */
  issuedAt?: string | null;
  /** Validity expiry timestamp (`Vupto`) supplied by IMD. */
  validUpto?: string | null;
  alertCode: ImdAlertCode;
  /** Raw numeric alert code from IMD (1=Green, 2=Yellow, 3=Orange, 4=Red). */
  rawColorCode?: ImdColorCodeNumber | null;
  warningText: string;
  heatwaveType: 'NONE' | 'HEATWAVE' | 'SEVERE_HEATWAVE';
  /** null when not supplied by the official bulletin */
  expectedMaxTempC: number | null;
  /** Canonical official feed URL from which the warning was retrieved. */
  sourceUrl?: string | null;
}

/**
 * Seasonal outlook metadata. ENSO and IOD status are nullable so no state is
 * ever fabricated when the official IMD seasonal bulletin omits them.
 */
export interface ImdSeasonalOutlook {
  issueSeason: string;
  /** null when no official seasonal probability was published */
  heatwaveProbabilityAboveNormalPct: number | null;
  ensoStatus: 'El Niño' | 'La Niña' | 'ENSO-Neutral' | null;
  iodStatus: 'Positive IOD' | 'Negative IOD' | 'Neutral IOD' | null;
  bulletinTitle: string;
  issuedAt?: string | null;
  validPeriod?: string | null;
  sourceUrl?: string | null;
}

export interface ImdRawData {
  station: ImdStationObservation;
  warning: ImdDistrictWarning;
  seasonalOutlook: ImdSeasonalOutlook;
  officialBulletinRef: string;
}
