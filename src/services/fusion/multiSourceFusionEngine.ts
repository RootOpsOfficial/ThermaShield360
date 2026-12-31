import { ThermaShieldNormalizedRecord } from '../normalization/thermaShieldRecord.js';
import { calculateDewPoint } from '../normalization/unitConverter.js';

export type AgreementLevel =
  | 'STRONG_AGREEMENT'
  | 'MODERATE_AGREEMENT'
  | 'DIVERGENCE_DETECTED'
  | 'SINGLE_SOURCE'
  | 'NO_DATA';

export interface ModelContribution {
  source: string;
  model: string;
  weight: number;
  temperatureC: number;
  humidityPct: number | null;
  windSpeedMs: number | null;
  solarRadiationWm2: number | null;
  status: string;
}

/**
 * A single, comparable row for EVERY source that returned data for this location,
 * whether or not it participates in the weighted consensus. This allows authorities
 * to compare independent source signals (e.g. ECMWF vs GFS vs Open-Meteo vs ERA5)
 * side-by-side without altering the scientifically-correct consensus weighting.
 */
export interface SourceComparisonEntry {
  source: string;
  model: string;
  /** Data semantics for this row (LIVE / FORECAST / REANALYSIS / OBSERVED …) */
  dataType: string;
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedMs: number | null;
  solarRadiationWm2: number | null;
  /** Whether this source participates in the weighted temperature consensus */
  inConsensus: boolean;
  agreementWithFusedDegC: number | null;
  status: string;
  run: string | null;
  validTime: string | null;
}

export interface OutlierRejection {
  source: string;
  model: string;
  temperatureC: number;
  medianTempC: number;
  deviationC: number;
  thresholdC: number;
  reason: string;
}

export interface InterModelAgreementMatrix {
  spreadTempDegC: number;
  stdDevTempDegC: number;
  meanTempC: number | null;
  medianTempC: number | null;
  spreadRhPct: number;
  agreementLevel: AgreementLevel;
  /** Heuristic inter-model agreement score (NOT calibrated forecast probability/accuracy). */
  agreementScorePct: number | null;
  /** @deprecated Backward-compatible alias for agreementScorePct. */
  confidenceScorePct: number | null;
  /** Records rejected by robust median + MAD outlier screening (only active with >= 3 models). */
  outliersRejected?: OutlierRejection[];
  divergenceAlert?: {
    isDivergent: boolean;
    headline: string;
    details: string;
    affectedModels: string[];
    recommendedAction: string;
  };
}

export interface GroundObservationTruth {
  source: string;
  temperatureC: number;
  relativeHumidityPercent: number | null;
  windSpeedMs: number | null;
  observedAt: string | null;
  nwpBiasDegC: number | null;
  biasNote?: string | null;
}

const MAX_BIAS_TIME_DIFF_MS = 60 * 60 * 1000; // 60 minutes
const MAX_BIAS_DISTANCE_KM = 25;

export interface FusedConsensusMeteorology {
  fusedTemperatureC: number | null;
  fusedHumidityPct: number | null;
  fusedWindSpeedMs: number | null;
  fusedSolarRadiationWm2: number | null;
  fusedPressureHpa: number | null;
  fusedDewPointC: number | null;
  climatologicalAnomalyDegC: number | null;
  groundObservation: GroundObservationTruth | null;
  agreementMatrix: InterModelAgreementMatrix;
  contributingModels: ModelContribution[];
  /** Every source that returned data for this location, for side-by-side comparison */
  sourceComparison: SourceComparisonEntry[];
  consensusTimestamp: string;
  provenanceSummary: string;
}

// Base Operational Forecast Model Weights for Western Maharashtra / Pune domain
const BASE_WEIGHTS: Record<string, number> = {
  'ECMWF IFS': 0.55,  // Global high-res dynamic core (primary)
  'NOAA GFS': 0.45,   // Global numerical prediction (primary)
  'Open-Meteo': 1.0,  // Operational mesh fallback when primary NWP is down
};

/**
 * Explicit non-production data modes permitted to include DEMO / SIMULATED_REPLAY records.
 * Every other value (unset, 'live', 'Live ', 'production', 'staging', invalid strings) FAILS CLOSED.
 */
const EXPLICIT_NON_PROD_DEMO_MODES = new Set(['demo', 'test', 'sandbox', 'development', 'dev']);

/**
 * Requirement D: Demo Quarantine Check (fail-closed)
 * In NODE_ENV=production, OR whenever DATA_MODE is not an explicit non-production mode,
 * records tagged as DEMO or SIMULATED_REPLAY must NEVER enter operational fusion, thermal
 * calculations, or risk calculations.
 */
export function isRecordQuarantined(record: ThermaShieldNormalizedRecord): boolean {
  const isDemoTagged =
    record.dataType === 'DEMO' || (record.dataType as string) === 'SIMULATED_REPLAY';
  if (!isDemoTagged) return false;

  const nodeEnv = (
    (typeof process !== 'undefined' && process.env?.NODE_ENV) ||
    ''
  )
    .trim()
    .toLowerCase();
  if (nodeEnv === 'production') {
    return true;
  }

  const dataMode = (
    (typeof process !== 'undefined' && process.env?.DATA_MODE) ||
    'live'
  )
    .trim()
    .toLowerCase();

  return !EXPLICIT_NON_PROD_DEMO_MODES.has(dataMode);
}

const MAD_MIN_FLOOR_DEG_C = 0.5;
const MAD_OUTLIER_Z_THRESHOLD = 3.5;
const MAD_CONSISTENCY_FACTOR = 1.4826;

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function computeRecencyDecayFactor(validTime: string | null | undefined, nowMs: number): number {
  if (!validTime) return 0.85;
  const parsed = Date.parse(validTime);
  if (!Number.isFinite(parsed)) return 0.85;
  const ageHours = Math.max(0, (nowMs - parsed) / (60 * 60 * 1000));
  if (ageHours <= 1) return 1.0;
  if (ageHours <= 3) return 0.9;
  if (ageHours <= 6) return 0.75;
  if (ageHours <= 12) return 0.5;
  return 0.25;
}

/**
 * Builds a comparable row for every source that returned a usable observation,
 * regardless of whether it enters the weighted consensus. This preserves source
 * identity and lets the UI show a true multi-source comparison.
 */
function buildSourceComparison(
  unquarantined: ThermaShieldNormalizedRecord[],
  fusedTemp: number | null,
  consensusRecords: ThermaShieldNormalizedRecord[]
): SourceComparisonEntry[] {
  const consensusIds = new Set(consensusRecords.map((r) => r.id));
  return unquarantined
    .filter((r) => r.availability === 'LIVE' || r.availability === 'DEGRADED')
    .map((r) => ({
      source: r.source,
      model: r.model,
      dataType: r.dataType,
      temperatureC: typeof r.temperatureC === 'number' ? r.temperatureC : null,
      humidityPct: r.relativeHumidityPercent,
      windSpeedMs: r.windSpeedMs,
      solarRadiationWm2: r.solarRadiationWm2,
      inConsensus: consensusIds.has(r.id),
      agreementWithFusedDegC:
        fusedTemp !== null && typeof r.temperatureC === 'number'
          ? Math.round((r.temperatureC - fusedTemp) * 10) / 10
          : null,
      status: r.validationStatus,
      run: r.run,
      validTime: r.validTime,
    }))
    .sort((a, b) => a.source.localeCompare(b.source));
}

export function fuseMultiSourceRecords(
  records: ThermaShieldNormalizedRecord[]
): FusedConsensusMeteorology {
  // CRITICAL ARCHITECTURAL RULES:
  // 1. DEMO QUARANTINE: Any DEMO or SIMULATED_REPLAY record is strictly quarantined in DATA_MODE=live.
  // 2. Operational NWP fusion applies strictly to LIVE or DEGRADED OPERATIONAL_FORECAST streams from independent models.
  // 3. Aggregator streams (Open-Meteo) blend ECMWF and ICON. If ECMWF IFS or NOAA GFS are live,
  //    Open-Meteo is excluded from the consensus to prevent double-counting ECMWF data.
  // 4. Observations (IMD AWS, NCEI) are quarantined from forecast averaging and treated as Ground Truth benchmarks.
  // 5. Reanalysis (ERA5) is quarantined and used strictly for Climatological Departure (Delta T).
  const unquarantined = records.filter((r) => !isRecordQuarantined(r));

  const liveOperationalForecasts = unquarantined.filter(
    (r) =>
      (r.availability === 'LIVE' || r.availability === 'DEGRADED') &&
      r.sourceRole === 'OPERATIONAL_FORECAST' &&
      typeof r.temperatureC === 'number' &&
      !isNaN(r.temperatureC) &&
      isFinite(r.temperatureC)
  );

  const hasDedicatedModels = liveOperationalForecasts.some(
    (r) => r.source === 'ECMWF IFS' || r.source === 'NOAA GFS'
  );

  // De-duplicate aggregator when constituent NWP cores are active
  const candidateRecords = hasDedicatedModels
    ? liveOperationalForecasts.filter((r) => r.source !== 'Open-Meteo')
    : liveOperationalForecasts;

  // Robust Median + MAD outlier rejection (ONLY when 3+ independent operational models are active)
  const outliersRejected: OutlierRejection[] = [];
  let activeRecords = candidateRecords;
  if (candidateRecords.length >= 3) {
    const candidateTemps = candidateRecords.map((r) => r.temperatureC as number);
    const med = computeMedian(candidateTemps);
    const absDevs = candidateTemps.map((t) => Math.abs(t - med));
    const rawMad = computeMedian(absDevs);
    const effectiveMad = Math.max(MAD_MIN_FLOOR_DEG_C, rawMad);
    const thresholdC = Math.round(MAD_OUTLIER_Z_THRESHOLD * MAD_CONSISTENCY_FACTOR * effectiveMad * 10) / 10;

    const kept: ThermaShieldNormalizedRecord[] = [];
    for (const rec of candidateRecords) {
      const t = rec.temperatureC as number;
      const dev = Math.abs(t - med);
      if (dev > thresholdC) {
        const rejection: OutlierRejection = {
          source: rec.source,
          model: rec.model,
          temperatureC: t,
          medianTempC: Math.round(med * 10) / 10,
          deviationC: Math.round(dev * 10) / 10,
          thresholdC,
          reason: `Exceeded MAD outlier threshold (${dev.toFixed(1)}°C > ${thresholdC.toFixed(1)}°C from median ${med.toFixed(1)}°C; MAD floor ${MAD_MIN_FLOOR_DEG_C}°C)`,
        };
        outliersRejected.push(rejection);
        console.warn(`[multiSourceFusionEngine] Outlier rejected: ${rec.source} (${t}°C) — ${rejection.reason}`);
      } else {
        kept.push(rec);
      }
    }
    if (kept.length > 0) {
      activeRecords = kept;
    }
  }

  // Extract separate in-situ ground observation if present
  const liveObs = unquarantined.find(
    (r) =>
      (r.availability === 'LIVE' || r.availability === 'DEGRADED') &&
      r.sourceRole === 'OBSERVATION' &&
      typeof r.temperatureC === 'number' &&
      !isNaN(r.temperatureC) &&
      isFinite(r.temperatureC)
  );

  // If no live operational records available, return safe NULL state with 0% confidence
  if (activeRecords.length === 0) {
  return {
    fusedTemperatureC: null,
    fusedHumidityPct: null,
    fusedWindSpeedMs: null,
    fusedSolarRadiationWm2: null,
    fusedPressureHpa: null,
    fusedDewPointC: null,
    climatologicalAnomalyDegC: null,
    groundObservation: null,
    agreementMatrix: {
      spreadTempDegC: 0,
      stdDevTempDegC: 0,
      meanTempC: null,
      medianTempC: null,
      spreadRhPct: 0,
      agreementLevel: 'NO_DATA',
      agreementScorePct: 0,
      confidenceScorePct: 0,
      outliersRejected: [],
        divergenceAlert: {
          isDivergent: false,
          headline: 'No Live Operational Sources Available',
          details: 'Zero verified operational forecast or observation sources are reachable.',
          affectedModels: [],
          recommendedAction: 'Verify API network reachability, tokens, and endpoint status.',
        },
      },
      contributingModels: [],
      sourceComparison: buildSourceComparison(unquarantined, null, []),
      consensusTimestamp: new Date().toISOString(),
      provenanceSummary: 'Zero live operational sources available for consensus computation',
    };
  }

  // Extract temperatures from live operational sources
  const temps = activeRecords.map((r) => r.temperatureC as number);
  const minTemp = Math.min(...temps);
  const maxTemp = Math.max(...temps);
  const spreadTemp = Math.round((maxTemp - minTemp) * 10) / 10;

  // Mean & Std Dev
  const meanTemp = temps.reduce((a, b) => a + b, 0) / temps.length;
  const variance = temps.reduce((sum, t) => sum + Math.pow(t - meanTemp, 2), 0) / temps.length;
  const stdDevTemp = Math.round(Math.sqrt(variance) * 10) / 10;

  // Median
  const sortedTemps = [...temps].sort((a, b) => a - b);
  const mid = Math.floor(sortedTemps.length / 2);
  const medianTemp = sortedTemps.length % 2 === 0
    ? (sortedTemps[mid - 1] + sortedTemps[mid]) / 2
    : sortedTemps[mid];

  // Relative humidity spread
  const rhs = activeRecords
    .map((r) => r.relativeHumidityPercent)
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  const spreadRh = rhs.length > 0 ? Math.max(...rhs) - Math.min(...rhs) : 0;

  // Agreement Classification & Inter-Model Agreement Score (NOT forecast accuracy/probability)
  // Single active model has NO inter-model spread — report SINGLE_SOURCE with null agreement score.
  let agreementLevel: AgreementLevel = 'SINGLE_SOURCE';
  let agreementScorePct: number | null = null;
  let divergenceAlert: InterModelAgreementMatrix['divergenceAlert'];

  if (activeRecords.length >= 2) {
    agreementLevel = 'STRONG_AGREEMENT';
    agreementScorePct = Math.min(95, Math.max(50, 75 + activeRecords.length * 5));

    if (spreadTemp > 3.0) {
      agreementLevel = 'DIVERGENCE_DETECTED';
      agreementScorePct = Math.max(30, Math.round(85 - spreadTemp * 8));
      divergenceAlert = {
        isDivergent: true,
        headline: 'Model Divergence Detected Across Operational Streams',
        details: `Disagreement detected: Models exhibit a ${spreadTemp}°C spread (Min: ${minTemp}°C, Max: ${maxTemp}°C). Inter-model agreement score reduced to ${agreementScorePct}% (agreement is not forecast accuracy). Compare cycle run and valid times before civic escalation.`,
        affectedModels: activeRecords.map((r) => `${r.source}: ${(r.temperatureC as number).toFixed(1)}°C (Run: ${r.run || 'N/A'}, Valid: ${r.validTime || 'N/A'})`),
        recommendedAction: 'Authorities should continue monitoring the upcoming model cycles before issuing irreversible civic escalations.',
      };
    } else if (spreadTemp > 1.5) {
      agreementLevel = 'MODERATE_AGREEMENT';
      agreementScorePct = Math.min(85, agreementScorePct);
    }
  }

  // Dynamic Re-weighting: Normalize weights across active live operational models to exactly 100%.
  // DEGRADED records (partial coverage) are down-weighted and stale validTimes decay gracefully.
  const nowMs = Date.now();
  const rawWeights = activeRecords.map((rec) => {
    const base = BASE_WEIGHTS[rec.source] || 0.15;
    const statusFactor = rec.availability === 'DEGRADED' ? 0.5 : 1.0;
    const recencyFactor = computeRecencyDecayFactor(rec.validTime, nowMs);
    return base * statusFactor * recencyFactor;
  });
  const totalRawWeight = rawWeights.reduce((a, b) => a + b, 0);

  let weightedTempSum = 0;
  let weightedRhSum = 0;
  let totalRhWeight = 0;
  let weightedWsSum = 0;
  let totalWsWeight = 0;
  let weightedSolarSum = 0;
  let totalSolarWeight = 0;
  let weightedPressureSum = 0;
  let totalPressureWeight = 0;

  const contributingModels: ModelContribution[] = [];

  activeRecords.forEach((rec, idx) => {
    const normalizedWeight = totalRawWeight > 0 ? rawWeights[idx] / totalRawWeight : 1 / activeRecords.length;
    const temp = rec.temperatureC as number;

    weightedTempSum += temp * normalizedWeight;

    if (rec.relativeHumidityPercent !== null) {
      weightedRhSum += rec.relativeHumidityPercent * normalizedWeight;
      totalRhWeight += normalizedWeight;
    }
    if (rec.windSpeedMs !== null) {
      weightedWsSum += rec.windSpeedMs * normalizedWeight;
      totalWsWeight += normalizedWeight;
    }
    if (rec.solarRadiationWm2 !== null) {
      weightedSolarSum += rec.solarRadiationWm2 * normalizedWeight;
      totalSolarWeight += normalizedWeight;
    }
    if (rec.surfacePressureHpa !== null) {
      weightedPressureSum += rec.surfacePressureHpa * normalizedWeight;
      totalPressureWeight += normalizedWeight;
    }

    contributingModels.push({
      source: rec.source,
      model: rec.model,
      weight: Math.round(normalizedWeight * 1000) / 1000,
      temperatureC: temp,
      humidityPct: rec.relativeHumidityPercent,
      windSpeedMs: rec.windSpeedMs,
      solarRadiationWm2: rec.solarRadiationWm2,
      status: rec.validationStatus,
    });
  });

  const fusedTemp = Math.round(weightedTempSum * 10) / 10;
  const fusedRh = totalRhWeight > 0 ? Math.round(weightedRhSum / totalRhWeight) : null;
  const fusedWs = totalWsWeight > 0 ? Math.round((weightedWsSum / totalWsWeight) * 10) / 10 : null;
  const fusedSolar = totalSolarWeight > 0 ? Math.round(weightedSolarSum / totalSolarWeight) : null;
  const fusedPressure = totalPressureWeight > 0 ? Math.round((weightedPressureSum / totalPressureWeight) * 10) / 10 : null;

  // Reuse shared Magnus-Tetens helper from unitConverter.ts
  const fusedDewPoint: number | null =
    fusedTemp !== null && fusedRh !== null ? calculateDewPoint(fusedTemp, fusedRh) : null;

  // Do NOT subtract a single T-7d ERA5 daily mean from current-hour fusedTemp as a "climatological anomaly".
  // Climatological departure is only scientifically valid against a genuine multi-year same-period normal
  // (e.g., NASA POWER 20-year monthly normals), which is not part of this raw operational record array.
  const climatologicalAnomalyDegC: number | null = null;

  // Ground Observation Truth & Bias Offset (Obs - Fused NWP)
  // Gate bias strictly on aligned valid time (|Δt| <= 60 min) and spatial proximity (<= 25 km).
  const activeValidTimes = activeRecords
    .map((r) => (r.validTime ? Date.parse(r.validTime) : NaN))
    .filter((ms) => Number.isFinite(ms));
  const consensusValidTimeMs =
    activeValidTimes.length > 0
      ? activeValidTimes.reduce((a, b) => a + b, 0) / activeValidTimes.length
      : null;

  let groundObservation: GroundObservationTruth | null = null;
  if (liveObs && typeof liveObs.temperatureC === 'number') {
    const obsTimeMs = liveObs.validTime ? Date.parse(liveObs.validTime) : NaN;
    const obsDistKm =
      typeof liveObs.spatialDistanceKm === 'number' && Number.isFinite(liveObs.spatialDistanceKm)
        ? liveObs.spatialDistanceKm
        : null;
    const timeDiffMin =
      Number.isFinite(obsTimeMs) && consensusValidTimeMs !== null
        ? Math.round(Math.abs(obsTimeMs - consensusValidTimeMs) / 60_000)
        : null;
    const timeAligned = timeDiffMin !== null && timeDiffMin * 60_000 <= MAX_BIAS_TIME_DIFF_MS;
    const distAligned = obsDistKm !== null && obsDistKm <= MAX_BIAS_DISTANCE_KM;

    let nwpBiasDegC: number | null = null;
    let biasNote: string | null = null;
    if (timeAligned && distAligned) {
      nwpBiasDegC = Math.round((liveObs.temperatureC - fusedTemp) * 10) / 10;
    } else {
      const reasons: string[] = [];
      if (timeDiffMin === null) reasons.push('observation/consensus valid time unavailable');
      else if (!timeAligned) reasons.push(`valid-time gap ${timeDiffMin}m > 60m`);
      if (obsDistKm === null) reasons.push('station distance unknown');
      else if (!distAligned) reasons.push(`station distance ${obsDistKm} km > ${MAX_BIAS_DISTANCE_KM} km`);
      biasNote = `NWP bias withheld (${reasons.join('; ')})`;
    }

    groundObservation = {
      source: liveObs.source,
      temperatureC: liveObs.temperatureC,
      relativeHumidityPercent: liveObs.relativeHumidityPercent,
      windSpeedMs: liveObs.windSpeedMs,
      observedAt: liveObs.validTime,
      nwpBiasDegC,
      biasNote,
    };
  }

  const agreementMatrix: InterModelAgreementMatrix = {
    spreadTempDegC: spreadTemp,
    stdDevTempDegC: stdDevTemp,
    meanTempC: Math.round(meanTemp * 10) / 10,
    medianTempC: Math.round(medianTemp * 10) / 10,
    spreadRhPct: spreadRh,
    agreementLevel,
    agreementScorePct,
    confidenceScorePct: agreementScorePct,
    outliersRejected,
    divergenceAlert,
  };

  const usesOpenMeteoProxy = activeRecords.some((r) => r.source === 'ECMWF IFS' || r.source === 'NOAA GFS' || r.source === 'Open-Meteo');
  const proxyNote = usesOpenMeteoProxy ? ' [transport: Open-Meteo proxy gateway]' : '';

  return {
    fusedTemperatureC: fusedTemp,
    fusedHumidityPct: fusedRh,
    fusedWindSpeedMs: fusedWs,
    fusedSolarRadiationWm2: fusedSolar,
    fusedPressureHpa: fusedPressure,
    fusedDewPointC: fusedDewPoint,
    climatologicalAnomalyDegC,
    groundObservation,
    agreementMatrix,
    contributingModels,
    sourceComparison: buildSourceComparison(unquarantined, fusedTemp, activeRecords),
    consensusTimestamp: new Date().toISOString(),
    provenanceSummary: `Fused consensus across ${activeRecords.length} live operational source(s) (${activeRecords.map((r) => r.source).join(', ')})${proxyNote}`,
  };
}
