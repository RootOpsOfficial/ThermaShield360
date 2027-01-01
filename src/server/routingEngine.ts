/**
 * Route generation.
 *
 * Previous versions contained a synthetic fallback (curved fake paths, fixed canopy percentages 15/48/68,
 * fixed heat scores, a static list of "protection points", and canned temperature-saving text). All of that
 * has been removed. Routes now come only from Google Routes API; when unavailable the caller receives a
 * DataUnavailableError (HTTP 503) and the client shows "not available".
 */
import { computeRoutesGoogle, RouteAssessmentResult } from './googleRoutesService.js';
import { RiskLevel } from './types.js';

export interface RoutePoint {
  lat: number;
  lng: number;
  label?: string;
}

export async function generateRoutes(
  origin: RoutePoint,
  destination: RoutePoint,
  ambientRisk: RiskLevel,
  ambientWbgtC?: number | null
): Promise<RouteAssessmentResult> {
  return computeRoutesGoogle({ origin, destination, travelMode: 'WALK', ambientRisk, ambientWbgtC });
}
