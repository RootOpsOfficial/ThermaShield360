import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from './AuthContext.js';
import { useWorkspace } from './WorkspaceContext.js';
import { supabase } from '../lib/supabase.js';
import {
  MunicipalNavPage,
  MunicipalSummary,
  MunicipalWardData,
  MunicipalActionItem,
  ProtectionResourceItem,
  MunicipalAlertItem,
} from '../types/municipal.js';

export const MUNICIPAL_READ_ONLY_NOTICE =
  'Judge Preview is read-only — sign in with an approved municipal account to save changes.';

interface MunicipalContextType {
  activeMunicipalPage: MunicipalNavPage;
  setActiveMunicipalPage: (page: MunicipalNavPage) => void;
  summary: MunicipalSummary | null;
  wards: MunicipalWardData[];
  selectedWard: MunicipalWardData | null;
  setSelectedWard: (ward: MunicipalWardData | null) => void;
  actions: MunicipalActionItem[];
  updateActionStatus: (id: string, status: MunicipalActionItem['status']) => Promise<boolean>;
  resources: ProtectionResourceItem[];
  alerts: MunicipalAlertItem[];
  broadcastAlert: (alert: Omit<MunicipalAlertItem, 'id'>) => Promise<boolean>;
  isDetailModalOpen: boolean;
  setIsDetailModalOpen: (open: boolean) => void;
  isRefreshing: boolean;
  isJudgePreview: boolean;
  readOnlyNotice: string | null;
  clearReadOnlyNotice: () => void;
  apiError?: string | null;
  refreshMunicipalData: () => Promise<void>;
}

const MunicipalContext = createContext<MunicipalContextType | undefined>(undefined);

export const MunicipalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isJudgePreview } = useAuth();
  const { workspace } = useWorkspace();
  const [activeMunicipalPage, setActiveMunicipalPage] = useState<MunicipalNavPage>('command-center');
  const [summary, setSummary] = useState<MunicipalSummary | null>(null);
  const [wards, setWards] = useState<MunicipalWardData[]>([]);
  const [selectedWard, setSelectedWard] = useState<MunicipalWardData | null>(null);
  const [actions, setActions] = useState<MunicipalActionItem[]>([]);
  const [resources, setResources] = useState<ProtectionResourceItem[]>([]);
  const [alerts, setAlerts] = useState<MunicipalAlertItem[]>([]);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [readOnlyNotice, setReadOnlyNotice] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const fetchRequestIdRef = useRef<number>(0);

  const clearReadOnlyNotice = useCallback(() => setReadOnlyNotice(null), []);

  useEffect(() => {
    if (!isJudgePreview) {
      setReadOnlyNotice(null);
    }
  }, [isJudgePreview]);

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

  const fetchMunicipalData = useCallback(async () => {
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
    }
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const requestId = ++fetchRequestIdRef.current;
    const { signal } = controller;

    try {
      setIsRefreshing(true);
      setApiError(null);
      const parseOkJson = async (res: Response) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      };
      const endpoints = [
        { name: 'summary', url: '/api/municipal/summary' },
        { name: 'wards', url: '/api/municipal/wards' },
        { name: 'actions', url: '/api/municipal/actions' },
        { name: 'resources', url: '/api/municipal/resources' },
        { name: 'alerts', url: '/api/municipal/alerts' },
      ];
      const [sumSettled, wardsSettled, actSettled, resSettled, alertSettled] = await Promise.allSettled(
        endpoints.map((ep) => fetch(ep.url, { signal }).then(parseOkJson))
      );

      if (signal.aborted || requestId !== fetchRequestIdRef.current) return;

      const failures: string[] = [];

      if (sumSettled.status === 'fulfilled') {
        if (sumSettled.value && !sumSettled.value.error) {
          setSummary(sumSettled.value);
        } else {
          failures.push('summary');
        }
      } else {
        failures.push('summary');
      }

      if (wardsSettled.status === 'fulfilled' && Array.isArray(wardsSettled.value)) {
        const wardsRes = wardsSettled.value;
        setWards(wardsRes);
        // Default selected ward to highest risk if not selected
        setSelectedWard((prev) => prev || (wardsRes.length > 0 ? wardsRes[0] : null));
      } else {
        failures.push('wards');
      }

      if (actSettled.status === 'fulfilled' && Array.isArray(actSettled.value)) {
        setActions(actSettled.value);
      } else {
        failures.push('actions');
      }

      if (resSettled.status === 'fulfilled' && Array.isArray(resSettled.value)) {
        setResources(resSettled.value);
      } else {
        failures.push('resources');
      }

      if (alertSettled.status === 'fulfilled' && Array.isArray(alertSettled.value)) {
        setAlerts(alertSettled.value);
      } else {
        failures.push('alerts');
      }

      if (failures.length > 0) {
        setApiError(`Some municipal feeds are unavailable: ${failures.join(', ')}.`);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal.aborted || requestId !== fetchRequestIdRef.current) return;
      console.error('Failed to load municipal data:', err);
      setApiError(err?.message || 'Failed to load municipal workspace data.');
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || workspace !== 'municipal') return;
    fetchMunicipalData();
  }, [isAuthenticated, workspace, fetchMunicipalData]);

  const updateActionStatus = useCallback(async (id: string, status: MunicipalActionItem['status']): Promise<boolean> => {
    setApiError(null);
    if (isJudgePreview) {
      setReadOnlyNotice(MUNICIPAL_READ_ONLY_NOTICE);
      return false;
    }
    setReadOnlyNotice(null);
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/municipal/actions/${id}/status`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const msg = errBody?.error || `Failed to update action status (HTTP ${res.status})`;
      setApiError(msg);
      throw new Error(msg);
    }
    const updated = await res.json();
    setActions((prev) => prev.map((a) => (a.id === id ? updated : a)));
    return true;
  }, [getAuthHeaders, isJudgePreview]);

  const broadcastAlert = useCallback(async (alert: Omit<MunicipalAlertItem, 'id'>): Promise<boolean> => {
    setApiError(null);
    if (isJudgePreview) {
      setReadOnlyNotice(MUNICIPAL_READ_ONLY_NOTICE);
      return false;
    }
    setReadOnlyNotice(null);
    const headers = await getAuthHeaders();
    const res = await fetch('/api/municipal/alerts', {
      method: 'POST',
      headers,
      body: JSON.stringify(alert),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const msg = errBody?.error || `Failed to broadcast alert (HTTP ${res.status})`;
      setApiError(msg);
      throw new Error(msg);
    }
    const created = await res.json();
    setAlerts((prev) => [created, ...prev]);
    return true;
  }, [getAuthHeaders, isJudgePreview]);

  const contextValue = useMemo<MunicipalContextType>(
    () => ({
      activeMunicipalPage,
      setActiveMunicipalPage,
      summary,
      wards,
      selectedWard,
      setSelectedWard,
      actions,
      updateActionStatus,
      resources,
      alerts,
      broadcastAlert,
      isDetailModalOpen,
      setIsDetailModalOpen,
      isRefreshing,
      isJudgePreview,
      readOnlyNotice,
      clearReadOnlyNotice,
      apiError,
      refreshMunicipalData: fetchMunicipalData,
    }),
    [
      activeMunicipalPage,
      summary,
      wards,
      selectedWard,
      actions,
      updateActionStatus,
      resources,
      alerts,
      broadcastAlert,
      isDetailModalOpen,
      isRefreshing,
      isJudgePreview,
      readOnlyNotice,
      clearReadOnlyNotice,
      apiError,
      fetchMunicipalData,
    ]
  );

  return (
    <MunicipalContext.Provider value={contextValue}>
      {children}
    </MunicipalContext.Provider>
  );
};

export const useMunicipal = () => {
  const context = useContext(MunicipalContext);
  if (!context) {
    throw new Error('useMunicipal must be used within a MunicipalProvider');
  }
  return context;
};
