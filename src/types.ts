export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Extreme' | 'UNKNOWN';
export type DataSourceLabel = 'LIVE' | 'MODELLED' | 'ESTIMATED' | 'CURATED' | 'STALE';
export type FacilityStatus = 'Available' | 'Limited' | 'Unavailable';

export interface WardInfo {
  id: string;
  name: string;
  zone: string;
  city?: string;
  state?: string;
  regionType?: 'Maharashtra' | 'National' | 'Local';
  center: [number, number];
  bounds: [number, number][];
  /**
   * Ward profile attributes. They exist only for locations inside a curated ward dataset (profileAvailable = true).
   * For any other location they are null: they are never filled with guessed or borrowed values.
   */
  population: number | null;
  vulnerableCount: number | null;
  treeCanopyPct: number | null;
  builtDensityPct: number | null;
  vulnerabilityIndex: number | null;
  uhiOffsetDegC: number | null;
  highRiskAreas: string[];
  lowRiskAreas: string[];
  /** true only when population/vulnerability/UHI come from the curated ward dataset */
  profileAvailable?: boolean;
}

export interface WeatherCurrent {
  temp: number;
  feelsLike: number | null;
  humidity: number;
  windSpeed: number;
  windDirection: number | null;
  solarIrradiance: number;
  uvIndex: number | null;
  pressure: number | null;
  weatherCode: number | null;
  weatherDescription: string | null;
  source: DataSourceLabel;
  /** Time of the data itself (observation / model-analysis valid time), ISO 8601 UTC. Not the retrieval time. */
  lastUpdated: string;
  observedAt?: string;
  retrievedAt?: string;
  provider?: string;
  dataType?: 'MODEL_ANALYSIS';
  status?: 'VERIFIED' | 'PARTIAL' | 'STALE' | 'FAILED' | 'NOT AVAILABLE';
  utcOffsetSeconds?: number;
}

export interface WeatherHourly {
  time: string;
  hour: number;
  temp: number;
  feelsLike: number | null;
  humidity: number;
  windSpeed: number;
  solarRadiation: number;
  wbgt: number | null;
  utci: number | null;
  heatIndex: number | null;
  riskLevel: RiskLevel;
}

export interface WeatherDailyForecast {
  date: string;
  dayName: string;
  tempMax: number;
  tempMin: number;
  feelsLikeMax: number | null;
  humidityAvg: number;
  solarRadiationMax: number;
  riskLevel: RiskLevel;
  heatwaveStatus: 'None' | 'Heatwave' | 'Severe Heatwave' | 'Indeterminate';
  peakPeriod: string;
  summary: string;
  /** Derived from the hourly series at the thermally worst hour of the day (additive) */
  wbgtMax?: number;
  utciMax?: number;
  peakHour?: number;
  humidityAtPeak?: number;
  windAtPeakMs?: number;
  normalTmaxC?: number | null;
  departureC?: number | null;
  heatwaveBasis?: string;
}

export interface ThermalCurrent {
  overallLevel: RiskLevel;
  wbgt: number;
  utci: number | null;
  heatIndex: number;
  ambientTemp: number;
  humidity: number;
  windSpeed: number;
  solarRadiation: number;
  citizenExplanation: string;
  whatDoesThisMean: string[];
  peakPeriod: string;
  source: DataSourceLabel;
}

export interface RiskCurrent {
  overallRiskLevel: RiskLevel;
  riskScore: number;
  heatwaveStatus: string;
  peakPeriod: string;
  humanExplanation: string;
  source: DataSourceLabel;
  ward: string;
  zone: string;
  thermalStressLevel: RiskLevel;
  vulnerabilityScore: number;
  exposureScore: number;
  riskDrivers: {
    name: string;
    percentage: number;
    description: string;
    impact: 'High' | 'Medium' | 'Low';
  }[];
  trend: 'Rising' | 'Peak' | 'Easing' | 'Stable';
  safetyAdvice: string[];
}

export type HeatwavePredictionStatus = 'COMING' | 'LIKELY' | 'POSSIBLE' | 'UNLIKELY' | 'NO_HEATWAVE';

/**
 * Scientific nature of the data behind a horizon. Drives the honesty labelling in the UI:
 * a long-lead "climatological" horizon is never presented as a day-specific forecast.
 */
export type EvidenceBasis =
  | 'OPERATIONAL_FORECAST'   // real NWP forecast (ECMWF IFS / NOAA GFS / Open-Meteo)
  | 'ENSEMBLE'               // real probabilistic ensemble (NOAA GEFS members)
  | 'CLIMATOLOGICAL'         // real 20-year monthly climatology (NASA POWER / ERA5)
  | 'UNAVAILABLE';           // no verified feed available — reported honestly as NULL

export interface ModelConfidenceData {
  modelName: string;                 // 'ECMWF IFS' | 'NOAA GFS' | 'NOAA GEFS' | 'Open-Meteo' | 'ERA5' | 'NASA POWER' | 'IMD'
  fullName: string;
  /** Data semantics label: OBSERVED / FORECAST / ENSEMBLE / REANALYSIS / NOT_AVAILABLE */
  dataType: string;
  /** Provider availability for this location (LIVE / DEGRADED / NOT_AVAILABLE / AUTH_ERROR …) */
  availability: string;
  confidencePct: number | null;      // NULL when the source is unavailable or not probabilistic
  prediction: string;
  anomalyDegC: number | null;        // NULL when no real baseline comparison exists
  agreement: boolean;
  notes: string;
  /** Real observed/forecast value this evidence row is based on (for auditability) */
  observedValueC?: number | null;
  retrievedAt?: string | null;
}

export interface UnifiedHeatwaveVerdict {
  isHeatwaveComing: boolean;
  verdict: 'HEATWAVE IS COMING' | 'NO HEATWAVE COMING' | 'SEASONAL_WARM_CLIMATOLOGY';
  /** Inter-model agreement (%) when real; null = no validated confidence (never 0) */
  unifiedConfidencePct: number | null;
  confidenceGrade: 'Very High' | 'High' | 'Moderate' | 'Low' | null;
  nextArrivalWindow: string;
  expectedDuration: string;
  threatLevel: 'Extreme' | 'High' | 'Moderate' | 'Low';
  methodology: string;
  evidenceBasis: EvidenceBasis;
  confidenceBasis: string;
  contributingModels: {
    name: string;
    confidence: number | null;
    weightPct: number;
    contributionScore: number;
    availability?: string;
    dataType?: string;
  }[];
  primaryGuidance: string;
  disclaimer?: string;
}

export interface EarlyWarningHorizon {
  id: string;
  timeRangeLabel:
    | '1 Day to 30 Days'
    | '1 to 30 Days'
    | '1 to 3 Months'
    | '1 to 2 Month'
    | '3 to 5 Months'
    | '2 to 5 Month'
    | '5 to 8 Months'
    | '5 to 8 Month'
    | '8 to 12 Months'
    | '8 to 12 Month'
    | '8 to 13 Months'
    | string;
  timeRangeTitle: string;
  targetWindow: string;
  isHeatwaveComing: boolean;
  heatwaveStatus: HeatwavePredictionStatus;
  verdict: 'HEATWAVE IS COMING' | 'NO HEATWAVE COMING' | 'SEASONAL_WARM_CLIMATOLOGY';
  statusHeadline: string;
  unifiedConfidencePct: number | null;
  consensusConfidencePct: number | null;
  expectedOnsetDates: string;
  expectedDuration: string;
  severityLevel: 'Extreme' | 'High' | 'Moderate' | 'Low';
  /** Real, per-source evidence backing this horizon (no fabricated entries) */
  models: ModelConfidenceData[];
  climateDrivers: string[];
  citizenGuidance: {
    title: string;
    actionItems: string[];
    prepStage: string;
  };
  /** Scientific nature of the evidence for this horizon */
  evidenceBasis: EvidenceBasis;
  /** Plain-language explanation of how the confidence number was derived */
  confidenceBasis: string;
  /** How many real forecast days actually back this horizon (0 for climatological horizons) */
  liveForecastDays: number;
  disclaimer?: string;
}

export interface EnsembleOutlookDay {
  date: string;
  leadDays: number;
  memberCount: number;
  meanTmaxC: number;
  spreadC: number | null;
  p10TmaxC: number;
  p90TmaxC: number;
  /** Share of ensemble members meeting IMD numeric heat-wave criteria; null if no climate normal */
  heatwaveProbabilityPct: number | null;
  severeHeatwaveProbabilityPct: number | null;
  basis: string;
}

export interface LongRangeDataBasis {
  /** Real operational forecast source actually used for the near-term horizon */
  operationalForecastSource: string;
  /** Verified forecast lead time available (days) */
  operationalForecastDays: number;
  /** Every provider that returned data for this location */
  consensusSources: string[];
  /** Real inter-model agreement score across the contributing NWP cores (%) */
  operationalAgreementPct: number | null;
  /** Real ensemble spread from the NOAA GEFS member set (°C) */
  ensembleSpreadDegC: number | null;
  /** Real GEFS member exceedance probability for the heatwave threshold (%) */
  ensembleExceedancePct: number | null;
  ensembleAvailable: boolean;
  /** GFS 0.5° ensemble daily-Tmax outlook (up to 14 days); empty when unavailable */
  ensembleOutlook?: EnsembleOutlookDay[];
  climatologyAvailable: boolean;
  climatologySource: string;
  climatologyReferencePeriod: string;
  /** Providers that are genuinely unavailable for this location (never fabricated) */
  unavailableSources: string[];
  lastUpdated: string;
}

export interface LongRangeEarlyWarningReport {
  generatedAt: string;
  location: string;
  coordinates: { lat: number; lng: number };
  unifiedVerdict: UnifiedHeatwaveVerdict; // The single combined output
  overallNextHeatwaveArrival: string;
  overallThreatLevel: 'Extreme' | 'High' | 'Moderate' | 'Low';
  overallConsensusStatus: string;
  modelsCompared: string[];
  horizons: EarlyWarningHorizon[];
  dataBasis: LongRangeDataBasis;
  /** Real 20-year monthly normals for this grid cell (for transparency in the UI) */
  climatology: {
    available: boolean;
    source: string;
    referencePeriod: string;
    monthlyNormals: { monthKey: string; monthLabel: string; normalMaxTempC: number | null; normalRhPct: number | null }[];
    annualPeakMonth: string | null;
    annualPeakNormalMaxC: number | null;
    heatProneMonthLabels: string[];
  };
}

export interface ProtectionPoint {
  id: string;
  name: string;
  type: 'water' | 'cooling' | 'shade' | 'healthcare';
  categoryLabel: string;
  lat: number;
  lng: number;
  distanceKm?: number;
  walkingTimeMins?: number;
  address: string;
  wardId: string;
  zone: string;
  status: FacilityStatus;
  capacity: number;
  currentOccupancy: number;
  availableCapacity: number;
  amenities: string[];
  contact?: string;
  operatingHours: string;
  isEmergencyReady?: boolean;
  dataSource?: string;
  lastUpdated?: string;
}

export interface ProtectionSummary {
  wardName: string;
  zoneName: string;
  totalFacilities: number;
  waterPointsCount: number;
  coolingCentresCount: number;
  shadeAreasCount: number;
  healthcareCount: number;
  expectedPeopleRequiringProtection: number;
  availableCapacity: number;
  protectionDemand: number;
  protectionGap: number;
  capacityFulfillmentPct: number;
  overallStatus: FacilityStatus;
  dataSource: DataSourceLabel;
}

export interface HealthcareFacility {
  id: string;
  name: string;
  type: 'Hospital' | 'Emergency Care' | 'Urban Clinic' | 'Heat Health Centre' | 'Clinic' | 'Doctor';
  lat: number;
  lng: number;
  distanceKm: number;
  travelTimeMins: number;
  travelMode: 'Walking' | 'Driving' | 'Ambulance';
  address: string;
  wardId: string;
  phone?: string;
  website?: string;
  isOpen24x7?: boolean;
  status: FacilityStatus;
  emergencyIndicator: boolean;
  emergencyAvailability?: string;
  heatStrokeBedsAvailable?: number;
  totalHeatBeds?: number;
  directionsUrl?: string;
  dataSource: DataSourceLabel | string;
  source?: 'LIVE/EXTERNAL DATA' | 'CURATED/ESTIMATED' | string;
  sourceDetail?: string;
  lastUpdated?: string;
  osmId?: number | string;
}

export interface HealthcareRouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number];
  };
}

export interface HealthcareRouteResponse {
  routeGeometry: {
    type: 'LineString';
    coordinates: [number, number][]; // [lon, lat]
  };
  distanceKm: number;
  distanceMeters: number;
  durationMins: number;
  durationSeconds: number;
  summary: string;
  steps: HealthcareRouteStep[];
  source: 'OSRM' | 'LOCAL_ROUTING_FALLBACK';
}

export interface RouteWaypoint {
  lat: number;
  lng: number;
  coords?: [number, number];
  instruction: string;
  distanceMeters: number;
  durationSeconds?: number;
  thermalExposure: RiskLevel;
  heatRiskScore?: number;
  shadeCoveragePct: number;
  solarExposure?: 'Low' | 'Moderate' | 'High' | 'Extreme';
  riskColor?: string;
  isHighRiskSegment?: boolean;
  nearbyProtection?: {
    id?: string;
    name: string;
    type: 'water' | 'cooling' | 'shade' | 'healthcare' | 'park';
    distanceMeters?: number;
  };
}

export interface RouteProtectionSummary {
  waterCount: number;
  coolingCount: number;
  shadeCount: number;
  parkCount: number;
  healthcareCount: number;
  highRiskSegmentCount: number;
  averageCanopyPct: number;
  perceivedTempDeltaDegC: number;
  nearestProtectionMeters: number;
}

export interface DepartureAdvice {
  bestTimeToLeave?: string;
  peakHeatPeriod?: string;
  routeRisk?: RiskLevel;
  advice?: string;
  tempSavingEstimate?: string;
  optimalDepartureWindow?: string;
  currentUrgency?: string;
  peakHeatWindow?: string;
  hourlyThermalProjection?: {
    time: string;
    wbgt: number;
    risk: string;
  }[];
  hydrationsRecommendationMlPerHour?: number;
}

export interface RouteResourcePoint {
  id: string;
  name: string;
  type: 'water' | 'cooling' | 'shade' | 'healthcare' | 'park';
  lat: number;
  lng: number;
  distanceKm?: number;
  address?: string;
  amenities?: string[];
  status?: string;
}

export interface SafeRouteOption {
  id: string;
  name: string; // 'FASTEST ROUTE' | 'SAFE & FAST (SUM ALGORITHM)' | 'THERMAL-SAFE ROUTE'
  routeType: 'fastest' | 'balanced' | 'safe';
  tagline: string;
  distanceKm: number;
  timeMins: number;
  durationSeconds?: number;
  heatExposureLevel: RiskLevel;
  heatExposureScore?: number;
  heatDoseWbgtMin?: number;
  ambientWbgtC?: number;
  treeCanopyPct?: number;
  perceivedTempDeltaDegC?: number;
  greenCoverCount?: number | null;
  greenCoverSource?: 'OpenStreetMap Overpass' | 'Google Places' | 'UNAVAILABLE';
  isCoolerReference?: boolean;
  warnings?: string[];
  protectionPointsCount?: {
    water: number;
    cooling: number;
    shade: number;
    healthcare: number;
    parks?: number;
    greenCover?: number | null;
  };
  protectionSummary?: RouteProtectionSummary;
  pathCoordinates: [number, number][];
  waypoints: RouteWaypoint[];
  recalculatedDueToRisk?: boolean;
  rerouteExplanation?: string;
  dataSource?: 'LIVE' | 'MODELLED' | 'CURATED';
  sumAlgorithm?: {
    algorithmName: string;
    formula: string;
    sumScore: number;
    speedScore: number;
    safetyScore: number;
    timePenaltyPct: number;
    heatReductionPct: number;
    optimalChoice: boolean;
  };
}

export interface RouteApiResponse {
  origin: { lat: number; lng: number; label: string };
  destination: { lat: number; lng: number; label: string };
  currentThermalStress: RiskLevel;
  weather?: {
    temp: number;
    humidity: number;
    solarIrradiance: number;
    wbgt: number;
    utci: number;
  };
  departureAdvice?: DepartureAdvice;
  routes: SafeRouteOption[];
  nearbyResources?: RouteResourcePoint[];
  assessment?: {
    routeSource: string;
    protectionSource: string;
    greenCoverSource?: string;
    protectionRadiusMeters: number;
    canopyData: string;
    routeHeatScoring: string;
    municipalCoolingNotice?: string;
    note: string;
  };
}

export interface AdaptiveRecommendation {
  id: string;
  priority: 'Immediate' | 'Important' | 'Advisory';
  what: string;
  where: string;
  when: string;
  why: string;
  category: 'Outdoor Activity' | 'Cooling Centre' | 'Hydration' | 'Shaded Route' | 'High-Risk Avoidance' | 'Vulnerable Care';
  actionButtonText?: string;
  actionRoute?: string;
}

export interface CitizenHeatRiskResponse {
  location: {
    lat: number;
    lng: number;
    name: string;
    city: string;
    state: string;
  };
  city: string;
  zone: string;
  ward: WardInfo;
  riskScore: number;
  riskLevel: RiskLevel;
  currentStatus: string;
  hourlyRisk: Array<{
    timeLabel: string;
    hour: number;
    riskScore: number;
    riskLevel: RiskLevel;
    isCurrent: boolean;
    isPeak: boolean;
    isLowest: boolean;
    trend: 'increasing' | 'decreasing' | 'peak' | 'steady' | 'lowest';
    note?: string;
  }>;
  peakRiskPeriod: string | null;
  lowestRiskPeriod: string | null;
  riskIncreasingTime: string | null;
  riskDecreasingTime: string | null;
  riskDrivers: Array<{
    name: string;
    category: string;
    percentage: number;
    impact: 'Low' | 'Moderate' | 'High' | 'Critical';
    description: string;
  }>;
  nearbyWardRisk: Array<{
    id: string;
    name: string;
    zone: string;
    center: [number, number];
    bounds?: [number, number][];
    riskScore: number;
    riskLevel: RiskLevel;
    currentStatus: string;
    isCurrentWard: boolean;
    builtDensityPct?: number | null;
    treeCanopyPct?: number | null;
    uhiOffsetDegC?: number | null;
  }>;
  riskExplanation: string;
  dataStatus: DataSourceLabel;
  confidence: string;
  lastUpdated: string;
  personalImpact?: PersonalHeatImpact;
}

export type ActivityType =
  | 'Office / Desk Work'
  | 'College / Student'
  | 'Outdoor Construction'
  | 'Street Vendor'
  | 'Delivery / Rider'
  | 'Traffic / Police Duty'
  | 'Municipal Field Work'
  | 'Agriculture'
  | 'Walking / Commuting'
  | 'Driving'
  | 'Shop / Market Work'
  | 'General Outdoor Activity'
  | 'General Indoor Activity';

export interface PersonalHeatImpactInput {
  currentTemp?: number;
  humidity?: number;
  windSpeedKmH?: number;
  solarRadiation?: number;
  uvIndex?: number;
  wbgt?: number;
  utci?: number;
  heatIndex?: number;
  ward?: WardInfo;
  activityType?: ActivityType | string;
  outdoorExposure?: boolean;
  exposureDuration?: string;
  ageGroup?: string;
  hasHealthCondition?: boolean;
  isOutdoorWorker?: boolean;
  nearbyCoolingCount?: number;
  nearbyWaterCount?: number;
  nearbyShadeCount?: number;
  destinationContext?: {
    name: string;
    temp: number;
    humidity: number;
    windSpeedKmH: number;
    solarRadiation: number;
    wbgt?: number;
    utci?: number;
    ward?: WardInfo;
    nearbyCoolingCount?: number;
    nearbyWaterCount?: number;
  };
}

export interface PersonalHeatImpact {
  riskLevel: 'Low' | 'Moderate' | 'High' | 'Extreme' | 'Critical' | 'UNKNOWN';
  headline: string;
  meaningForUser: string;
  thermalStress: {
    wbgt: number | null;
    utci: number | null;
    heatIndex: number | null;
    category: string;
  };
  environmentalFactors: {
    temperature: number;
    humidity: number;
    windSpeed: number;
    solarRadiation: number;
    shadeAvailability: number | null;
    coolingAvailability: number | null;
  };
  activity: {
    type: string;
    outdoorExposure: boolean;
    exposureIntensity: 'Low' | 'Moderate' | 'High' | 'Severe';
    duration: string;
  };
  effects: string[];
  warnings: string[];
  recommendations: string[];
  peakRiskPeriod: string;
  protectionFactors: string[];
  riskReasons: string[];
  destinationComparison?: {
    destinationName: string;
    destinationRiskLevel: 'Low' | 'Moderate' | 'High' | 'Extreme' | 'Critical' | 'UNKNOWN';
    differenceSummary: string;
    isHigherRisk: boolean;
    factors: string[];
    recommendations: string[];
  };
  dataStatus: 'LIVE' | 'MODELLED' | 'DEMO' | 'STALE' | 'UNAVAILABLE';
}

export interface LocalRiskMapAreaFeature {
  type: 'Feature';
  id: string;
  properties: {
    area_id: string;
    area_name: string;
    zone: string;
    risk_score: number;
    risk_level: RiskLevel;
    current_status: string;
    last_updated: string;
    data_status: DataSourceLabel;
    temperature: number;
    humidity: number;
    wind_speed: number;
    solar_irradiance: number;
    uhi_offset: number | null;
    built_density_pct: number | null;
    tree_canopy_pct: number | null;
    profile_available?: boolean;
    is_current_area: boolean;
    center: [number, number];
  };
  geometry: {
    type: 'Polygon';
    coordinates: number[][][];
  };
}

export interface LocalRiskMapResponse {
  type: 'FeatureCollection';
  features: LocalRiskMapAreaFeature[];
  current_location: {
    lat: number;
    lon: number;
    city: string;
    zone: string;
    ward: string;
    risk_score: number;
    risk_level: RiskLevel;
    current_status: string;
    last_updated: string;
    data_status: DataSourceLabel;
  };
}

export type AlertSeverity =
  | 'Normal'
  | 'Developing / Awareness'
  | 'High / Prepare'
  | 'Harmful / Heat Alert'
  | 'Critical / Immediate Action';

export type CitizenAlertType =
  | 'Heatwave Alert'
  | 'High Heat-Risk Alert'
  | 'Critical Heat Warning'
  | 'Location-Specific Alert'
  | string;

export interface CitizenAlert {
  id: string;
  type: CitizenAlertType;
  title: string;
  shortMessage: string;
  whatIsHappening: string;
  where: string;
  when: string;
  why: string;
  whatToDoNext: string[];
  severity: AlertSeverity;
  riskLevel: RiskLevel;
  issuedAt: string;
  isRead: boolean;
  urgent: boolean;
  recommendedAction: string;
  dataSource: string;
  status: 'Active' | 'Active - Urgent' | 'Escalating' | 'Resolved' | 'Expired' | 'De-escalated' | 'Watching';
  confidence?: number;
  dataTag: 'LIVE' | 'MODELLED' | 'ESTIMATED' | 'CURATED' | 'STALE';
  expectedStart?: string;
  expectedEnd?: string;
  peakPeriod?: string;
  expectedDuration?: string;
  targetFeature?: 'risk' | 'future' | 'protection' | 'route';
  locationDetails?: {
    ward: string;
    zone: string;
    city: string;
    distanceRelevance?: string;
  };
}

export interface AlertHistoryItem {
  id: string;
  title: string;
  dateTime: string;
  location: string;
  severity: AlertSeverity;
  shortReason: string;
  status: 'Resolved' | 'Expired' | 'De-escalated' | 'Archived';
  dataSource?: string;
  riskLevel?: RiskLevel;
}

export interface CitizenMyRiskData {
  location: {
    lat: number;
    lng: number;
    name: string;
    city: string;
    state: string;
    country: string;
  };
  city: string;
  zone: string;
  ward: WardInfo;
  currentRisk: string;
  riskLevel: RiskLevel;
  riskScore: number;
  temperature: number;
  feelsLike: number | null;
  humidity: number;
  wind: number;
  solarRadiation: number;
  uvIndex: number | null;
  wbgt: number;
  utci: number | null;
  heatIndex: number;
  thermalStress: {
    level: RiskLevel;
    wbgt: number;
    utci: number;
    heatIndex: number;
    explanation: string;
    points: string[];
  };
  vulnerability: {
    score: number | null;
    level: string | null;
    builtDensityPct: number | null;
    treeCanopyPct: number | null;
    vulnerablePopulation: number | null;
    uhiOffsetDegC: number | null;
    /** false when no curated ward profile exists for the location */
    profileAvailable?: boolean;
    explanation: string;
    factors: Array<{
      factor: string;
      value: string;
      impact: 'High' | 'Medium' | 'Low';
      description: string;
    }>;
  };
  exposure: {
    score: number;
    level: string;
    peakHours: string | null;
    solarIrradiance: number;
    daytimeWindow: string | null;
    explanation: string;
  };
  riskDrivers: Array<{
    name: string;
    value: string;
    percentage: number;
    description: string;
    impact: 'High' | 'Medium' | 'Low';
  }>;
  hourlyRisk: Array<{
    hour: number;
    timeLabel: string;
    temp: number;
    wbgt: number;
    utci: number;
    heatIndex: number;
    riskLevel: RiskLevel;
    riskScore: number;
    category: 'lowest' | 'peak' | 'improving' | 'normal';
    isCurrent: boolean;
  }>;
  fiveDayRisk: Array<{
    day: number;
    dayName: string;
    date: string;
    tempMax: number;
    tempMin: number;
    riskLevel: RiskLevel;
    riskScore: number;
    thermalStress: RiskLevel;
    wbgt: number;
    utci: number;
    trend: string;
  }>;
  peakRiskPeriod: string | null;
  nearbyProtection: {
    waterPoints: { count: number; nearestDistanceKm: number | null; nearestName: string | null; status: string };
    coolingCentres: { count: number; nearestDistanceKm: number | null; nearestName: string | null; capacityAvailable: number | null; status: string };
    shadeAreas: { count: number; nearestDistanceKm: number | null; nearestName: string | null; status: string };
    healthcare: { count: number; nearestDistanceKm: number | null; nearestName: string | null; availableHeatBeds: number | null; status: string };
    totalFacilitiesCount: number;
    availabilityStatus: string;
    expectedProtectionDemand: 'High' | 'Moderate' | 'Critical';
    protectionGap: string | null;
    nearestPoints: Array<{
      id: string;
      name: string;
      type: string;
      categoryLabel: string;
      distanceKm: number;
      travelTimeMins: number;
      travelMode: string;
      status: string;
      address: string;
      amenities: string[];
    }>;
  };
  recommendedAction: {
    what: string;
    where: string;
    when: string;
    why: string;
  };
  safetyAdvice: string[];
  lastUpdated: string;
  dataStatus: DataSourceLabel;
  dataSource: string;
}


export interface HeatwaveStatus {
  status: string;
  alertCode: 'RED' | 'ORANGE' | 'YELLOW' | 'GREEN';
  currentTemp: number;
  todayMaxTemp?: number | null;
  thresholdTemp: number;
  departureFromNormalDegC: number | null;
  normalTmaxC?: number | null;
  durationDays: number;
  dayOfEpisode: number;
  meetsTwoDayCondition?: boolean;
  persistence: string;
  peakPeriod: string | null;
  riskTrend: string | null;
  trajectory: string;
  /** No validated skill metric exists; always null. */
  forecastConfidence: number | null;
  issuingAgency: string;
  region?: string;
  regionBasis?: string;
  normalsAvailable?: boolean;
  normalsSource?: string | null;
  normalsReferencePeriod?: string | null;
  note?: string;
  /** Provenance status of the underlying weather data (LIVE / STALE ...). */
  dataStatus?: string;
  source: DataSourceLabel;
}

export type CitizenPage =
  | 'home'
  | 'risk'
  | 'heatwave'
  | 'thermal'
  | 'map'
  | 'future'
  | 'protection'
  | 'healthcare'
  | 'route'
  | 'adaptive'
  | 'alerts'
  | 'settings';
