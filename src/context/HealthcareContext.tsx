import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext.js';
import { useWorkspace } from './WorkspaceContext.js';
import { supabase } from '../lib/supabase.js';
import {
  HealthcareNavPage,
  HealthcareSummary,
  HealthcareRiskArea,
  HealthcareFacilityReadiness,
  HealthcareSettings,
  FacilityProfileData,
  HealthcareLocationDemandDrivers,
} from '../types/healthcare.js';

export interface ActiveLocationState {
  name: string;
  shortName: string;
  lat: number;
  lng: number;
  isUserLocation: boolean;
}

interface HealthcareContextType {
  activeHealthcarePage: HealthcareNavPage;
  setActiveHealthcarePage: (page: HealthcareNavPage) => void;
  summary: HealthcareSummary | null;
  facilityProfile: FacilityProfileData | null;
  selectedRiskArea: HealthcareRiskArea | null;
  setSelectedRiskArea: (area: HealthcareRiskArea | null) => void;
  currentLocation: ActiveLocationState;
  setLocation: (loc: { name: string; shortName?: string; lat: number; lng: number; isUserLocation?: boolean }) => Promise<void>;
  detectUserGpsLocation: () => Promise<void>;
  isLocatingGps: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  apiError: string | null;
  userRole: 'authorized' | 'readonly';
  setUserRole: (role: 'authorized' | 'readonly') => void;
  refreshHealthcareData: () => Promise<void>;
  updateFacilityProfile: (updates: Partial<FacilityProfileData>, updatedBy?: string) => Promise<void>;
  toggleDemoMode: (enable: boolean) => Promise<void>;
  toggleChecklistItem: (id: string, isReady: boolean) => Promise<void>;
  settings: HealthcareSettings | null;
  updateSettings: (updates: Partial<HealthcareSettings>) => Promise<void>;
}

const HealthcareContext = createContext<HealthcareContextType | undefined>(undefined);

export const HealthcareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { workspace } = useWorkspace();
  const [activeHealthcarePage, setActiveHealthcarePageState] = useState<HealthcareNavPage>('command-center');
  const [summary, setSummary] = useState<HealthcareSummary | null>(null);
  const [facilityProfile, setFacilityProfile] = useState<FacilityProfileData | null>(null);
  const [selectedRiskArea, setSelectedRiskArea] = useState<HealthcareRiskArea | null>(null);
  const [settings, setSettings] = useState<HealthcareSettings | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'authorized' | 'readonly'>('authorized');
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);

  const [currentLocation, setCurrentLocation] = useState<ActiveLocationState>({
    name: 'No location selected',
    shortName: 'Select location',
    lat: NaN,
    lng: NaN,
    isUserLocation: false,
  });

  const setActiveHealthcarePage = useCallback((page: HealthcareNavPage) => {
    setActiveHealthcarePageState(page);
  }, []);

  const fetchHealthcareData = useCallback(async (
    isSilent = false,
    targetLat?: number,
    targetLng?: number,
    locationQuery?: string,
    isUserLocation = false
  ) => {
    if (!isSilent) setIsLoading(true);
    else setIsRefreshing(true);
    setApiError(null);

    try {
      const lat = targetLat !== undefined ? targetLat : currentLocation.lat;
      const lng = targetLng !== undefined ? targetLng : currentLocation.lng;
      const q = locationQuery !== undefined ? locationQuery : currentLocation.name;

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        const [profRes, settRes] = await Promise.all([
          fetch('/api/healthcare/workspace/profile'),
          fetch('/api/healthcare/workspace/settings'),
        ]);
        if (profRes.ok) setFacilityProfile(await profRes.json());
        if (settRes.ok) setSettings(await settRes.json());
        setSummary(null);
        setSelectedRiskArea(null);
        return;
      }

      const summaryUrl = `/api/healthcare/workspace/summary?lat=${lat}&lng=${lng}&q=${encodeURIComponent(q)}&isUserLocation=${isUserLocation ? 'true' : 'false'}`;

      const [sumRes, profRes, settRes] = await Promise.all([
        fetch(summaryUrl),
        fetch('/api/healthcare/workspace/profile'),
        fetch('/api/healthcare/workspace/settings'),
      ]);

      if (sumRes.ok) {
        const sumData: HealthcareSummary = await sumRes.json();
        setSummary(sumData);
        setSelectedRiskArea(sumData.highRiskAreas && sumData.highRiskAreas.length > 0 ? sumData.highRiskAreas[0] : null);
        if (sumData.activeLocation) {
          setCurrentLocation({
            name: sumData.activeLocation.name,
            shortName: sumData.activeLocation.shortName,
            lat: sumData.activeLocation.lat,
            lng: sumData.activeLocation.lng,
            isUserLocation: Boolean(sumData.activeLocation.isUserLocation),
          });
        }
      } else {
        throw new Error(`Server returned HTTP ${sumRes.status}`);
      }

      if (profRes.ok) {
        const profData = await profRes.json();
        setFacilityProfile(profData);
      }

      if (settRes.ok) {
        const settData = await settRes.json();
        setSettings(settData);
      }
    } catch (err: any) {
      console.error('Failed to load healthcare workspace data:', err);
      setApiError('Live healthcare telemetry is currently unavailable. Please retry when backend connectivity is restored.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentLocation.lat, currentLocation.lng, currentLocation.name]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (!supabase) return { 'Content-Type': 'application/json' };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      return token
        ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json' };
    } catch {
      return { 'Content-Type': 'application/json' };
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || workspace !== 'healthcare') return;
    fetchHealthcareData(false);
  }, [isAuthenticated, workspace]);

  const setLocation = useCallback(async (loc: {
    name: string;
    shortName?: string;
    lat: number;
    lng: number;
    isUserLocation?: boolean;
  }) => {
    const isUser = Boolean(loc.isUserLocation);
    const short = loc.shortName || loc.name.split(',')[0].trim();
    setCurrentLocation({
      name: loc.name,
      shortName: short,
      lat: loc.lat,
      lng: loc.lng,
      isUserLocation: isUser,
    });
    await fetchHealthcareData(true, loc.lat, loc.lng, loc.name, isUser);
  }, [fetchHealthcareData]);

  const detectUserGpsLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setApiError('GPS location is not supported by your browser.');
      return;
    }

    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        try {
          // Check heat & location info via server
          const res = await fetch(`/api/healthcare/location-heat-check?lat=${lat}&lng=${lng}&isUserLocation=true`);
          if (res.ok) {
            const data = await res.json();
            await setLocation({
              name: data.location.name,
              shortName: data.location.shortName,
              lat,
              lng,
              isUserLocation: true,
            });
          } else {
            await setLocation({
              name: `My GPS Location (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E)`,
              shortName: 'My GPS Location',
              lat,
              lng,
              isUserLocation: true,
            });
          }
        } catch (e) {
          await setLocation({
            name: `My GPS Location (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E)`,
            shortName: 'My GPS Location',
            lat,
            lng,
            isUserLocation: true,
          });
        } finally {
          setIsLocatingGps(false);
        }
      },
      (err) => {
        setIsLocatingGps(false);
        setApiError('Unable to retrieve your GPS location. Please check browser permissions.');
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  }, [setLocation]);

  const updateFacilityProfile = useCallback(async (updates: Partial<FacilityProfileData>, updatedBy = 'Dr. A. Deshmukh (Medical Superintendent)') => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/healthcare/workspace/profile', {
        method: 'POST',
        headers,
        body: JSON.stringify({ updates, updatedBy }),
      });
      if (res.ok) {
        const updated = await res.json();
        setFacilityProfile(updated);
        // Refresh summary to recalculate demand vs capacity
        await fetchHealthcareData(true);
      } else {
        const errBody = await res.json().catch(() => null);
        setApiError(errBody?.error || `Failed to update facility profile (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error('Failed to update facility profile:', err);
      setApiError(err instanceof Error ? err.message : 'Network error updating facility profile.');
    }
  }, [getAuthHeaders, fetchHealthcareData]);

  const toggleDemoMode = useCallback(async (enable: boolean) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/healthcare/workspace/demo-toggle', {
        method: 'POST',
        headers,
        body: JSON.stringify({ enableDemo: enable }),
      });
      if (res.ok) {
        const updated = await res.json();
        setFacilityProfile(updated);
        await fetchHealthcareData(true);
      } else {
        const errBody = await res.json().catch(() => null);
        setApiError(errBody?.error || `Failed to toggle demo mode (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error('Failed to toggle demo mode:', err);
      setApiError(err instanceof Error ? err.message : 'Network error toggling demo mode.');
    }
  }, [getAuthHeaders, fetchHealthcareData]);

  const toggleChecklistItem = useCallback(async (id: string, isReady: boolean) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/healthcare/workspace/readiness/checklist', {
        method: 'POST',
        headers,
        body: JSON.stringify({ id, isReady }),
      });
      if (res.ok) {
        await fetchHealthcareData(true);
      } else {
        const errBody = await res.json().catch(() => null);
        setApiError(errBody?.error || `Failed to update checklist item (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error('Failed to update checklist item:', err);
      setApiError(err instanceof Error ? err.message : 'Network error updating checklist item.');
    }
  }, [getAuthHeaders, fetchHealthcareData]);

  const updateSettings = useCallback(async (updates: Partial<HealthcareSettings>) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/healthcare/workspace/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const saved = await res.json();
        setSettings(saved);
      } else {
        const errBody = await res.json().catch(() => null);
        setApiError(errBody?.error || `Failed to save healthcare settings (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
    }
  }, [getAuthHeaders]);

  const refreshHealthcareData = useCallback(() => fetchHealthcareData(true), [fetchHealthcareData]);

  const contextValue = useMemo<HealthcareContextType>(
    () => ({
      activeHealthcarePage,
      setActiveHealthcarePage,
      summary,
      facilityProfile,
      selectedRiskArea,
      setSelectedRiskArea,
      currentLocation,
      setLocation,
      detectUserGpsLocation,
      isLocatingGps,
      isLoading,
      isRefreshing,
      apiError,
      userRole,
      setUserRole,
      refreshHealthcareData,
      updateFacilityProfile,
      toggleDemoMode,
      toggleChecklistItem,
      settings,
      updateSettings,
    }),
    [
      activeHealthcarePage,
      setActiveHealthcarePage,
      summary,
      facilityProfile,
      selectedRiskArea,
      currentLocation,
      setLocation,
      detectUserGpsLocation,
      isLocatingGps,
      isLoading,
      isRefreshing,
      apiError,
      userRole,
      refreshHealthcareData,
      updateFacilityProfile,
      toggleDemoMode,
      toggleChecklistItem,
      settings,
      updateSettings,
    ]
  );

  return (
    <HealthcareContext.Provider value={contextValue}>
      {children}
    </HealthcareContext.Provider>
  );
};

export const useHealthcare = () => {
  const context = useContext(HealthcareContext);
  if (!context) {
    throw new Error('useHealthcare must be used within a HealthcareProvider');
  }
  return context;
};
