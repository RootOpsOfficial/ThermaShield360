import {
  DisasterAffectedArea,
  DisasterRegionalSummary,
  RegionalJurisdiction,
} from '../types/disaster.js';

/**
 * Data-integrity boundary for the Disaster Management workspace.
 *
 * The static registries (disasterData.ts, allIndiaDisasterService.ts) were authored as a demonstration scenario:
 * they contain hard-coded temperatures, WBGT values, hospitalization surges, protection shortfalls, response teams,
 * alerts and "IMD" attributions that are NOT measurements. Nothing in this app may present those as live data.
 *
 * This sanitizer keeps ONLY identity/geography facts from the registry (names, districts, zones, coordinates,
 * jurisdiction centres) and strips every invented metric to `null` / empty. Live values are then hydrated from
 * the backend (/api/disaster/area-weather), and sections with no validated feed render as "Not available".
 */

export function sanitizeArea(a: DisasterAffectedArea): DisasterAffectedArea {
  return {
    ...a,
    heatRisk: null,
    temperatureC: null,
    wbgtC: null,
    heatIndexC: null,
    liveDataTime: null,
    trend: null,
    forecastConfidence: null,
    healthImpact: null,
    protectionShortfall: null,
    currentResponse: null,
    coordinationRequired: null,
  };
}

export function sanitizeSummary(s: DisasterRegionalSummary, monitoredAreas: number): DisasterRegionalSummary {
  return {
    ...s,
    assignedGeography: stripPopulationClaim(s.assignedGeography),
    lastUpdated: 'Awaiting live data',
    dataStatus: 'UNAVAILABLE',
    regionalHeatStatus: {
      currentPeakTempC: null,
      highestIndexC: null,
      tier: null,
      severity: null,
      trend: null,
      diurnalWindow: null,
    },
    highRiskAreas: {
      totalMonitored: monitoredAreas,
      criticalCount: null,
      highCount: null,
      developingCount: null,
      primaryHotspot: null,
    },
    healthImpact: null,
    protectionShortfall: null,
    forecastConfidence: null,
    currentEscalation: null,
    responseStatusCompact: null,
  };
}

function stripPopulationClaim(text: string | null | undefined): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\s*•\s*[\d.,]+\s*[MK]?\s*Monitored Population/i, '').trim();
}

export function sanitizeJurisdiction(j: RegionalJurisdiction): RegionalJurisdiction {
  return {
    ...j,
    weatherSource: 'Open-Meteo model analysis (live); WBGT and heat index calculated by ThermaShield 360',
    assignedGeography: stripPopulationClaim(j.assignedGeography),
    summary: sanitizeSummary(j.summary, j.areas.length),
    areas: j.areas.map(sanitizeArea),
    alerts: [],
    responseTasks: [],
    coordinationStatus: null,
    currentResponseStage: null,
  };
}
