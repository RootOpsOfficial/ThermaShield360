export interface GoogleAirQualityRawData {
  dateTime: string;
  regionCode: string;
  indexes: Array<{
    code: string;
    displayName: string;
    aqi: number;
    aqiDisplay: string;
    color: { red?: number; green?: number; blue?: number };
    category: string;
    dominantPollutant: string;
  }>;
  pollutants: Array<{
    code: string;
    displayName: string;
    fullName: string;
    concentration: { value: number; units: string };
  }>;
}

export type GoogleServiceTelemetryStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';

export interface GoogleServiceTelemetryEntry {
  status: GoogleServiceTelemetryStatus;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastHttpStatus: number | null;
  lastError: string | null;
}

export interface GoogleMapsGisData {
  serviceStatus: 'OK' | 'FALLBACK';
  apiKeyConfigured: boolean;
  /** True ONLY when real request telemetry has confirmed availability. */
  geocodingAvailable: boolean;
  placesAvailable: boolean;
  routesAvailable: boolean;
  cartoBasemapStatus: 'AVAILABLE' | 'OFFLINE';
  puneWardGeoJsonAvailable: boolean;
  serviceTelemetry?: {
    geocoding: GoogleServiceTelemetryEntry;
    places: GoogleServiceTelemetryEntry;
    routes: GoogleServiceTelemetryEntry;
  };
}
