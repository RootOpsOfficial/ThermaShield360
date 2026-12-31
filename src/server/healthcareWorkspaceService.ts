import { PUNE_WARDS, HEALTHCARE_FACILITIES, calculateDistanceKm } from './geoData.js';
import { WardInfo , CuratedWardInfo } from './types.js';
import { calculateWBGT, calculateUTCI, calculateHeatIndex, categorizeThermalStress, calculateCompositeRiskScore } from './thermalEngine.js';
import { fetchWeatherData } from './weatherService.js';
import {
  HealthcareSummary,
  HealthcareDayForecast,
  HealthcareRiskArea,
  HealthcareFacilityReadiness,
  HealthcareDemandCapacity,
  HealthcareAlert,
  HealthcareSettings,
  FacilityProfileData,
  FacilityEnteredField,
  ProvenanceTag,
  HealthcareLocationDemandDrivers,
} from '../types/healthcare.js';

// Helper to make a facility-entered field
function createField<T>(
  val: T,
  isEntered: boolean,
  updatedBy = 'Not provided',
  sourceType: ProvenanceTag = isEntered ? 'FACILITY ENTERED' : 'UNAVAILABLE'
): FacilityEnteredField<T> {
  return {
    value: val,
    lastUpdated: isEntered
      ? new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST'
      : 'Not entered',
    updatedBy: isEntered ? updatedBy : 'Awaiting entry',
    sourceType,
    isEntered,
  };
}

// In-memory facility profile (defaults to initial unentered state with real hospital identity)
let facilityProfile: FacilityProfileData = {
  facilityName: 'Sassoon General Hospital & Medical College (BJMC)',
  facilityType: 'Government Tertiary Teaching Hospital & Trauma Center',
  address: 'Station Road, Near Pune Railway Station, Pune 411001, Maharashtra',
  contactPhone: '+91 20 2612 8000',
  contactEmail: 'er-heatcell@bjmcpmc.gov.in',
  medicalSuperintendent: 'Dr. A. Deshmukh, MD (Medical Superintendent)',

  // Unentered initially
  totalBeds: createField<number | null>(null, false),
  occupiedBeds: createField<number | null>(null, false),
  availableBeds: createField<number | null>(null, false),
  totalIcuBeds: createField<number | null>(null, false),
  availableIcuBeds: createField<number | null>(null, false),
  emergencyCapacityBeds: createField<number | null>(null, false),

  totalAmbulances: createField<number | null>(null, false),
  availableAmbulances: createField<number | null>(null, false),
  coolingImmersionTanks: createField<number | null>(null, false),
  chilledSalineUnits: createField<number | null>(null, false),

  staffReadinessPct: createField<number | null>(null, false),
  staffNotes: 'Awaiting daily clinical roster confirmation from nursing supervisor.',
  heatPreparednessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
  emergencyPreparednessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
  outreachReadinessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
  coolingSupportReadinessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),

  lastEvaluated: 'Awaiting update',
  updatedBy: 'Awaiting entry',
  isEntered: false,
  isDemoMode: false,
};

// Configurable settings
let healthcareSettings: HealthcareSettings = {
  facilityName: 'Sassoon General Hospital & Medical College',
  primaryOrganization: 'Pune Heatstroke Medical Grid — Disaster Cell',
  primaryDistrict: 'Pune Metropolitan Region',
  temperatureThresholdCelsius: 38.0,
  wbgtWarningThreshold: 30.0,
  alertDispatchPhone: '+91 20 2612 8000',
  autoNotifyERStaff: true,
  preferredWeatherSource: 'Open-Meteo (model analysis; IMD v1 not connected)',
  dataFreshnessMinutes: 10,
};

// Checklist items for operational readiness
let operationalChecklist = [
  { id: 'chk-1', item: 'Cold IV normal saline units pre-chilled at 4°C in triage refrigerators', isReady: false, category: 'Clinical Supplies' as const },
  { id: 'chk-2', item: 'Dedicated heat exhaustion cooling immersion bay operational', isReady: false, category: 'Infrastructure' as const },
  { id: 'chk-3', item: 'Electrolyte rehydration oral solution kits in outpatient intake', isReady: false, category: 'Clinical Supplies' as const },
  { id: 'chk-4', item: 'On-call emergency physician rotation confirmed for peak heat window', isReady: false, category: 'Staffing' as const },
  { id: 'chk-5', item: 'Auxiliary cooling fans and misting in general emergency waiting hall', isReady: false, category: 'Infrastructure' as const },
  { id: 'chk-6', item: 'Inter-hospital transfer corridor with District Civil Hospital confirmed', isReady: false, category: 'Coordination' as const },
];

// Helper to resolve real local wards and high risk areas for any location or user GPS
export function resolveWardsForLocation(
  lat: number,
  lng: number,
  locationName?: string
): { wards: CuratedWardInfo[]; resolvedLocationName: string; shortLocationName: string } {
  const q = (locationName || '').toLowerCase();

  // 1. Nashik Area Check
  const isNashik =
    (Math.abs(lat - 20.0) < 0.28 && Math.abs(lng - 73.8) < 0.28) ||
    q.includes('nashik') ||
    q.includes('gangapur') ||
    q.includes('panchavati') ||
    q.includes('canada corner') ||
    q.includes('college road');

  if (isNashik) {
    const nashikWards: CuratedWardInfo[] = [
      {
        id: 'nsk-gangapur',
        name: 'Gangapur Road - Canada Corner - College Road',
        zone: 'West Commercial & Educational Zone',
        center: [20.0082, 73.7691],
        bounds: [],
        population: 135000,
        vulnerableCount: 26500,
        treeCanopyPct: 28,
        builtDensityPct: 72,
        vulnerabilityIndex: 56,
        uhiOffsetDegC: 1.9,
        highRiskAreas: ['Canada Corner Transit Junction', 'College Road Retail Spine', 'Gangapur Naka'],
        lowRiskAreas: ['Gangapur Dam Shaded Catchment', 'Someshwar Waterfall Canopy'],
      },
      {
        id: 'nsk-panchavati',
        name: 'Panchavati - Ramkund - Godavari Ghats',
        zone: 'Old Heritage & Pilgrim Core',
        center: [20.011, 73.799],
        bounds: [],
        population: 172000,
        vulnerableCount: 44200,
        treeCanopyPct: 14,
        builtDensityPct: 86,
        vulnerabilityIndex: 78,
        uhiOffsetDegC: 2.9,
        highRiskAreas: ['Ramkund Pilgrimage Concourse', 'Panchavati Karanja Wholesale Market', 'Malegaon Stand Bus Hub'],
        lowRiskAreas: ['Tapovan Forest Grove', 'Kapaleshwar Temple Shaded Arcades'],
      },
      {
        id: 'nsk-cidco',
        name: 'CIDCO - Trimurti Chowk - Ambad',
        zone: 'South-West High-Density Residential & Labor Zone',
        center: [19.967, 73.748],
        bounds: [],
        population: 198000,
        vulnerableCount: 48600,
        treeCanopyPct: 16,
        builtDensityPct: 83,
        vulnerabilityIndex: 74,
        uhiOffsetDegC: 2.6,
        highRiskAreas: ['Trimurti Chowk Open Plaza', 'Uttam Nagar Market', 'Ambad Link Road'],
        lowRiskAreas: ['Pawan Nagar Garden', 'Sambhaji Stadium Tree Buffer'],
      },
      {
        id: 'nsk-station',
        name: 'Nashik Road - Railway Station & ST Terminus',
        zone: 'South-East Transit & Industrial Corridor',
        center: [19.953, 73.836],
        bounds: [],
        population: 168000,
        vulnerableCount: 38200,
        treeCanopyPct: 20,
        builtDensityPct: 79,
        vulnerabilityIndex: 68,
        uhiOffsetDegC: 2.3,
        highRiskAreas: ['Nashik Road Station Tarmac Drop-off', 'Datta Mandir Flyover Underpass', 'Bitco Point'],
        lowRiskAreas: ['Artillery Centre Green Reserve', 'Muktidham Shaded Courtyards'],
      },
      {
        id: 'nsk-satpur',
        name: 'Satpur MIDC - Trimbak Road Corridor',
        zone: 'West Industrial Heavy Manufacturing Belt',
        center: [19.992, 73.727],
        bounds: [],
        population: 148000,
        vulnerableCount: 41500,
        treeCanopyPct: 12,
        builtDensityPct: 88,
        vulnerabilityIndex: 82,
        uhiOffsetDegC: 3.1,
        highRiskAreas: ['Satpur MIDC Factory Gates', 'Carbon Naka Labor Pick-up Point', 'Trimbak Highway Crossing'],
        lowRiskAreas: ['ABB Circle Shaded Lawns', 'Satpur Hilltop Plantation'],
      },
      {
        id: 'nsk-indira-nagar',
        name: 'Indira Nagar - Rane Nagar - Mumbai Naka',
        zone: 'South Transit Highway Corridor',
        center: [19.972, 73.774],
        bounds: [],
        population: 122000,
        vulnerableCount: 23800,
        treeCanopyPct: 26,
        builtDensityPct: 65,
        vulnerabilityIndex: 48,
        uhiOffsetDegC: 1.5,
        highRiskAreas: ['Mumbai Naka Arterial Interchange', 'Govind Nagar Ring Road'],
        lowRiskAreas: ['Guru Gobind Singh Sports Complex', 'Wadala Lake Green Buffer'],
      },
    ];
    return {
      wards: nashikWards,
      resolvedLocationName: locationName || 'Nashik Municipal Corporation, Maharashtra',
      shortLocationName: 'Nashik',
    };
  }

  // 2. Mumbai Area Check
  const isMumbai =
    (Math.abs(lat - 19.076) < 0.28 && Math.abs(lng - 72.877) < 0.28) ||
    q.includes('mumbai') ||
    q.includes('dadar') ||
    q.includes('dharavi') ||
    q.includes('andheri') ||
    q.includes('bandra') ||
    q.includes('kurla');

  if (isMumbai) {
    const mumbaiWards: CuratedWardInfo[] = [
      {
        id: 'mum-dharavi',
        name: 'Dharavi - Sion - Mahim Transit Spine (Ward G/North)',
        zone: 'Central High-Density Informal & Industrial Hub',
        center: [19.043, 72.855],
        bounds: [],
        population: 320000,
        vulnerableCount: 88000,
        treeCanopyPct: 8,
        builtDensityPct: 94,
        vulnerabilityIndex: 91,
        uhiOffsetDegC: 3.4,
        highRiskAreas: ['90 Feet Road Market Stalls', 'Sion Railway Concourse', 'Kala Killa Leather Tanneries'],
        lowRiskAreas: ['Mahim Nature Park Mangrove Buffer', 'Sion Fort Shaded Gardens'],
      },
      {
        id: 'mum-dadar',
        name: 'Dadar - Parel Medical & Wholesale Spine (Ward F/South)',
        zone: 'Central Transit & Tertiary Healthcare Zone',
        center: [19.017, 72.843],
        bounds: [],
        population: 240000,
        vulnerableCount: 52000,
        treeCanopyPct: 18,
        builtDensityPct: 84,
        vulnerabilityIndex: 72,
        uhiOffsetDegC: 2.6,
        highRiskAreas: ['Dadar Flower & Vegetable Wholesale Market', 'KEM Hospital Emergency Portico', 'Hindmata Flyover Corridor'],
        lowRiskAreas: ['Shivaji Park Shaded Esplanade', 'Parel Mill Compound Tree Buffers'],
      },
      {
        id: 'mum-kurla',
        name: 'Kurla - Chembur Industrial & Slum Belt (Ward L)',
        zone: 'East Transit & Heavy Traffic Corridor',
        center: [19.068, 72.879],
        bounds: [],
        population: 290000,
        vulnerableCount: 71000,
        treeCanopyPct: 11,
        builtDensityPct: 89,
        vulnerabilityIndex: 85,
        uhiOffsetDegC: 3.0,
        highRiskAreas: ['Kurla Station West Bus Stand', 'BKC East Transit Flyover', 'Nehru Nagar Scrap Market'],
        lowRiskAreas: ['Diamond Garden Chembur', 'CST Road Riparian Verge'],
      },
      {
        id: 'mum-andheri',
        name: 'Andheri West - Lokhandwala - Versova (Ward K/West)',
        zone: 'North-West Commercial & High-Rise Retail Hub',
        center: [19.136, 72.827],
        bounds: [],
        population: 260000,
        vulnerableCount: 46000,
        treeCanopyPct: 22,
        builtDensityPct: 76,
        vulnerabilityIndex: 60,
        uhiOffsetDegC: 2.1,
        highRiskAreas: ['Andheri SV Road Railway Crossing', 'Infinity Mall Transit Plaza'],
        lowRiskAreas: ['Versova Mangrove Promenade', 'Bhavans College Green Campus'],
      },
      {
        id: 'mum-bandra',
        name: 'Bandra West - Khar - Linking Road (Ward H/West)',
        zone: 'Coastal Commercial & Retail Spine',
        center: [19.059, 72.836],
        bounds: [],
        population: 185000,
        vulnerableCount: 32000,
        treeCanopyPct: 29,
        builtDensityPct: 68,
        vulnerabilityIndex: 51,
        uhiOffsetDegC: 1.6,
        highRiskAreas: ['Hill Road Open Street Bazaar', 'Bandra Terminus Tarmac'],
        lowRiskAreas: ['Bandra Bandstand Waterfront Breeze', 'Carter Road Promenade Canopy'],
      },
      {
        id: 'mum-colaba',
        name: 'Colaba - Fort - CSMT Port Hub (Ward A)',
        zone: 'South Heritage, Port & Government Core',
        center: [18.922, 72.834],
        bounds: [],
        population: 155000,
        vulnerableCount: 29000,
        treeCanopyPct: 25,
        builtDensityPct: 75,
        vulnerabilityIndex: 58,
        uhiOffsetDegC: 1.8,
        highRiskAreas: ['CSMT Railway Terminus Forecourt', 'Sassoon Docks Fish Landing Tarmac'],
        lowRiskAreas: ['Oval Maidan Tree Avenue', 'Cooperage Ground Shaded Periphery'],
      },
    ];
    return {
      wards: mumbaiWards,
      resolvedLocationName: locationName || 'Greater Mumbai Municipal Corporation, Maharashtra',
      shortLocationName: 'Mumbai',
    };
  }

  // 3. Delhi NCR Area Check
  const isDelhi =
    (Math.abs(lat - 28.61) < 0.35 && Math.abs(lng - 77.21) < 0.35) ||
    q.includes('delhi') ||
    q.includes('ncr');

  if (isDelhi) {
    const delhiWards: CuratedWardInfo[] = [
      {
        id: 'del-chandni-chowk',
        name: 'Chandni Chowk - Old Delhi Core',
        zone: 'Walled City High-Density Commercial Core',
        center: [28.656, 77.231],
        bounds: [],
        population: 280000,
        vulnerableCount: 78000,
        treeCanopyPct: 6,
        builtDensityPct: 96,
        vulnerabilityIndex: 94,
        uhiOffsetDegC: 3.8,
        highRiskAreas: ['Khari Baoli Spice Market Concourse', 'Old Delhi Railway Forecourt', 'Lajpat Rai Electronic Bazaar'],
        lowRiskAreas: ['Red Fort Lawn Buffer', 'Qudsia Bagh Shaded Periphery'],
      },
      {
        id: 'del-anand-vihar',
        name: 'Anand Vihar - Shahdara Transit Corridor',
        zone: 'East Delhi Heavy Inter-State Transit Hub',
        center: [28.65, 77.316],
        bounds: [],
        population: 310000,
        vulnerableCount: 82000,
        treeCanopyPct: 9,
        builtDensityPct: 91,
        vulnerabilityIndex: 89,
        uhiOffsetDegC: 3.5,
        highRiskAreas: ['ISBT Anand Vihar Bus Bays', 'Shahdara Flyover Underdeck', 'Railway Terminal Footbridge'],
        lowRiskAreas: ['Yamuna Biodiversity Park Buffer', 'Sanjay Lake Canopy'],
      },
      {
        id: 'del-connaught-place',
        name: 'Connaught Place - New Delhi Central',
        zone: 'Central Business & Transit Spine',
        center: [28.631, 77.219],
        bounds: [],
        population: 140000,
        vulnerableCount: 31000,
        treeCanopyPct: 35,
        builtDensityPct: 65,
        vulnerabilityIndex: 52,
        uhiOffsetDegC: 1.8,
        highRiskAreas: ['Palika Bazaar Outer Ring Tarmac', 'Janpath Street Vendor Spine', 'Shivaji Stadium Bus Terminal'],
        lowRiskAreas: ['Central Park Shaded Trees', 'India Gate Lawns'],
      },
      {
        id: 'del-karol-bagh',
        name: 'Karol Bagh - Patel Nagar Wholesale Hub',
        zone: 'West Central Dense Retail Zone',
        center: [28.652, 77.19],
        bounds: [],
        population: 230000,
        vulnerableCount: 56000,
        treeCanopyPct: 15,
        builtDensityPct: 85,
        vulnerabilityIndex: 76,
        uhiOffsetDegC: 2.8,
        highRiskAreas: ['Ajmal Khan Road Pedestrian Concourse', 'Gaffar Market Narrow Alleys'],
        lowRiskAreas: ['Northern Ridge Forest Reserve', 'Pusa Institute Green Buffer'],
      },
      {
        id: 'del-okhla',
        name: 'Okhla Industrial Phase - Jamia Nagar',
        zone: 'South-East Heavy Manufacturing & Labor Core',
        center: [28.535, 77.273],
        bounds: [],
        population: 260000,
        vulnerableCount: 68000,
        treeCanopyPct: 12,
        builtDensityPct: 88,
        vulnerabilityIndex: 83,
        uhiOffsetDegC: 3.1,
        highRiskAreas: ['Okhla Phase 1 Factory Tarmac', 'Harkesh Nagar Labor Settlement', 'Maa Anandmayee Marg'],
        lowRiskAreas: ['Okhla Bird Sanctuary Fringe', 'Kalandi Kunj Yamuna Bank'],
      },
      {
        id: 'del-rohini',
        name: 'Rohini Sector Hub - Mangolpuri',
        zone: 'North-West Residential & Informal Sector',
        center: [28.715, 77.102],
        bounds: [],
        population: 340000,
        vulnerableCount: 75000,
        treeCanopyPct: 19,
        builtDensityPct: 78,
        vulnerabilityIndex: 71,
        uhiOffsetDegC: 2.4,
        highRiskAreas: ['Mangolpuri Industrial Cluster', 'Avantika Market Open Sheds', 'Rithala Metro Station Forecourt'],
        lowRiskAreas: ['Japanese Park Shaded Lake Complex', 'Swarn Jayanti Park'],
      },
    ];
    return {
      wards: delhiWards,
      resolvedLocationName: locationName || 'National Capital Territory of Delhi',
      shortLocationName: 'Delhi NCR',
    };
  }

  // 4. Pune Area Check (Default if in Pune or query includes 'pune')
  const isPune = (Math.abs(lat - 18.52) < 0.32 && Math.abs(lng - 73.85) < 0.32) || q.includes('pune');
  if (isPune) {
    return {
      wards: PUNE_WARDS,
      resolvedLocationName: locationName || 'Pune Municipal Corporation, Maharashtra',
      shortLocationName: 'Pune',
    };
  }

  // 5. Nagpur Area Check
  const isNagpur = (Math.abs(lat - 21.1458) < 0.32 && Math.abs(lng - 79.0882) < 0.32) || q.includes('nagpur');
  if (isNagpur) {
    const nagpurWards: CuratedWardInfo[] = [
      {
        id: 'ngp-sitabuldi',
        name: 'Sitabuldi - Cotton Market - Railway Station',
        zone: 'Central Transit & Retail Hub',
        center: [21.146, 79.083],
        bounds: [],
        population: 210000,
        vulnerableCount: 54000,
        treeCanopyPct: 14,
        builtDensityPct: 89,
        vulnerabilityIndex: 86,
        uhiOffsetDegC: 3.2,
        highRiskAreas: ['Sitabuldi Main Road Bazaar', 'Cotton Market Wholesale Yard', 'Station Forecourt'],
        lowRiskAreas: ['Maharajbagh Zoo Canopy', 'Seminary Hills Shaded Forest'],
      },
      {
        id: 'ngp-hingna',
        name: 'MIDC Hingna - Industrial Zone',
        zone: 'West Heavy Manufacturing & Labor Belt',
        center: [21.112, 78.988],
        bounds: [],
        population: 165000,
        vulnerableCount: 46000,
        treeCanopyPct: 11,
        builtDensityPct: 87,
        vulnerabilityIndex: 82,
        uhiOffsetDegC: 3.0,
        highRiskAreas: ['Hingna Factory Gates', 'Waddhamna Labor Corridor'],
        lowRiskAreas: ['Ambazari Lake Forest Buffer'],
      },
      {
        id: 'ngp-itwari',
        name: 'Itwari - Gandhibagh Wholesale Core',
        zone: 'East Dense Commercial Core',
        center: [21.154, 79.112],
        bounds: [],
        population: 230000,
        vulnerableCount: 58000,
        treeCanopyPct: 9,
        builtDensityPct: 92,
        vulnerabilityIndex: 88,
        uhiOffsetDegC: 3.4,
        highRiskAreas: ['Itwari Grain Market', 'Marwari Chowk', 'Sarafa Bazaar'],
        lowRiskAreas: ['Gandhi Sagar Lake Green Edge'],
      },
      {
        id: 'ngp-dharampeth',
        name: 'Dharampeth - Ram Nagar - Law College',
        zone: 'West Residential & Institutional Zone',
        center: [21.144, 79.058],
        bounds: [],
        population: 140000,
        vulnerableCount: 28000,
        treeCanopyPct: 32,
        builtDensityPct: 68,
        vulnerabilityIndex: 48,
        uhiOffsetDegC: 1.6,
        highRiskAreas: ['Coffee House Square', 'Gokulpeth Market'],
        lowRiskAreas: ['Futala Lake Promenade', 'Telankhedi Garden'],
      },
      {
        id: 'ngp-manish-nagar',
        name: 'Manish Nagar - Besa - Wardha Road',
        zone: 'South Rapid Growth Transit Corridor',
        center: [21.092, 79.076],
        bounds: [],
        population: 175000,
        vulnerableCount: 36000,
        treeCanopyPct: 20,
        builtDensityPct: 77,
        vulnerabilityIndex: 64,
        uhiOffsetDegC: 2.2,
        highRiskAreas: ['Manish Nagar Railway Underbridge', 'Chatrapati Square Highway Junction'],
        lowRiskAreas: ['Airport Green Runway Zone'],
      },
    ];
    return {
      wards: nagpurWards,
      resolvedLocationName: locationName || 'Nagpur Municipal Corporation, Maharashtra',
      shortLocationName: 'Nagpur',
    };
  }

  // 6. Bengaluru Area Check
  const isBengaluru = (Math.abs(lat - 12.9716) < 0.35 && Math.abs(lng - 77.5946) < 0.35) || q.includes('bengaluru') || q.includes('bangalore');
  if (isBengaluru) {
    const blrWards: CuratedWardInfo[] = [
      {
        id: 'blr-majestic',
        name: 'Kempegowda Majestic - Chickpet Core',
        zone: 'Central Inter-modal Transit & Wholesale Core',
        center: [12.978, 77.572],
        bounds: [],
        population: 260000,
        vulnerableCount: 65000,
        treeCanopyPct: 10,
        builtDensityPct: 93,
        vulnerabilityIndex: 86,
        uhiOffsetDegC: 3.1,
        highRiskAreas: ['Majestic KSRTC Bus Bays', 'Chickpet Narrow Retail Streets'],
        lowRiskAreas: ['Cubbon Park Shaded Sanctuary'],
      },
      {
        id: 'blr-peenya',
        name: 'Peenya Industrial Estate & Dasarahalli',
        zone: 'North-West Heavy Manufacturing Core',
        center: [13.029, 77.525],
        bounds: [],
        population: 290000,
        vulnerableCount: 78000,
        treeCanopyPct: 8,
        builtDensityPct: 91,
        vulnerabilityIndex: 88,
        uhiOffsetDegC: 3.3,
        highRiskAreas: ['Peenya 1st Stage Factory Gates', 'Jalahalli Cross Bus Stop'],
        lowRiskAreas: ['GKVK Agricultural University Canopy'],
      },
      {
        id: 'blr-whitefield',
        name: 'Whitefield - ITPL - Mahadevapura',
        zone: 'East Tech & Rapid Transit Corridor',
        center: [12.985, 77.731],
        bounds: [],
        population: 240000,
        vulnerableCount: 42000,
        treeCanopyPct: 19,
        builtDensityPct: 79,
        vulnerabilityIndex: 65,
        uhiOffsetDegC: 2.3,
        highRiskAreas: ['Hope Farm Junction', 'Hoodi Industrial Area Tarmac'],
        lowRiskAreas: ['Nallurahalli Lake Greenway'],
      },
      {
        id: 'blr-koramangala',
        name: 'Koramangala - HSR Layout Commercial',
        zone: 'South-East Commercial & Mixed Sector',
        center: [12.935, 77.624],
        bounds: [],
        population: 185000,
        vulnerableCount: 31000,
        treeCanopyPct: 27,
        builtDensityPct: 72,
        vulnerabilityIndex: 52,
        uhiOffsetDegC: 1.7,
        highRiskAreas: ['Sony World Signal Interchange', 'Madiwala Market Sheds'],
        lowRiskAreas: ['Agara Lake Perimeter Trees'],
      },
    ];
    return {
      wards: blrWards,
      resolvedLocationName: locationName || 'Bruhat Bengaluru Mahanagara Palike (BBMP), Karnataka',
      shortLocationName: 'Bengaluru',
    };
  }

  // 7. Ahmedabad Area Check
  const isAhmedabad = (Math.abs(lat - 23.0225) < 0.35 && Math.abs(lng - 72.5714) < 0.35) || q.includes('ahmedabad');
  if (isAhmedabad) {
    const ahdWards: CuratedWardInfo[] = [
      {
        id: 'ahd-kalupur',
        name: 'Kalupur - Old Walled City - Relief Road',
        zone: 'Dense Heritage & Wholesale Core',
        center: [23.028, 72.599],
        bounds: [],
        population: 270000,
        vulnerableCount: 72000,
        treeCanopyPct: 7,
        builtDensityPct: 95,
        vulnerabilityIndex: 92,
        uhiOffsetDegC: 3.7,
        highRiskAreas: ['Kalupur Railway Forecourt', 'Manek Chowk Afternoon Tarmac'],
        lowRiskAreas: ['Sabarmati Riverfront Shaded Lower Promenade'],
      },
      {
        id: 'ahd-vatva',
        name: 'Vatva GIDC - Narol Textile & Industrial Belt',
        zone: 'South-East Heavy Chemical & Industrial Zone',
        center: [22.955, 72.632],
        bounds: [],
        population: 250000,
        vulnerableCount: 76000,
        treeCanopyPct: 8,
        builtDensityPct: 90,
        vulnerabilityIndex: 89,
        uhiOffsetDegC: 3.4,
        highRiskAreas: ['Vatva GIDC Phase 2 Factory Gates', 'Narol Textile Mills Hub'],
        lowRiskAreas: ['Kankaria Lake Zoo Garden'],
      },
      {
        id: 'ahd-navrangpura',
        name: 'Navrangpura - Ashram Road - CG Road',
        zone: 'West Commercial & University Hub',
        center: [23.037, 72.559],
        bounds: [],
        population: 170000,
        vulnerableCount: 32000,
        treeCanopyPct: 28,
        builtDensityPct: 71,
        vulnerabilityIndex: 54,
        uhiOffsetDegC: 1.8,
        highRiskAreas: ['Income Tax Office Cross Roads', 'Gujarat University Open Gates'],
        lowRiskAreas: ['Law Garden Shaded Canopy', 'Parimal Garden'],
      },
    ];
    return {
      wards: ahdWards,
      resolvedLocationName: locationName || 'Ahmedabad Municipal Corporation, Gujarat',
      shortLocationName: 'Ahmedabad',
    };
  }

  // 8. Generic/Dynamic Indian Locality or User GPS location
  const locName = locationName || `Location at ${lat.toFixed(3)}°N, ${lng.toFixed(3)}°E`;
  const cleanName = locName.split(',')[0].trim();

  // No curated ward dataset exists for this location. Wards, populations and vulnerability figures are
  // NOT generated: callers receive an empty list and must show "not available".
  return {
    wards: [],
    resolvedLocationName: locName,
    shortLocationName: cleanName,
  };
}

function istHour(): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
}

const RISK_TO_HEALTH: Record<string, 'Low' | 'Moderate' | 'High' | 'Critical'> = {
  Low: 'Low',
  Moderate: 'Moderate',
  High: 'High',
  Extreme: 'Critical',
};

export async function getHealthcareSummary(
  lat = 18.5204,
  lng = 73.8567,
  locationName?: string,
  isUserLocation = false
): Promise<HealthcareSummary> {
  // Throws DataUnavailableError (HTTP 503) when no validated weather exists: nothing is synthesised.
  const weather = await fetchWeatherData(lat, lng);
  const current = weather.current;

  const { wards, resolvedLocationName, shortLocationName } = resolveWardsForLocation(lat, lng, locationName);

  // 1. Thermal stress from the shared engine
  const windMs = current.windSpeed / 3.6;
  const wbgt = calculateWBGT(current.temp, current.humidity, current.solarIrradiance, windMs);
  const utci = calculateUTCI(current.temp, current.humidity, windMs, current.solarIrradiance);
  const currentCategory = categorizeThermalStress(wbgt, utci, current.temp);
  const currentHealthRisk: 'Low' | 'Moderate' | 'High' | 'Critical' | 'Unknown' =
    currentCategory !== 'UNKNOWN' && RISK_TO_HEALTH[currentCategory] ? RISK_TO_HEALTH[currentCategory] : 'Unknown';

  // 2. Five-day outlook: real forecast values + shared WBGT/UTCI category + shared heat-wave classifier.
  // Hospitalization and mortality outlooks have no validated model and are reported as null.
  const daily = (weather.daily || []).slice(0, 5);
  const fiveDayOutlook: HealthcareDayForecast[] = daily.map((d, idx) => {
    const peakWindMs = (d as { windAtPeakMs?: number | null }).windAtPeakMs ?? null;
    const dWbgt =
      peakWindMs !== null
        ? calculateWBGT(d.tempMax, d.humidityAvg, d.solarRadiationMax, peakWindMs)
        : ((d as { wbgtMax?: number | null }).wbgtMax ?? null);
    const dUtci =
      peakWindMs !== null
        ? calculateUTCI(d.tempMax, d.humidityAvg, peakWindMs, d.solarRadiationMax)
        : ((d as { utciMax?: number | null }).utciMax ?? null);
    const dayCategory = categorizeThermalStress(dWbgt, dUtci, d.tempMax);
    const healthRisk =
      dayCategory !== 'UNKNOWN' && RISK_TO_HEALTH[dayCategory] ? RISK_TO_HEALTH[dayCategory] : 'Unknown';
    const prev = idx > 0 ? daily[idx - 1].tempMax : null;
    const next = idx < daily.length - 1 ? daily[idx + 1].tempMax : null;
    let trend: HealthcareDayForecast['trend'] = null;
    if (prev !== null) {
      const delta = d.tempMax - prev;
      trend = delta >= 1 ? 'Increasing' : delta <= -1 ? 'Easing' : next !== null && next - d.tempMax <= -1 ? 'Peak Sustained' : 'Stable';
    }
    const wbgtLabel = dWbgt !== null ? `${dWbgt.toFixed(1)}°C` : 'N/A';
    const utciLabel = dUtci !== null ? `${dUtci.toFixed(1)}°C` : 'N/A';
    return {
      dayIndex: idx,
      dayName: idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : d.dayName,
      date: d.date,
      tempMax: d.tempMax,
      tempMin: d.tempMin,
      wbgt: dWbgt as number,
      utci: dUtci as number,
      healthRisk: healthRisk as HealthcareDayForecast['healthRisk'],
      hospitalizationRisk: null,
      hospitalizationIncreasePct: null,
      mortalityRiskSignal: null,
      trend,
      heatwaveStatus: d.heatwaveStatus,
      peakHours: null,
      clinicalNotes:
        dWbgt === null && dUtci === null
          ? 'Peak wind/radiation inputs unavailable; WBGT and UTCI cannot be calculated for this day. No hospitalization or mortality model is applied.'
          : `Heat-stress category "${healthRisk}" is derived from calculated WBGT ${wbgtLabel} and UTCI ${utciLabel} for the forecast daily maximum (model-derived, not direct observation). No hospitalization or mortality model is applied.`,
    };
  });
  const todayOutlook = fiveDayOutlook[0] ?? null;

  // 3. Ward-level thermal risk for curated wards only. Demographic splits, admissions and
  // vulnerable-population counts have no documented source here and are null.
  const hour = istHour();
  const highRiskAreas: HealthcareRiskArea[] = wards
    .map((w) => {
      const wWbgt = calculateWBGT(current.temp + w.uhiOffsetDegC * 0.4, current.humidity, current.solarIrradiance, windMs);
      const wUtci = calculateUTCI(current.temp + w.uhiOffsetDegC * 0.4, current.humidity, windMs, current.solarIrradiance);
      const composite = calculateCompositeRiskScore(wWbgt, wUtci, w.vulnerabilityIndex, hour, w.uhiOffsetDegC);
      const riskLevel = RISK_TO_HEALTH[composite.level];
      return {
        wardId: w.id,
        wardName: w.name,
        zone: w.zone,
        center: w.center,
        population: w.population,
        seniors65Plus: null,
        workers: null,
        outdoorWorkers: null,
        chronicComorbidities: null,
        totalVulnerable: null,
        heatRisk: riskLevel,
        healthRisk: riskLevel,
        expectedDemand: null,
        expectedDailyAdmissions: null,
        vulnerablePopulation: null,
        vulnerableExposureNotes: `Ward profile (population, vulnerability index, UHI offset) is an unverified project estimate. Risk uses calculated WBGT ${wWbgt !== null ? `${wWbgt.toFixed(1)}°C` : 'N/A'}.`,
        vulnerabilityBreakdown: { elderly65Plus: null, outdoorWorkers: null, chronicConditions: null },
        recommendedHealthAction: 'Follow standard heat-illness protocols for the displayed risk category.',
        thermalStress: `${composite.level} (WBGT ${wWbgt !== null ? `${wWbgt.toFixed(1)}°C` : 'N/A'})`,
        sources: {
          seniors65Plus: 'NOT AVAILABLE',
          outdoorWorkers: 'NOT AVAILABLE',
          chronicComorbidities: 'NOT AVAILABLE',
          totalVulnerable: 'NOT AVAILABLE',
          healthRisk: 'CALCULATED (WBGT/UTCI engine + unverified ward profile)',
        },
        updatedAt: new Date().toISOString(),
        _score: composite.score,
      } as HealthcareRiskArea & { _score: number };
    })
    .sort((a, b) => (b as any)._score - (a as any)._score)
    .map(({ ...rest }) => {
      delete (rest as any)._score;
      return rest as HealthcareRiskArea;
    });

  // 4. Location-level indicators (no demand, caseload or demographic model is applied)
  const avgOrNull = (vals: number[]) => (vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null);
  const avgUhi = avgOrNull(wards.map((w) => w.uhiOffsetDegC));
  const avgBuiltDensity = avgOrNull(wards.map((w) => w.builtDensityPct));
  const thermalStressLevel = currentHealthRisk as 'Critical' | 'High' | 'Moderate' | 'Low' | 'Unknown';

  const primaryDemandDrivers = [
    `Calculated WBGT ${wbgt !== null ? `${wbgt.toFixed(1)}°C` : 'N/A'} and UTCI ${utci !== null ? `${utci.toFixed(1)}°C` : 'N/A'} (ambient ${current.temp}°C, feels-like ${current.feelsLike !== null ? `${current.feelsLike}°C` : 'N/A'}, humidity ${current.humidity}%).`,
    ...(avgUhi !== null ? [`Curated ward profile applies an unverified urban heat island offset averaging +${avgUhi.toFixed(1)}°C.`] : []),
  ];

  const locationDemandDrivers: HealthcareLocationDemandDrivers = {
    locationName: resolvedLocationName,
    shortName: shortLocationName,
    isUserLocation,
    thermalStressLevel,
    wbgt,
    utci,
    ambientTemp: current.temp,
    peakTemp: weather.daily?.[0]?.tempMax ?? current.temp,
    feelsLike: current.feelsLike,
    humidity: current.humidity,
    uhiOffsetDegC: avgUhi === null ? null : Math.round(avgUhi * 10) / 10,
    builtDensityPct: avgBuiltDensity === null ? null : Math.round(avgBuiltDensity),
    expectedDailyPatientDemand: null,
    surgeStatus: null,
    vulnerablePopulationTotal: null,
    vulnerabilityBreakdown: null,
    clinicalCaseloadModel: null,
    primaryDemandDrivers,
    localSubAreas: highRiskAreas,
    recommendedInterventions: [
      'Review facility heat-illness triage and cooling protocols against the displayed risk category.',
      'Confirm availability of IV fluids, oral rehydration supplies and cooling equipment.',
      'Share heat-risk advisories with outpatient clinics and community health workers.',
    ],
  };

  // 5. Facility-entered capacity (never invented). Patient-demand projection is not available.
  const isCapacityEntered = facilityProfile.isEntered || facilityProfile.isDemoMode;
  const enteredAvailableBeds = facilityProfile.availableBeds.value;
  const enteredEmergencyBeds = facilityProfile.emergencyCapacityBeds.value;
  const availableCapacity = isCapacityEntered ? (enteredAvailableBeds ?? enteredEmergencyBeds ?? null) : null;
  const capacityGapStatus: HealthcareDemandCapacity['capacityGapStatus'] =
    availableCapacity !== null ? 'Adequate' : 'CAPACITY NOT YET PROVIDED';
  void capacityGapStatus;

  const capacityProvenance: ProvenanceTag = facilityProfile.isDemoMode
    ? 'DEMO / MODELLED'
    : isCapacityEntered
    ? 'FACILITY ENTERED'
    : 'UNAVAILABLE';

  const demandCapacity: HealthcareDemandCapacity = {
    expectedDemandPatients: null,
    expectedDemandLevel: null,
    isCapacityEntered: availableCapacity !== null,
    availableCapacityBeds: availableCapacity,
    capacityGapPatients: null,
    capacityGapStatus: 'CAPACITY NOT YET PROVIDED',
    capacityProvenance,
    lastCapacityUpdate: facilityProfile.availableBeds.lastUpdated,
    updatedBy: facilityProfile.availableBeds.updatedBy,
    projected3DayDemand: fiveDayOutlook.slice(0, 5).map((d) => ({
      day: d.dayName,
      demand: null,
      capacity: availableCapacity,
      gap: null,
      status: 'DEMAND MODEL NOT AVAILABLE',
    })),
  };

  // 6. Facility Readiness state
  const readyChecklistCount = operationalChecklist.filter((c) => c.isReady).length;
  const readinessPct = isCapacityEntered ? Math.round((readyChecklistCount / operationalChecklist.length) * 100) : 0;
  const overallReadinessStatus = !isCapacityEntered
    ? 'NOT ENTERED'
    : readinessPct >= 80
    ? 'READY'
    : readinessPct >= 50
    ? 'NEEDS ATTENTION'
    : 'CRITICAL';

  const facilityReadiness: HealthcareFacilityReadiness = {
    facilityName: facilityProfile.facilityName,
    organization: healthcareSettings.primaryOrganization,
    monitoredArea: healthcareSettings.primaryDistrict,
    lastEvaluated: facilityProfile.lastEvaluated,
    updatedBy: facilityProfile.updatedBy,
    overallStatus: overallReadinessStatus,
    overallScorePct: readinessPct,
    isEntered: isCapacityEntered,
    isDemoMode: facilityProfile.isDemoMode,
    metrics: {
      emergencyCapacity: {
        label: 'Emergency Heat Trauma Beds',
        current: facilityProfile.emergencyCapacityBeds.value,
        total: facilityProfile.totalBeds.value,
        unit: 'beds',
        status: isCapacityEntered ? 'READY' : 'NOT ENTERED',
        note: isCapacityEntered ? 'Dedicated heatstroke resuscitation beds entered.' : 'Capacity not yet entered by facility.',
        provenance: facilityProfile.emergencyCapacityBeds.sourceType,
        isEntered: facilityProfile.emergencyCapacityBeds.isEntered,
      },
      staffReadiness: {
        label: 'ER Clinical & Nursing Roster',
        current: facilityProfile.staffReadinessPct.value,
        total: 100,
        unit: '% rostered',
        status: facilityProfile.staffReadinessPct.isEntered ? 'READY' : 'NOT ENTERED',
        note: facilityProfile.staffNotes,
        provenance: facilityProfile.staffReadinessPct.sourceType,
        isEntered: facilityProfile.staffReadinessPct.isEntered,
      },
      heatCarePreparedness: {
        label: 'Rapid Cooling & Cold Saline',
        current: facilityProfile.chilledSalineUnits.value,
        total: 100,
        unit: 'units',
        status: facilityProfile.heatPreparednessStatus.value,
        note: isCapacityEntered ? 'Cold saline infusion units stocked at 4°C.' : 'Awaiting clinical stock update.',
        provenance: facilityProfile.heatPreparednessStatus.sourceType,
        isEntered: facilityProfile.heatPreparednessStatus.isEntered,
      },
      availableCapacity: {
        label: 'Available ICU Heatstroke Reserves',
        current: facilityProfile.availableIcuBeds.value,
        total: facilityProfile.totalIcuBeds.value,
        unit: 'ICU beds',
        status: facilityProfile.availableIcuBeds.isEntered ? 'NEEDS ATTENTION' : 'NOT ENTERED',
        note: isCapacityEntered ? 'Critical surge capacity for altered mental status heatstroke.' : 'Not entered.',
        provenance: facilityProfile.availableIcuBeds.sourceType,
        isEntered: facilityProfile.availableIcuBeds.isEntered,
      },
      outreachReadiness: {
        label: '108 Ambulance Units',
        current: facilityProfile.availableAmbulances.value,
        total: facilityProfile.totalAmbulances.value,
        unit: 'ambulances',
        status: facilityProfile.outreachReadinessStatus.value,
        note: isCapacityEntered ? 'Equipped with cold packs & misting sprayers.' : 'Ambulance status not updated.',
        provenance: facilityProfile.availableAmbulances.sourceType,
        isEntered: facilityProfile.availableAmbulances.isEntered,
      },
    },
    checklist: operationalChecklist,
  };

  // 7. Alert and action only when the calculated risk category warrants it (no canned alert)
  const raised = todayOutlook && (todayOutlook.healthRisk === 'High' || todayOutlook.healthRisk === 'Critical');
  const activeAlert: HealthcareAlert | null = raised
    ? {
        id: `calc-${new Date().toISOString().slice(0, 10)}-${Math.round(lat * 100)}-${Math.round(lng * 100)}`,
        title: `Calculated heat-stress category: ${todayOutlook!.healthRisk}`,
        severity: todayOutlook!.healthRisk === 'Critical' ? 'Critical' : 'High',
        what: `WBGT ${todayOutlook!.wbgt !== null ? `${todayOutlook!.wbgt.toFixed(1)}°C` : 'N/A'} and UTCI ${todayOutlook!.utci !== null ? `${todayOutlook!.utci.toFixed(1)}°C` : 'N/A'} at forecast daily maximum (${todayOutlook!.tempMax}°C).`,
        where: resolvedLocationName,
        when: `Forecast for ${todayOutlook!.date}`,
        why: 'Category derived by the ThermaShield 360 WBGT/UTCI engine from Open-Meteo model data. This is not an official IMD warning.',
        recommendedAction: 'Review facility heat-illness readiness. No patient-demand estimate is available.',
        issuedAt: new Date().toISOString(),
        status: 'ACTIVE',
      }
    : null;

  const currentAction = raised
    ? {
        what: 'Review heat-illness readiness',
        where: facilityProfile.facilityName,
        when: `Forecast for ${todayOutlook!.date}`,
        why: `Calculated heat-stress category is ${todayOutlook!.healthRisk}`,
        status: 'Advisory',
      }
    : null;

  const now = new Date();
  const dateTimeStr =
    now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) +
    ' • ' +
    now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) +
    ' IST';

  const weatherStatus = (weather as any).dataStatus as string | undefined;

  return {
    organization: healthcareSettings.primaryOrganization,
    facilityName: facilityProfile.facilityName,
    facilityType: facilityProfile.facilityType,
    monitoredArea: healthcareSettings.primaryDistrict,
    dateTime: dateTimeStr,
    dataStatus: `Open-Meteo model analysis${weatherStatus ? ` (${weatherStatus})` : ''}; WBGT/UTCI calculated by ThermaShield 360. Not an IMD feed.`,
    provenance: {
      weather: 'LIVE API',
      healthRisk: 'MODELLED',
      hospitalizationRisk: 'UNAVAILABLE',
      mortalityRisk: 'UNAVAILABLE',
      facilities: 'LIVE API',
      facilityCapacity: capacityProvenance,
      readiness: isCapacityEntered ? (facilityProfile.isDemoMode ? 'DEMO / MODELLED' : 'FACILITY ENTERED') : 'UNAVAILABLE',
    },
    cards: {
      healthRisk: {
        title: '3–5 Day Heat-Stress Category',
        status: todayOutlook ? todayOutlook.healthRisk : 'Not available',
        level: todayOutlook ? todayOutlook.healthRisk : 'Not available',
        score: null,
        explanation: todayOutlook
          ? `Category from calculated WBGT/UTCI for today's forecast maximum.`
          : 'No validated forecast available.',
        badge: 'MODELLED',
      },
      hospitalizationRisk: {
        title: 'Hospitalization Risk',
        signal: 'Not available',
        trend: 'Not available',
        explanation: 'NOT AVAILABLE — no validated hospitalization model or admissions data source.',
        badge: 'UNAVAILABLE',
      },
      mortalityRiskSignal: {
        title: 'Mortality-Risk Signal',
        signal: 'Not available',
        trend: 'Not available',
        explanation: 'NOT AVAILABLE — no validated mortality model or vital-statistics source.',
        badge: 'UNAVAILABLE',
      },
      expectedPatientDemand: {
        title: 'Expected Patient Demand',
        demandLevel: null,
        estimatedPatientsPerDay: null,
        explanation: 'NOT AVAILABLE — requires validated facility presentation history.',
        badge: 'UNAVAILABLE',
      },
    },
    facilityProfile,
    fiveDayOutlook,
    diurnal: (weather.hourly || [])
      .filter((h) => h.hour >= 8 && h.hour <= 20 && h.hour % 2 === 0)
      .map((h) => ({ hour: h.hour, time: h.time, temp: h.temp, wbgt: h.wbgt, utci: h.utci, riskLevel: h.riskLevel })),
    highRiskAreas,
    facilityReadiness,
    demandCapacity,
    activeLocation: { name: resolvedLocationName, shortName: shortLocationName, lat, lng, isUserLocation },
    locationDemandDrivers,
    currentAction,
    activeAlert,
  };
}

export function getFacilityProfile(): FacilityProfileData {
  return facilityProfile;
}

export function updateFacilityProfile(
  updates: Partial<FacilityProfileData>,
  updatedBy = 'Medical Superintendent'
): FacilityProfileData {
  const timestamp = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST';

  // Strict field allowlist prevents mass assignment (e.g. overwriting isDemoMode, audit fields, or internal flags).
  const allowed: Partial<FacilityProfileData> = {};
  if (typeof updates.facilityName === 'string') allowed.facilityName = updates.facilityName.slice(0, 160);
  if (typeof updates.facilityType === 'string') allowed.facilityType = updates.facilityType.slice(0, 80);
  if (typeof updates.address === 'string') allowed.address = updates.address.slice(0, 240);
  if (typeof updates.contactPhone === 'string') allowed.contactPhone = updates.contactPhone.slice(0, 40);
  if (typeof updates.contactEmail === 'string') allowed.contactEmail = updates.contactEmail.slice(0, 120);
  if (typeof updates.medicalSuperintendent === 'string') allowed.medicalSuperintendent = updates.medicalSuperintendent.slice(0, 120);
  if (typeof updates.staffNotes === 'string') allowed.staffNotes = updates.staffNotes.slice(0, 500);
  const nextProfile = { ...facilityProfile, ...allowed };

  const wrapIfChanged = <T>(val: any, existingField: FacilityEnteredField<T>): FacilityEnteredField<T> => {
    if (val !== undefined && val !== null) {
      return {
        value: val,
        lastUpdated: timestamp,
        updatedBy,
        sourceType: 'FACILITY ENTERED',
        isEntered: true,
      };
    }
    return existingField;
  };

  if (updates.totalBeds !== undefined) {
    nextProfile.totalBeds = typeof updates.totalBeds === 'number'
      ? createField(updates.totalBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.totalBeds as any);
  }
  if (updates.occupiedBeds !== undefined) {
    nextProfile.occupiedBeds = typeof updates.occupiedBeds === 'number'
      ? createField(updates.occupiedBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.occupiedBeds as any);
  }
  if (updates.availableBeds !== undefined) {
    nextProfile.availableBeds = typeof updates.availableBeds === 'number'
      ? createField(updates.availableBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.availableBeds as any);
  }
  if (updates.totalIcuBeds !== undefined) {
    nextProfile.totalIcuBeds = typeof updates.totalIcuBeds === 'number'
      ? createField(updates.totalIcuBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.totalIcuBeds as any);
  }
  if (updates.availableIcuBeds !== undefined) {
    nextProfile.availableIcuBeds = typeof updates.availableIcuBeds === 'number'
      ? createField(updates.availableIcuBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.availableIcuBeds as any);
  }
  if (updates.emergencyCapacityBeds !== undefined) {
    nextProfile.emergencyCapacityBeds = typeof updates.emergencyCapacityBeds === 'number'
      ? createField(updates.emergencyCapacityBeds, true, updatedBy, 'FACILITY ENTERED')
      : (updates.emergencyCapacityBeds as any);
  }
  if (updates.totalAmbulances !== undefined) {
    nextProfile.totalAmbulances = typeof updates.totalAmbulances === 'number'
      ? createField(updates.totalAmbulances, true, updatedBy, 'FACILITY ENTERED')
      : (updates.totalAmbulances as any);
  }
  if (updates.availableAmbulances !== undefined) {
    nextProfile.availableAmbulances = typeof updates.availableAmbulances === 'number'
      ? createField(updates.availableAmbulances, true, updatedBy, 'FACILITY ENTERED')
      : (updates.availableAmbulances as any);
  }
  if (updates.coolingImmersionTanks !== undefined) {
    nextProfile.coolingImmersionTanks = typeof updates.coolingImmersionTanks === 'number'
      ? createField(updates.coolingImmersionTanks, true, updatedBy, 'FACILITY ENTERED')
      : (updates.coolingImmersionTanks as any);
  }
  if (updates.chilledSalineUnits !== undefined) {
    nextProfile.chilledSalineUnits = typeof updates.chilledSalineUnits === 'number'
      ? createField(updates.chilledSalineUnits, true, updatedBy, 'FACILITY ENTERED')
      : (updates.chilledSalineUnits as any);
  }
  if (updates.staffReadinessPct !== undefined) {
    nextProfile.staffReadinessPct = typeof updates.staffReadinessPct === 'number'
      ? createField(updates.staffReadinessPct, true, updatedBy, 'FACILITY ENTERED')
      : (updates.staffReadinessPct as any);
  }

  nextProfile.isEntered = true;
  nextProfile.isDemoMode = false;
  nextProfile.lastEvaluated = timestamp;
  nextProfile.updatedBy = updatedBy;

  facilityProfile = nextProfile;
  return facilityProfile;
}

export function toggleDemoMode(enableDemo: boolean): FacilityProfileData {
  const timestamp = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST';

  if (enableDemo) {
    facilityProfile = {
      facilityName: 'Sassoon General Hospital & Medical College (BJMC)',
      facilityType: 'Government Tertiary Teaching Hospital & Trauma Center',
      address: 'Station Road, Near Pune Railway Station, Pune 411001, Maharashtra',
      contactPhone: '+91 20 2612 8000',
      contactEmail: 'er-heatcell@bjmcpmc.gov.in',
      medicalSuperintendent: 'Dr. A. Deshmukh, MD (Medical Superintendent)',

      totalBeds: createField(1250, true, 'Sample Simulation', 'DEMO / MODELLED'),
      occupiedBeds: createField(1160, true, 'Sample Simulation', 'DEMO / MODELLED'),
      availableBeds: createField(90, true, 'Sample Simulation', 'DEMO / MODELLED'),
      totalIcuBeds: createField(60, true, 'Sample Simulation', 'DEMO / MODELLED'),
      availableIcuBeds: createField(8, true, 'Sample Simulation', 'DEMO / MODELLED'),
      emergencyCapacityBeds: createField(35, true, 'Sample Simulation', 'DEMO / MODELLED'),

      totalAmbulances: createField(20, true, 'Sample Simulation', 'DEMO / MODELLED'),
      availableAmbulances: createField(16, true, 'Sample Simulation', 'DEMO / MODELLED'),
      coolingImmersionTanks: createField(4, true, 'Sample Simulation', 'DEMO / MODELLED'),
      chilledSalineUnits: createField(250, true, 'Sample Simulation', 'DEMO / MODELLED'),

      staffReadinessPct: createField(92, true, 'Sample Simulation', 'DEMO / MODELLED'),
      staffNotes: 'Double triage nursing rotation activated for 11:30 AM – 4:30 PM peak heat window.',
      heatPreparednessStatus: createField('READY', true, 'Sample Simulation', 'DEMO / MODELLED'),
      emergencyPreparednessStatus: createField('READY', true, 'Sample Simulation', 'DEMO / MODELLED'),
      outreachReadinessStatus: createField('READY', true, 'Sample Simulation', 'DEMO / MODELLED'),
      coolingSupportReadinessStatus: createField('READY', true, 'Sample Simulation', 'DEMO / MODELLED'),

      lastEvaluated: timestamp,
      updatedBy: 'DEMO / MODELLED SIMULATION',
      isEntered: true,
      isDemoMode: true,
    };
    operationalChecklist = operationalChecklist.map((c) => ({ ...c, isReady: true }));
  } else {
    // Reset to unentered
    facilityProfile = {
      facilityName: 'Sassoon General Hospital & Medical College (BJMC)',
      facilityType: 'Government Tertiary Teaching Hospital & Trauma Center',
      address: 'Station Road, Near Pune Railway Station, Pune 411001, Maharashtra',
      contactPhone: '+91 20 2612 8000',
      contactEmail: 'er-heatcell@bjmcpmc.gov.in',
      medicalSuperintendent: 'Dr. A. Deshmukh, MD (Medical Superintendent)',

      totalBeds: createField<number | null>(null, false),
      occupiedBeds: createField<number | null>(null, false),
      availableBeds: createField<number | null>(null, false),
      totalIcuBeds: createField<number | null>(null, false),
      availableIcuBeds: createField<number | null>(null, false),
      emergencyCapacityBeds: createField<number | null>(null, false),

      totalAmbulances: createField<number | null>(null, false),
      availableAmbulances: createField<number | null>(null, false),
      coolingImmersionTanks: createField<number | null>(null, false),
      chilledSalineUnits: createField<number | null>(null, false),

      staffReadinessPct: createField<number | null>(null, false),
      staffNotes: 'Awaiting daily clinical roster confirmation from nursing supervisor.',
      heatPreparednessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
      emergencyPreparednessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
      outreachReadinessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),
      coolingSupportReadinessStatus: createField<'READY' | 'NEEDS ATTENTION' | 'CRITICAL' | 'NOT ENTERED'>('NOT ENTERED', false),

      lastEvaluated: 'Awaiting update',
      updatedBy: 'Awaiting entry',
      isEntered: false,
      isDemoMode: false,
    };
    operationalChecklist = operationalChecklist.map((c) => ({ ...c, isReady: false }));
  }

  return facilityProfile;
}

export function toggleChecklistItem(id: string, isReady: boolean) {
  operationalChecklist = operationalChecklist.map((c) => (c.id === id ? { ...c, isReady } : c));
  return operationalChecklist;
}

export function getHealthcareSettings(): HealthcareSettings {
  return healthcareSettings;
}

export function updateHealthcareSettings(updates: Partial<HealthcareSettings>): HealthcareSettings {
  const safe: Partial<HealthcareSettings> = {};
  if (typeof updates.facilityName === 'string') safe.facilityName = updates.facilityName.slice(0, 160);
  if (typeof updates.primaryOrganization === 'string') safe.primaryOrganization = updates.primaryOrganization.slice(0, 160);
  if (typeof updates.primaryDistrict === 'string') safe.primaryDistrict = updates.primaryDistrict.slice(0, 120);
  if (typeof updates.temperatureThresholdCelsius === 'number' && Number.isFinite(updates.temperatureThresholdCelsius)) {
    safe.temperatureThresholdCelsius = Math.min(55, Math.max(25, updates.temperatureThresholdCelsius));
  }
  if (typeof updates.wbgtWarningThreshold === 'number' && Number.isFinite(updates.wbgtWarningThreshold)) {
    safe.wbgtWarningThreshold = Math.min(40, Math.max(20, updates.wbgtWarningThreshold));
  }
  if (typeof updates.alertDispatchPhone === 'string') safe.alertDispatchPhone = updates.alertDispatchPhone.slice(0, 40);
  if (typeof updates.autoNotifyERStaff === 'boolean') safe.autoNotifyERStaff = updates.autoNotifyERStaff;
  if (typeof updates.preferredWeatherSource === 'string') safe.preferredWeatherSource = updates.preferredWeatherSource.slice(0, 80);
  if (typeof updates.dataFreshnessMinutes === 'number' && Number.isFinite(updates.dataFreshnessMinutes)) {
    safe.dataFreshnessMinutes = Math.min(120, Math.max(5, Math.round(updates.dataFreshnessMinutes)));
  }
  healthcareSettings = {
    ...healthcareSettings,
    ...safe,
  };
  return healthcareSettings;
}
