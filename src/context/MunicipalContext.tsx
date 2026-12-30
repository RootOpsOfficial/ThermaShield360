import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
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

interface MunicipalContextType {
  activeMunicipalPage: MunicipalNavPage;
  setActiveMunicipalPage: (page: MunicipalNavPage) => void;
  summary: MunicipalSummary | null;
  wards: MunicipalWardData[];
  selectedWard: MunicipalWardData | null;
  setSelectedWard: (ward: MunicipalWardData | null) => void;
  actions: MunicipalActionItem[];
  updateActionStatus: (id: string, status: MunicipalActionItem['status']) => Promise<void>;
  resources: ProtectionResourceItem[];
  alerts: MunicipalAlertItem[];
  broadcastAlert: (alert: Omit<MunicipalAlertItem, 'id'>) => Promise<void>;
  isDetailModalOpen: boolean;
  setIsDetailModalOpen: (open: boolean) => void;
  isRefreshing: boolean;
  apiError?: string | null;
  refreshMunicipalData: () => Promise<void>;
}

const MunicipalContext = createContext<MunicipalContextType | undefined>(undefined);

export const MunicipalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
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
  const [apiError, setApiError] = useState<string | null>(null);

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
    try {
      setIsRefreshing(true);
      setApiError(null);
      const parseOkJson = async (res: Response) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      };
      const [sumRes, wardsRes, actRes, resRes, alertRes] = await Promise.all([
        fetch('/api/municipal/summary').then(parseOkJson),
        fetch('/api/municipal/wards').then(parseOkJson),
        fetch('/api/municipal/actions').then(parseOkJson),
        fetch('/api/municipal/resources').then(parseOkJson),
        fetch('/api/municipal/alerts').then(parseOkJson),
      ]);

      if (sumRes && !sumRes.error) {
        setSummary(sumRes);
      }
      if (Array.isArray(wardsRes)) {
        setWards(wardsRes);
        // Default selected ward to highest risk if not selected
        setSelectedWard((prev) => prev || (wardsRes.length > 0 ? wardsRes[0] : null));
      }
      if (Array.isArray(actRes)) {
        setActions(actRes);
      }
      if (Array.isArray(resRes)) {
        setResources(resRes);
      }
      if (Array.isArray(alertRes)) {
        setAlerts(alertRes);
      }
    } catch (err: any) {
      console.error('Failed to load municipal data:', err);
      setApiError(err?.message || 'Failed to load municipal workspace data.');
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || workspace !== 'municipal') return;
    fetchMunicipalData();
  }, [isAuthenticated, workspace, fetchMunicipalData]);

  const updateActionStatus = useCallback(async (id: string, status: MunicipalActionItem['status']) => {
    setApiError(null);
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
  }, [getAuthHeaders]);

  const broadcastAlert = useCallback(async (alert: Omit<MunicipalAlertItem, 'id'>) => {
    setApiError(null);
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
  }, [getAuthHeaders]);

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
