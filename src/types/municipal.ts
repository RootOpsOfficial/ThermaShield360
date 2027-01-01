export type MunicipalNavPage =
  | 'command-center'
  | 'ward-risk-map'
  | 'protection-gap'
  | 'recommended-actions'
  | 'municipal-alerts'
  | 'settings';

export type MunicipalRiskLevel = 'Normal' | 'Developing' | 'High' | 'Critical' | 'Unknown';

export interface MunicipalWardData {
  id: string;
  name: string;
  zone: string;
  city?: string;
  state?: string;
  center: [number, number];
  bounds: [number, number][];
  population: number | null;
  vulnerableCount: number | null;
  riskLevel: MunicipalRiskLevel;
  riskScore: number;
  thermalStress: string;
  wbgt: number | null;
  temp: number;
  vulnerableExposure: string;
  /** No validated protection-demand model: always null */
  demand: number | null;
  /** Sum of stated daily capacities of registered active assets; null if none registered */
  capacity: number | null;
  protectionGap: number | null;
  fulfillmentPct: number | null;
  whyAttention: string;
  recommendedAction: string;
}

export interface MunicipalSummary {
  cityName: string;
  department: string;
  dateTime: string;
  dataStatus: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  currentHeatRisk: MunicipalRiskLevel | null;
  currentRiskScore: number | null;
  highRiskWardsCount: number;
  totalWardsCount: number;
  totalProtectionGap: number | null;
  totalDemand: number | null;
  totalCapacity: number | null;
  priorityWard: MunicipalWardData | null;
  priorityAction: string | null;
  fiveDayOutlook: Array<{
    day: string;
    date: string;
    tempMax: number;
    riskLevel: MunicipalRiskLevel;
  }>;
  currentAlert: {
    title: string;
    subtitle: string;
    recommendation: string;
    severity: 'Critical' | 'High' | 'Developing' | 'Normal';
  } | null;
}

export interface MunicipalActionItem {
  id: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  ward: string;
  wardId: string;
  action: string;
  time: string;
  reason: string;
  status: 'Approved' | 'In Progress' | 'Completed' | 'Review';
}

export interface ProtectionResourceItem {
  name: string;
  type: 'Cooling Centres' | 'Water Points' | 'Shade / Rest Areas' | 'Healthcare';
  count: number;
  capacity: string;
  status: 'Operational' | 'Active' | 'Standby Ready';
  provenance: 'LIVE' | 'MODELLED' | 'CURATED';
}

export interface MunicipalAlertItem {
  id: string;
  severity: 'Critical' | 'Harmful + Confidence' | 'High' | 'Developing' | 'Normal';
  what: string;
  where: string;
  when: string;
  why: string;
  action: string;
  status: 'Active' | 'Under Review';
}
