import { useEffect, useState } from 'react';

export type MapEngineChoice = 'google' | 'osm';

let globalGoogleAuthFailed = false;
let authHookInstalled = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

/**
 * Marks Google Maps as failed globally (e.g. invalid key, billing/quota error, or blocked script)
 * so every interactive map falls back cleanly to OpenStreetMap / Leaflet.
 */
export function markGoogleMapsFailed(): void {
  if (globalGoogleAuthFailed) return;
  globalGoogleAuthFailed = true;
  notifyListeners();
}

function ensureAuthFailureListener(): void {
  if (typeof window === 'undefined' || authHookInstalled) return;
  authHookInstalled = true;
  const prev = (window as any).gm_authFailure;
  (window as any).gm_authFailure = () => {
    markGoogleMapsFailed();
    if (typeof prev === 'function') prev();
  };
}

export function getGoogleMapsApiKey(): string {
  const raw = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function useGoogleMapsStatus(): {
  apiKey: string;
  hasKey: boolean;
  failed: boolean;
  canUseGoogle: boolean;
  defaultEngine: MapEngineChoice;
} {
  const apiKey = getGoogleMapsApiKey();
  const hasKey = apiKey.length > 0;
  const [failed, setFailed] = useState<boolean>(globalGoogleAuthFailed);

  useEffect(() => {
    ensureAuthFailureListener();
    const sync = () => setFailed(globalGoogleAuthFailed);
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const canUseGoogle = hasKey && !failed;
  return {
    apiKey,
    hasKey,
    failed,
    canUseGoogle,
    defaultEngine: canUseGoogle ? 'google' : 'osm',
  };
}
