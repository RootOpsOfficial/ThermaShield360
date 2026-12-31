import {
  ThermaShieldNormalizedRecord,
  NormalizationValidationStatus,
  DataAvailabilityStatus,
} from '../normalization/thermaShieldRecord.js';
import { ValidationAuditResult, validateNormalizedRecord } from './validationEngine.js';
import { fetchOpenMeteoRaw } from '../data/openMeteo/openMeteoClient.js';
import { fetchEcmwfRaw } from '../data/ecmwf/ecmwfClient.js';
import { fetchNoaaGfsRaw } from '../data/noaa/gfs/gfsClient.js';
import { fetchCopernicusEra5Raw } from '../data/copernicus/era5Client.js';
import { fetchNasaPowerRaw } from '../data/nasa/power/nasaPowerClient.js';
import { fetchImdRaw } from '../data/imd/imdClient.js';
import {
  normalizeOpenMeteoPayload,
  normalizeEcmwfPayload,
  normalizeNoaaGfsPayload,
  normalizeCopernicusEra5Payload,
  normalizeNasaPowerPayload,
  normalizeImdPayload,
} from '../normalization/normalizerService.js';
import { isRecordQuarantined } from '../fusion/multiSourceFusionEngine.js';

export interface ProvenanceAuditEntry {
  // Canonical 25-Field Traceability Contract
  source: string;              // 1. Source
  provider: string;            // 2. Provider
  dataset: string;             // 3. Dataset
  model: string;               // 4. Model
  variable: string;            // 5. Variable
  value: string;               // 6. Value
  numericValue: number | null; // Value as raw number (or null)
  unit: string;                // 7. Unit
  dataType: string;            // 8. Data Type
  run: string | null;          // 9. Run
  issuedAt: string | null;     // 10. Issued At
  validTime: string | null;    // 11. Valid Time
  forecastLead: string | null; // 12. Forecast Lead
  latitude: number;            // 13. Latitude
  longitude: number;           // 14. Longitude
  sourceLatitude: number | null;  // 15. Source Latitude
  sourceLongitude: number | null; // 16. Source Longitude
  spatialMethod: string | null;   // 17. Spatial Method
  spatialDistanceKm: number | null; // 18. Spatial Distance (km)
  resolution: string | null;      // 19. Resolution
  spatialResolution: string | null; // Alias for Resolution
  retrievedAt: string;         // 20. Retrieved At
  availability: DataAvailabilityStatus; // 21. Availability
  validationStatus: NormalizationValidationStatus; // 22. Validation Status
  qualityStatus: string;       // 23. Quality Status
  errorCode?: string | null;   // 24. Error Code
  recordId: string;            // 25. Record ID

  // UI helpers
  type: string;
  checksPassed: string;
  details: string;
}

export interface ProvenanceLedgerState {
  lastUpdated: string;
  location: { lat: number; lng: number };
  entries: ProvenanceAuditEntry[];
  records: ThermaShieldNormalizedRecord[];
  auditResults: Record<string, ValidationAuditResult>;
}

interface LedgerCacheEntry {
  ledger: ProvenanceLedgerState;
  timestamp: number;
}

const LEDGER_TTL_MS = 60 * 1000; // 60 seconds cache
const MAX_LEDGER_CACHE_ENTRIES = 20;
const ledgerCache = new Map<string, LedgerCacheEntry>();
const ledgerInFlight = new Map<string, Promise<ProvenanceLedgerState>>();

export function clearProvenanceCache(): void {
  ledgerCache.clear();
  ledgerInFlight.clear();
}

export function getCachedProvenanceLedger(lat: number, lng: number): ProvenanceLedgerState | null {
  const locationKey = `${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const now = Date.now();
  const cached = ledgerCache.get(locationKey);
  if (cached && now - cached.timestamp < LEDGER_TTL_MS) {
    ledgerCache.delete(locationKey);
    ledgerCache.set(locationKey, cached);
    return cached.ledger;
  }
  return null;
}

export async function ingestAndAuditAllSources(
  lat: number,
  lng: number,
  forceRefresh = false
): Promise<ProvenanceLedgerState> {
  // Location-keyed bounded LRU cache with single-flight deduplication
  const locationKey = `${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const now = Date.now();
  if (!forceRefresh) {
    const cached = ledgerCache.get(locationKey);
    if (cached && now - cached.timestamp < LEDGER_TTL_MS) {
      ledgerCache.delete(locationKey);
      ledgerCache.set(locationKey, cached);
      return cached.ledger;
    }
    const existingFlight = ledgerInFlight.get(locationKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runIngest = async (): Promise<ProvenanceLedgerState> => {

  // Stagger all Open-Meteo-domain providers sequentially (including ERA5 archive proxy)
  // to avoid burst IP rate-limits. Never clear IP-wide cooldown on location changes.
  const openMeteoRaw = await fetchOpenMeteoRaw(lat, lng);
  await new Promise((r) => setTimeout(r, 350));
  const ecmwfRaw = await fetchEcmwfRaw(lat, lng);
  await new Promise((r) => setTimeout(r, 350));
  const noaaGfsRaw = await fetchNoaaGfsRaw(lat, lng);
  await new Promise((r) => setTimeout(r, 350));
  const era5Raw = await fetchCopernicusEra5Raw(lat, lng);

  // Independent domains can execute concurrently without Open-Meteo IP contention
  const [nasaPowerRaw, imdRaw] = await Promise.all([
    fetchNasaPowerRaw(lat, lng),
    fetchImdRaw(lat, lng),
  ]);

  // Normalize
  const openMeteoRecord = normalizeOpenMeteoPayload(openMeteoRaw);
  const ecmwfRecord = normalizeEcmwfPayload(ecmwfRaw);
  const noaaRecord = normalizeNoaaGfsPayload(noaaGfsRaw);
  const era5Record = normalizeCopernicusEra5Payload(era5Raw);
  const nasaRecord = normalizeNasaPowerPayload(nasaPowerRaw);
  const imdRecord = normalizeImdPayload(imdRaw);

  const rawRecords = [openMeteoRecord, ecmwfRecord, noaaRecord, era5Record, nasaRecord, imdRecord];
  const records = rawRecords.filter((rec) => !isRecordQuarantined(rec));

  // Validate each record
  const auditResults: Record<string, ValidationAuditResult> = {};
  records.forEach((rec) => {
    const audit = validateNormalizedRecord(rec, { lat, lng });
    auditResults[rec.id] = audit;
    rec.validationStatus = audit.overallStatus;
  });

  // Format timestamps explicitly in Asia/Kolkata IST so UTC servers never mislabel UTC as IST
  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return 'UNAVAILABLE';
      return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }) + ' IST';
    } catch {
      return 'UNAVAILABLE';
    }
  };

  const getAuditPassedStr = (recId: string) => {
    const audit = auditResults[recId];
    return audit ? `${audit.passedCount}/${audit.totalChecks} Passed` : '0/7 Passed';
  };

  const buildEntry = (
    rec: ThermaShieldNormalizedRecord,
    variable: string,
    numVal: number | null,
    unit: string,
    typeLabel: string,
    details: string
  ): ProvenanceAuditEntry => {
    const isLiveOrDegraded = rec.availability === 'LIVE' || rec.availability === 'DEGRADED';
    const finalNumVal = isLiveOrDegraded ? numVal : null;
    const valueStr = finalNumVal !== null
      ? (unit === '%' || unit === 'W/m²' ? `${Math.round(finalNumVal)}${unit}` : `${finalNumVal.toFixed(1)}${unit ? ' ' + unit : ''}`)
      : 'NULL';

    return {
      variable,
      value: valueStr,
      numericValue: finalNumVal,
      unit,
      source: rec.source,
      provider: rec.provider,
      dataset: rec.dataset,
      model: rec.model,
      run: rec.run,
      issuedAt: rec.issuedAt,
      validTime: rec.validTime,
      forecastLead: rec.forecastLeadHours !== null ? `+${rec.forecastLeadHours}h` : null,
      latitude: rec.latitude,
      longitude: rec.longitude,
      sourceLatitude: rec.sourceLatitude,
      sourceLongitude: rec.sourceLongitude,
      spatialResolution: rec.resolution,
      resolution: rec.resolution,
      spatialMethod: rec.spatialMethod,
      spatialDistanceKm: rec.spatialDistanceKm,
      dataType: rec.dataType,
      retrievedAt: formatTime(rec.retrievedAt),
      qualityStatus: rec.qualityStatus,
      validationStatus: rec.validationStatus,
      availability: rec.availability,
      errorCode: rec.errorCode ?? null,
      recordId: rec.id,
      type: typeLabel,
      checksPassed: getAuditPassedStr(rec.id),
      details,
    };
  };

  const rawEntries: { rec: ThermaShieldNormalizedRecord; variable: string; val: number | null; unit: string; type: string; details: string }[] = [
    // Temperature entries
    { rec: openMeteoRecord, variable: 'Temperature', val: openMeteoRecord.temperatureC, unit: '°C', type: 'Model Analysis / Forecast', details: 'High-res operational NWP mesh (Open-Meteo)' },
    { rec: ecmwfRecord, variable: 'Temperature', val: ecmwfRecord.temperatureC, unit: '°C', type: 'Global Forecast (IFS)', details: 'ECMWF IFS 0.25° via Open-Meteo proxy' },
    { rec: noaaRecord, variable: 'Temperature', val: noaaRecord.temperatureC, unit: '°C', type: 'Global Forecast (GFS)', details: 'NOAA GFS 0.25° via Open-Meteo proxy' },
    { rec: imdRecord, variable: 'Temperature', val: imdRecord.temperatureC, unit: '°C', type: 'In-Situ Station (IMD)', details: imdRecord.model || 'IMD Station' },
    { rec: era5Record, variable: 'Temperature', val: era5Record.temperatureC, unit: '°C', type: 'Historical Reanalysis (T-7d)', details: 'ERA5 recent daily mean (T-7d via Open-Meteo archive proxy)' },

    // Relative Humidity entries
    { rec: openMeteoRecord, variable: 'Relative Humidity', val: openMeteoRecord.relativeHumidityPercent, unit: '%', type: 'Model Analysis / Forecast', details: 'Near-surface 2m model RH (Open-Meteo)' },
    { rec: ecmwfRecord, variable: 'Relative Humidity', val: ecmwfRecord.relativeHumidityPercent, unit: '%', type: 'Global Forecast (IFS)', details: 'ECMWF IFS 2m RH via Open-Meteo proxy' },
    { rec: noaaRecord, variable: 'Relative Humidity', val: noaaRecord.relativeHumidityPercent, unit: '%', type: 'Global Forecast (GFS)', details: 'NOAA GFS 2m RH via Open-Meteo proxy' },
    { rec: imdRecord, variable: 'Relative Humidity', val: imdRecord.relativeHumidityPercent, unit: '%', type: 'In-Situ Station (IMD)', details: imdRecord.model || 'IMD Station' },

    // Solar Radiation entries
    { rec: nasaRecord, variable: 'Solar Radiation', val: nasaRecord.solarRadiationWm2, unit: 'W/m²', type: 'Solar Irradiance (GHI)', details: 'NASA POWER satellite flux assimilation' },
    { rec: openMeteoRecord, variable: 'Solar Radiation', val: openMeteoRecord.solarRadiationWm2, unit: 'W/m²', type: 'Solar Irradiance (GHI)', details: 'Open-Meteo shortwave_radiation (horizontal plane)' },

    // Wind Speed entries
    { rec: openMeteoRecord, variable: 'Wind Speed', val: openMeteoRecord.windSpeedMs, unit: 'm/s', type: 'Model Analysis / Forecast', details: '10m model wind speed (Open-Meteo)' },
    { rec: imdRecord, variable: 'Wind Speed', val: imdRecord.windSpeedMs, unit: 'm/s', type: 'Station Observation', details: imdRecord.model || 'IMD Station' },

    // Surface Pressure
    { rec: openMeteoRecord, variable: 'Surface Pressure', val: openMeteoRecord.surfacePressureHpa, unit: 'hPa', type: 'Model Analysis / Forecast', details: 'Model surface barometric pressure (Open-Meteo)' },
  ];

  const entries: ProvenanceAuditEntry[] = rawEntries
    .filter((e) => records.some((r) => r.id === e.rec.id))
    .map((e) => buildEntry(e.rec, e.variable, e.val, e.unit, e.type, e.details));

  const ledger: ProvenanceLedgerState = {
    lastUpdated: new Date().toISOString(),
    location: { lat, lng },
    entries,
    records,
    auditResults,
  };
  ledgerCache.delete(locationKey);
  ledgerCache.set(locationKey, { ledger, timestamp: Date.now() });
  while (ledgerCache.size > MAX_LEDGER_CACHE_ENTRIES) {
    const oldestKey = ledgerCache.keys().next().value;
    if (oldestKey === undefined) break;
    ledgerCache.delete(oldestKey);
  }
  return ledger;
  };

  if (forceRefresh) {
    return runIngest();
  }
  const promise = runIngest().finally(() => {
    ledgerInFlight.delete(locationKey);
  });
  ledgerInFlight.set(locationKey, promise);
  return promise;
}
