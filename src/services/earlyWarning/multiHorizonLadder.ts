import { FusedConsensusMeteorology } from '../fusion/multiSourceFusionEngine.js';
import { calculateWBGT, calculateUTCI, categorizeThermalStress } from '../../server/thermalEngine.js';

export interface HorizonDeterministicData {
  tempForecastC: number | null;
  relativeHumidityPct: number | null;
  windSpeedMs: number | null;
  solarRadiationWm2: number | null;
  dewPointC: number | null;
  heatRiskCategory: 'LOW' | 'MODERATE' | 'HIGH' | 'EXTREME' | 'NOT_AVAILABLE';
  ensembleProbabilityPct: number | null;
  spreadDegC: number | null;
}

export interface HorizonMediumRangeData {
  eventProbabilityPct: number;      // Extreme heat event probability (Tmax >= 40°C)
  exceedanceProbabilityPct: number; // Backward compatibility alias
  confidencePct: number;            // Model confidence / skill
  forecastSpreadDegC: number;
  temperatureTrend: 'RISING' | 'STABLE' | 'COOLING';
  confidenceScore: number;
  sourceSpread: string;
}

export interface HorizonSubSeasonalData {
  weeklyAnomalyTendencyDegC: number; // e.g. +2.4°C above 30-year normal
  aboveNormalProbabilityPct: number; // e.g. 68%
  modelSkillScore: string;           // 'Moderate (MJO Active)'
  regionalSignal: string;            // 'Subsidence over Deccan Plateau'
  scientificDisclaimer: string;      // Explains weekly anomaly vs false point prediction
}

export interface HorizonSeasonalData {
  targetMonths: string;              // e.g. 'October – December 2026'
  aboveNormalProbabilityPct: number; // 62%
  nearNormalProbabilityPct: number;  // 28%
  belowNormalProbabilityPct: number; // 10%
  sourceSystem: string;              // 'Copernicus C3S Multi-System / IRI Columbia'
  issueDate: string;                 // 'September 2026'
  skillContext: string;
}

export interface HorizonClimateSignalsData {
  derivedSignalName: string;         // 'ThermaShield-Derived Probabilistic Climate Signal'
  ensoIndexNino34AnomalyDegC: number;// +0.4°C (ENSO-Neutral)
  iodDipoleModeIndexDegC: number;    // +0.12°C (Neutral IOD)
  sstAnomalyStatus: string;          // 'Near-normal equatorial Indian Ocean SST'
  historicalAnalogRiskPct: number;   // 44%
  uncertaintyDescriptor: string;     // 'High uncertainty; teleconnection envelope only'
}

export interface HorizonLadderItem {
  id: 'horizon_a' | 'horizon_b' | 'horizon_c' | 'horizon_d' | 'horizon_e' | 'horizon_f';
  title: string;
  leadTimeLabel: string;
  scientificNature: string;
  primarySources: string[];
  /** Real signal-quality figure (multi-source agreement) where one exists; null when no validated metric exists. */
  confidencePct: number | null;
  confidenceDescriptor: string;
  /** false when no validated data source for this horizon is integrated. */
  available: boolean;
  unavailableReason?: string;
  displayMode: 'deterministic_hourly' | 'ensemble_spread' | 'subseasonal_anomaly' | 'seasonal_tercile' | 'climate_indicators';
  data:
    | HorizonDeterministicData
    | HorizonMediumRangeData
    | HorizonSubSeasonalData
    | HorizonSeasonalData
    | HorizonClimateSignalsData
    | null;
}

export interface MultiHorizonLadderReport {
  generatedAt: string;
  location: string;
  coordinates: { lat: number; lng: number };
  horizons: HorizonLadderItem[];
  /** IMD special layer: populated via separate `/api/imd/*` gateway endpoints (not fused into Horizons B–E). */
  imdSpecialLayer: {
    status: 'NOT_AVAILABLE';
    warningColor: null;
    bulletinSummary: string;
    ensoStatement: string | null;
  };
}

export function generateMultiHorizonLadder(
  location: string,
  lat: number,
  lng: number,
  fusedConsensus?: FusedConsensusMeteorology
): MultiHorizonLadderReport {
  const currentTemp = fusedConsensus?.fusedTemperatureC ?? null;
  const currentRh = fusedConsensus?.fusedHumidityPct ?? null;
  const currentWs = fusedConsensus?.fusedWindSpeedMs ?? null;
  const currentSolar = fusedConsensus?.fusedSolarRadiationWm2 ?? null;
  const currentDp = fusedConsensus?.fusedDewPointC ?? null;
  const spread = fusedConsensus?.agreementMatrix.spreadTempDegC ?? 0;
  const confidenceA = fusedConsensus?.agreementMatrix.agreementScorePct ?? fusedConsensus?.agreementMatrix.confidenceScorePct ?? 0;

  // Category from the shared thermal engine (WBGT/UTCI thresholds), not from a flat air-temperature cut-off.
  let heatRisk: 'LOW' | 'MODERATE' | 'HIGH' | 'EXTREME' | 'NOT_AVAILABLE' = 'NOT_AVAILABLE';
  if (currentTemp !== null && currentRh !== null && currentWs !== null && currentSolar !== null) {
    const wbgt = calculateWBGT(currentTemp, currentRh, currentSolar, Math.max(0.6, currentWs));
    const utci = calculateUTCI(currentTemp, currentRh, Math.max(0.6, currentWs), currentSolar);
    const cat = categorizeThermalStress(wbgt, utci, currentTemp);
    heatRisk =
      cat === 'Extreme' ? 'EXTREME'
      : cat === 'High' ? 'HIGH'
      : cat === 'Moderate' ? 'MODERATE'
      : cat === 'Low' ? 'LOW'
      : 'NOT_AVAILABLE';
  }

  // Horizon A uses real fused model values. Horizons B-E previously displayed invented probabilities, spreads,
  // skill scores, ENSO/IOD indices and source attributions (C3S/IRI/ECMWF members) that were never retrieved.
  // They are now explicitly unavailable until a real source is integrated.
  const unavailable = (
    id: HorizonLadderItem['id'],
    title: string,
    leadTimeLabel: string,
    displayMode: HorizonLadderItem['displayMode'],
    reason: string
  ): HorizonLadderItem => ({
    id,
    title,
    leadTimeLabel,
    scientificNature: 'Not integrated',
    primarySources: [],
    confidencePct: null,
    confidenceDescriptor: 'NOT AVAILABLE — no validated source',
    available: false,
    unavailableReason: reason,
    displayMode,
    data: null,
  });

  const horizons: HorizonLadderItem[] = [
    {
      id: 'horizon_a',
      title: 'Horizon A: Operational NWP',
      leadTimeLabel: 'NOW (HOURLY MODEL ANALYSIS)',
      scientificNature: 'Multi-source fused model analysis (see Fusion tab for the sources that actually responded)',
      primarySources: fusedConsensus?.agreementMatrix ? ['Fused from sources that returned validated data'] : [],
      confidencePct: confidenceA > 0 ? confidenceA : null,
      confidenceDescriptor:
        confidenceA > 0
          ? `Inter-source agreement ${confidenceA}% (multi-source spread ±${spread}°C). This measures agreement between sources, not forecast skill.`
          : 'NOT AVAILABLE — no multi-source agreement could be computed',
      available: currentTemp !== null,
      unavailableReason: currentTemp === null ? 'No provider returned validated data' : undefined,
      displayMode: 'deterministic_hourly',
      data: {
        tempForecastC: currentTemp,
        relativeHumidityPct: currentRh,
        windSpeedMs: currentWs,
        solarRadiationWm2: currentSolar,
        dewPointC: currentDp,
        heatRiskCategory: heatRisk,
        ensembleProbabilityPct: null,
        spreadDegC: confidenceA > 0 ? spread : null,
      } as HorizonDeterministicData,
    },
    unavailable('horizon_b', 'Horizon B: Medium-Range Ensembles', '6–14 DAYS', 'ensemble_spread',
      'A 6–14 day Tmax ensemble is not implemented. The GEFS client samples a single hour, which cannot support a medium-range exceedance probability.'),
    unavailable('horizon_c', 'Horizon C: Sub-Seasonal Outlook', '15–46 DAYS (S2S)', 'subseasonal_anomaly',
      'No ECMWF/NOAA sub-seasonal product is integrated.'),
    unavailable('horizon_d', 'Horizon D: Seasonal Early Warning', '1–6 MONTHS', 'seasonal_tercile',
      'No Copernicus C3S or IRI seasonal product is integrated.'),
    unavailable('horizon_e', 'Horizon E: Climate Signals', '6–12 MONTHS', 'climate_indicators',
      'No ENSO/IOD index feed is integrated.'),
  ];

  return {
    generatedAt: new Date().toISOString(),
    location,
    coordinates: { lat, lng },
    horizons,
    imdSpecialLayer: {
      status: 'NOT_AVAILABLE',
      warningColor: null,
      bulletinSummary: 'Query /api/imd/nowcast or /api/alerts/official-sachet for official warnings (not implied by this NWP ladder).',
      ensoStatement: null,
    },
  };
}
