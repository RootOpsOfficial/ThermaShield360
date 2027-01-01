import React from 'react';
import { Globe2, Map as MapIcon } from 'lucide-react';
import type { MapEngineChoice } from '../../lib/useGoogleMapsStatus.js';

interface MapEngineToggleProps {
  value: MapEngineChoice;
  onChange: (next: MapEngineChoice) => void;
  googleAvailable: boolean;
  googleFailed?: boolean;
  compact?: boolean;
}

export const MapEngineToggle: React.FC<MapEngineToggleProps> = ({
  value,
  onChange,
  googleAvailable,
  googleFailed = false,
  compact = false,
}) => {
  const effectiveGoogleTitle = googleAvailable
    ? 'Switch to Google Maps'
    : googleFailed
    ? 'Google Maps failed to load — showing OpenStreetMap fallback'
    : 'Google Maps key not configured — add VITE_GOOGLE_MAPS_API_KEY to enable';

  return (
    <div
      className="inline-flex items-center bg-slate-200/80 p-0.5 rounded-xl border border-black/5 gap-0.5 shrink-0"
      role="group"
      aria-label="Map provider switcher"
    >
      <button
        type="button"
        onClick={() => onChange('osm')}
        title="Switch to free OpenStreetMap (Leaflet — default)"
        className={`inline-flex items-center gap-1 rounded-lg font-bold transition-all cursor-pointer ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
        } ${
          value === 'osm' || !googleAvailable
            ? 'bg-slate-900 text-white shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <MapIcon className="w-3 h-3 shrink-0" />
        <span>OpenStreetMap</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('google')}
        title={effectiveGoogleTitle}
        className={`inline-flex items-center gap-1 rounded-lg font-bold transition-all cursor-pointer ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
        } ${
          value === 'google' && googleAvailable
            ? 'bg-blue-600 text-white shadow-xs'
            : googleAvailable
            ? 'text-slate-600 hover:text-slate-900'
            : 'text-slate-400 hover:text-slate-600'
        }`}
      >
        <Globe2 className="w-3 h-3 shrink-0" />
        <span>Google Maps</span>
      </button>
    </div>
  );
};
