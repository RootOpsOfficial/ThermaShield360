export type HealthcareNavPage =
  | 'command-center'
  | 'forecast'
  | 'risk-trend'
  | 'risk-areas'
  | 'vulnerability'
  | 'facility-profile'
  | 'facility-readiness'
  | 'demand-capacity'
  | 'alerts'
  | 'settings';

export type ProvenanceTag =
  | 'LIVE API'
  | 'FACILITY ENTERED'
  | 'MODELLED'
  | 'ESTIMATED'
  | 'CURATED'
  | 'UNAVAILABLE'
  | 'DEMO / MODELLED';

export interface FacilityEnteredField<T> {
  value: T;
  lastUpdated: string;
  updatedBy: string;
  sourceType: ProvenanceTag;
  isEntered: boolean;
}

export interface FacilityProfileData {
  facilityName: string;
  facilityType: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  medicalSuperintendent: string;

  // Capacity fields
  totalBeds: FacilityEnteredField<number | null>;
  occupiedBeds: FacilityEnteredField<number | null>;
  availableBeds: FacilityEnteredField<number | null>;
  totalIcuBeds: FacilityEnteredField<number | null>;
  availableIcuBeds: FacilityEnteredField<number | null>;
  emergencyCapacityBeds: FacilityEnteredField<number | null>; // Heat trauma triage beds

  // Emergency Resources
  totalAmbulances: FacilityEnteredField<number | null>;
  availableAmbulances: FacilityEnteredField<number | null>;
  coolingImmersionTanks: FacilityEnteredField<number | null>;
  chilledSalineUnits: FacilityEnteredField<number | null>;

  // Staff & Readiness
  staffReadinessPct: FacilityEnteredField<number | null>;
  staffNotes: string;
  heatPreparednessStatus: FacilityEnteredField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>;
  emergencyPreparednessStatus: FacilityEnteredField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>;
  outreachReadinessStatus: FacilityEnteredField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>;
  coolingSupportReadinessStatus: FacilityEnteredField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>;

  lastEvaluated: string;
  updatedBy: string;
  isEntered: boolean;
  isDemoMode: boolean;
}

export interface HealthcareDayForecast {
  dayIndex: number;
  dayName: string;
  date: string;
  tempMax: number;
  tempMin: number;
  wbgt: number | null;
  utci: number | null;
  healthRisk: 'Low' | 'Moderate' | 'High' | 'Critical' | 'Unknown';
  /** No validated hospitalization model exists: always null until one is sourced. */
  hospitalizationRisk: 'Normal' | 'Elevated' | 'High' | 'Severe' | null;
  hospitalizationIncreasePct: number | null;
  /** No validated mortality model exists: always null until one is sourced. */
  mortalityRiskSignal: 'Low' | 'Low-to-Moderate' | 'Moderate' | 'Elevated' | null;
  /** Day-over-day change of forecast Tmax (real values); null for the first day. */
  trend: 'Increasing' | 'Peak Sustained' | 'Easing' | 'Stable' | null;
  /** Shared heat-wave classifier result for the day (model-derived, not an IMD declaration). */
  heatwaveStatus?: 'None' | 'Heatwave' | 'Severe Heatwave' | 'Indeterminate';
  peakHours: string | null;
  clinicalNotes: string;
}

export interface HealthcareRiskArea {
  wardId: string;
  wardName: string;
  zone: string;
  center: [number, number];
  /** Author-supplied estimate from the curated ward dataset; not an official census figure. */
  population: number | null;
  seniors65Plus: number | null;
  workers: number | null;
  outdoorWorkers: number | null;
  chronicComorbidities: number | null;
  totalVulnerable: number | null;
  heatRisk: 'Critical' | 'High' | 'Moderate' | 'Low';
  healthRisk: 'Critical' | 'High' | 'Moderate' | 'Low';
  expectedDemand: 'Critical Surge' | 'High Surge' | 'Moderate' | 'Baseline' | null;
  expectedDailyAdmissions: number | null;
  vulnerablePopulation: number | null;
  vulnerableExposureNotes: string;
  vulnerabilityBreakdown: {
    elderly65Plus: number | null;
    outdoorWorkers: number | null;
    chronicConditions: number | null;
  };
  recommendedHealthAction: string;
  thermalStress?: string;
  riskTrend?: 'Rising' | 'Stable' | 'Easing' | 'Decreasing';
  sources: {
    seniors65Plus: string;
    outdoorWorkers: string;
    chronicComorbidities: string;
    totalVulnerable: string;
    healthRisk: string;
  };
  updatedAt?: string;
}

export interface ReadinessMetricItem {
  label: string;
  current: number | null;
  total: number | null;
  unit: string;
  status: 'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED' | 'NOT CONNECTED';
  note: string;
  provenance: ProvenanceTag;
  isEntered: boolean;
}

export interface ReadinessChecklistItem {
  id: string;
  item: string;
  isReady: boolean;
  category: 'Clinical Supplies' | 'Staffing' | 'Infrastructure' | 'Coordination';
}

export interface HealthcareFacilityReadiness {
  facilityName: string;
  organization: string;
  monitoredArea: string;
  lastEvaluated: string;
  updatedBy: string;
  overallStatus: 'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED' | 'NOT CONNECTED';
  overallScorePct: number;
  isEntered: boolean;
  isDemoMode: boolean;
  metrics: {
    emergencyCapacity: ReadinessMetricItem;
    staffReadiness: ReadinessMetricItem;
    heatCarePreparedness: ReadinessMetricItem;
    availableCapacity: ReadinessMetricItem;
    outreachReadiness: ReadinessMetricItem;
  };
  checklist: ReadinessChecklistItem[];
}

export interface HealthcareDemandCapacity {
  expectedDemandPatients: number | null; // no validated demand model: null
  expectedDemandLevel: 'Critical Surge' | 'High Surge' | 'Moderate' | 'Baseline' | null;
  isCapacityEntered: boolean;
  availableCapacityBeds: number | null; // FACILITY ENTERED
  capacityGapPatients: number | null; // Calculated difference
  capacityGapStatus: 'Adequate' | 'Deficit Warning' | 'Severe Deficit' | 'CAPACITY NOT YET PROVIDED';
  capacityProvenance: ProvenanceTag;
  lastCapacityUpdate?: string;
  updatedBy?: string;
  projected3DayDemand: Array<{
    day: string;
    demand: number | null;
    capacity: number | null;
    gap: number | null;
    status: string;
  }>;
}

export interface HealthcareAlert {
  id: string;
  title: string;
  severity: 'Critical' | 'High' | 'Moderate' | 'Informational';
  what: string;
  where: string;
  when: string;
  why: string;
  recommendedAction: string;
  issuedAt: string;
  status: 'ACTIVE' | 'ARCHIVED';
}

export interface HealthcareSummary {
  organization: string;
  facilityName: string;
  facilityType: string;
  monitoredArea: string;
  dateTime: string;
  dataStatus: string;
  provenance: {
    weather: ProvenanceTag;
    healthRisk: ProvenanceTag;
    hospitalizationRisk: ProvenanceTag;
    mortalityRisk: ProvenanceTag;
    facilities: ProvenanceTag;
    facilityCapacity: ProvenanceTag;
    readiness: ProvenanceTag;
  };
  cards: {
    healthRisk: {
      title: string;
      status: string;
      level: string;
      score: number | null;
      explanation: string;
      badge: ProvenanceTag;
    };
    hospitalizationRisk: {
      title: string;
      signal: string;
      trend: string;
      explanation: string;
      badge: ProvenanceTag;
    };
    mortalityRiskSignal: {
      title: string;
      signal: string;
      trend: string;
      explanation: string;
      badge: ProvenanceTag;
    };
    expectedPatientDemand: {
      title: string;
      demandLevel: string | null;
      estimatedPatientsPerDay: number | null;
      explanation: string;
      badge: ProvenanceTag;
    };
  };
  facilityProfile: FacilityProfileData;
  fiveDayOutlook: HealthcareDayForecast[];
  /** Today's real hourly series (local hour, calculated WBGT/UTCI). Empty when unavailable. */
  diurnal: Array<{ hour: number; time: string; temp: number; wbgt: number | null; utci: number | null; riskLevel: 'Low' | 'Moderate' | 'High' | 'Extreme' | 'UNKNOWN' }>;
  highRiskAreas: HealthcareRiskArea[];
  facilityReadiness: HealthcareFacilityReadiness;
  demandCapacity: HealthcareDemandCapacity;
  activeLocation?: {
    name: string;
    shortName: string;
    lat: number;
    lng: number;
    isUserLocation?: boolean;
  };
  locationDemandDrivers?: HealthcareLocationDemandDrivers;
  currentAction: {
    what: string;
    where: string;
    when: string;
    why: string;
    status: string;
  } | null;
  activeAlert: HealthcareAlert | null;
}

export interface HealthcareLocationDemandDrivers {
  locationName: string;
  shortName: string;
  isUserLocation: boolean;
  thermalStressLevel: 'Critical' | 'High' | 'Moderate' | 'Low' | 'Unknown';
  wbgt: number | null;
  utci: number | null;
  ambientTemp: number;
  peakTemp: number;
  feelsLike: number | null;
  humidity: number;
  uhiOffsetDegC: number | null;
  builtDensityPct: number | null;
  expectedDailyPatientDemand: number | null;
  surgeStatus: 'Critical Surge' | 'High Surge' | 'Moderate' | 'Baseline' | null;
  vulnerablePopulationTotal: number | null;
  vulnerabilityBreakdown: {
    elderly65Plus: number | null;
    outdoorWorkers: number | null;
    chronicConditions: number | null;
    pediatricAndPregnant: number | null;
  } | null;
  clinicalCaseloadModel: {
    heatExhaustionOPD: number;
    heatStrokeEmergencyAdmissions: number;
    electrolyteDehydrationCases: number;
    cardiacStrainCases: number;
  } | null;
  primaryDemandDrivers: string[];
  localSubAreas: HealthcareRiskArea[];
  recommendedInterventions: string[];
}

export interface HealthcareSettings {
  facilityName: string;
  primaryOrganization: string;
  primaryDistrict: string;
  temperatureThresholdCelsius: number;
  wbgtWarningThreshold: number;
  alertDispatchPhone: string;
  autoNotifyERStaff: boolean;
  preferredWeatherSource: string;
  dataFreshnessMinutes: number;
}
