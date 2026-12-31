import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import { LocalRiskMapResponse, LocalRiskMapAreaFeature, RiskLevel } from '../types.js';
import {
  ZoomIn,
  ZoomOut,
  RefreshCw,
  AlertTriangle,
  Navigation,
  Layers,
  MapPin,
} from 'lucide-react';

interface LocalHeatRiskMapProps {
  initialLat?: number;
  initialLon?: number;
  onSelectWardId?: (wardId: string) => void;
}

interface HeatmapCell {
  id: string;
  lat: number;
  lng: number;
  temp: number | null;
  wbgt: number | null;
  utci: number | null;
  heatIndex: number | null;
  riskScore: number | null;
  riskLevel: string;
}

interface HeatmapPayload {
  cells: HeatmapCell[];
  sourceAttribution?: string;
  timestamp?: string;
}

type BasemapMode = 'light' | 'satellite' | 'dark';

function featureCentroid(feature: LocalRiskMapAreaFeature): [number, number] | null {
  const geom = feature.geometry as any;
  if (!geom || !geom.coordinates) return null;
  if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    return [geom.coordinates[1], geom.coordinates[0]];
  }
  const ring =
    geom.type === 'Polygon'
      ? geom.coordinates[0]
      : geom.type === 'MultiPolygon'
      ? geom.coordinates[0]?.[0]
      : null;
  if (!Array.isArray(ring) || ring.length === 0) return null;
  let sumLat = 0;
  let sumLng = 0;
  let count = 0;
  for (const pt of ring) {
    if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      sumLng += pt[0];
      sumLat += pt[1];
      count++;
    }
  }
  return count > 0 ? [sumLat / count, sumLng / count] : null;
}

function colorForRatio(ratio: number): { r: number; g: number; b: number } {
  const t = Math.max(0, Math.min(1, ratio));
  if (t < 0.25) {
    const k = t / 0.25;
    return {
      r: Math.round(34 + k * (234 - 34)),
      g: Math.round(197 + k * (179 - 197)),
      b: Math.round(94 + k * (8 - 94)),
    };
  }
  if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    return {
      r: Math.round(234 + k * (249 - 234)),
      g: Math.round(179 - k * (179 - 115)),
      b: Math.round(8 + k * (22 - 8)),
    };
  }
  if (t < 0.8) {
    const k = (t - 0.55) / 0.25;
    return {
      r: Math.round(249 - k * (249 - 220)),
      g: Math.round(115 - k * (115 - 38)),
      b: Math.round(22 + k * (38 - 22)),
    };
  }
  const k = (t - 0.8) / 0.2;
  return {
    r: Math.round(220 - k * (220 - 126)),
    g: Math.round(38 - k * 4),
    b: Math.round(38 + k * (206 - 38)),
  };
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const LocalHeatRiskMap: React.FC<LocalHeatRiskMapProps> = ({
  initialLat,
  initialLon,
  onSelectWardId,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const heatAbortRef = useRef<AbortController | null>(null);
  const panTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drawHeatmapRef = useRef<() => void>(() => {});

  const hasInitialCoords =
    typeof initialLat === 'number' &&
    typeof initialLon === 'number' &&
    Number.isFinite(initialLat) &&
    Number.isFinite(initialLon) &&
    (initialLat !== 0 || initialLon !== 0);

  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    hasInitialCoords ? { lat: initialLat as number, lon: initialLon as number } : null
  );
  const [mapData, setMapData] = useState<LocalRiskMapResponse | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapPayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedArea, setSelectedArea] = useState<LocalRiskMapAreaFeature['properties'] | null>(null);

  const [basemap, setBasemap] = useState<BasemapMode>('light');
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [showWardMarkers, setShowWardMarkers] = useState<boolean>(true);

  const [gpsStatus, setGpsStatus] = useState<'requesting' | 'granted' | 'denied' | 'unavailable' | 'idle'>('idle');
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);

  const getRiskColors = (level: RiskLevel | string) => {
    switch (level) {
      case 'Extreme':
      case 'Critical':
        return { stroke: '#DC2626', fill: '#EF4444', dot: '#DC2626', bg: '#FEF2F2', text: '#991B1B' };
      case 'High':
        return { stroke: '#EA580C', fill: '#F97316', dot: '#EA580C', bg: '#FFF7ED', text: '#9A3412' };
      case 'Moderate':
        return { stroke: '#CA8A04', fill: '#EAB308', dot: '#D97706', bg: '#FEFCE8', text: '#854D0E' };
      default:
        return { stroke: '#16A34A', fill: '#22C55E', dot: '#16A34A', bg: '#F0FDF4', text: '#166534' };
    }
  };

  const getTileConfig = (mode: BasemapMode) => {
    const rawCartoKey = (import.meta as any).env?.VITE_CARTO_API_KEY as string | undefined;
    const cartoKey = typeof rawCartoKey === 'string' ? rawCartoKey.trim() : '';

    if (mode === 'satellite') {
      return {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: '© Esri, Maxar, Earthstar Geographics',
        filter: 'none',
      };
    }
    if (mode === 'dark') {
      if (cartoKey) {
        return {
          url: `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${cartoKey}`,
          attribution: '© OpenStreetMap, © CARTO',
          filter: 'none',
        };
      }
      return {
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '© OpenStreetMap contributors',
        filter: 'invert(1) hue-rotate(185deg) saturate(0.45) brightness(0.92) contrast(0.92)',
      };
    }
    if (cartoKey) {
      return {
        url: `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`,
        attribution: '© OpenStreetMap, © CARTO',
        filter: 'none',
      };
    }
    // Muted clean OpenStreetMap light styling — free, zero API key, lets thermal gradients stand out clearly
    return {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
      filter: 'saturate(0.42) brightness(1.04) contrast(0.96)',
    };
  };

  // Fetch smooth gridded model heatmap for visible viewport
  const fetchViewportHeatmap = useCallback(async (map: L.Map) => {
    if (heatAbortRef.current) {
      heatAbortRef.current.abort();
    }
    const controller = new AbortController();
    heatAbortRef.current = controller;

    const b = map.getBounds();
    const z = map.getZoom();
    try {
      const res = await fetch(
        `/api/weather/spatial-heatmap?north=${b.getNorth().toFixed(4)}&south=${b.getSouth().toFixed(4)}&east=${b.getEast().toFixed(4)}&west=${b.getWest().toFixed(4)}&zoom=${z}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted || !res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const data: HeatmapPayload = await res.json();
      if (!controller.signal.aborted && Array.isArray(data?.cells)) {
        setHeatmap(data);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Spatial heatmap overlay unavailable:', err);
      }
    }
  }, []);

  // Fetch ward risk summaries (used as clean clickable centroids, NOT fake rectangles)
  const fetchMapData = useCallback(
    async (lat: number, lon: number) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/citizen/local-risk-map?lat=${lat}&lon=${lon}`);
        if (!res.ok) {
          throw new Error(`Server returned ${res.status}`);
        }
        const data: LocalRiskMapResponse = await res.json();
        setMapData(data);

        const currentArea = data.features.find((f) => f.properties.is_current_area) || data.features[0];
        if (currentArea) {
          setSelectedArea(currentArea.properties);
        }
        if (mapInstanceRef.current) {
          fetchViewportHeatmap(mapInstanceRef.current);
        }
      } catch (err: any) {
        console.error('Failed to load local risk map data:', err);
        setError('Unable to load local heat-risk data. Please retry.');
      } finally {
        setIsLoading(false);
      }
    },
    [fetchViewportHeatmap]
  );

  // Request Browser GPS
  const requestBrowserGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('unavailable');
      setGpsErrorMsg('Geolocation is not supported by your browser.');
      if (coords) fetchMapData(coords.lat, coords.lon);
      else setIsLoading(false);
      return;
    }

    setGpsStatus('requesting');
    setGpsErrorMsg(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const newCoords = {
          lat: Math.round(pos.coords.latitude * 10000) / 10000,
          lon: Math.round(pos.coords.longitude * 10000) / 10000,
        };
        setCoords(newCoords);
        setGpsStatus('granted');
        if (mapInstanceRef.current) {
          mapInstanceRef.current.flyTo([newCoords.lat, newCoords.lon], 12.5, { duration: 1.0 });
        }
        fetchMapData(newCoords.lat, newCoords.lon);
      },
      (err) => {
        setGpsStatus('denied');
        setGpsErrorMsg(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Select an area manually below.'
            : 'Could not detect GPS position. Select an area manually below.'
        );
        if (coords) {
          fetchMapData(coords.lat, coords.lon);
        } else {
          setIsLoading(false);
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 }
    );
  }, [coords, fetchMapData]);

  // Initial GPS load
  useEffect(() => {
    requestBrowserGps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw smooth Gaussian thermal surface onto canvas overlay
  const drawSmoothHeatmap = useCallback(() => {
    const map = mapInstanceRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return;

    const size = map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(size.x * dpr));
    canvas.height = Math.max(1, Math.round(size.y * dpr));
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    if (!showHeatmap || !heatmap || heatmap.cells.length === 0) return;

    const validCells = heatmap.cells.filter(
      (c) =>
        Number.isFinite(c.lat) &&
        Number.isFinite(c.lng) &&
        typeof c.riskScore === 'number' &&
        Number.isFinite(c.riskScore)
    );
    if (validCells.length === 0) return;

    // Estimate pixel spacing between neighboring grid cells so gradients merge smoothly
    const pts = validCells.map((c) => ({
      pt: map.latLngToContainerPoint([c.lat, c.lng]),
      score: c.riskScore as number,
    }));

    let avgSpacing = 140;
    if (pts.length >= 2) {
      let minDists: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        let best = Infinity;
        for (let j = 0; j < pts.length; j++) {
          if (i === j) continue;
          const d = Math.hypot(pts[i].pt.x - pts[j].pt.x, pts[i].pt.y - pts[j].pt.y);
          if (d > 8 && d < best) best = d;
        }
        if (Number.isFinite(best)) minDists.push(best);
      }
      if (minDists.length > 0) {
        avgSpacing = minDists.reduce((a, b) => a + b, 0) / minDists.length;
      }
    }

    const radius = Math.max(95, Math.min(260, avgSpacing * 1.18));
    ctx.globalCompositeOperation = 'source-over';

    for (const item of pts) {
      const ratio = Math.max(0.08, Math.min(1, item.score / 100));
      const { r, g, b } = colorForRatio(ratio);
      const grad = ctx.createRadialGradient(item.pt.x, item.pt.y, 0, item.pt.x, item.pt.y, radius);
      const alpha = basemap === 'satellite' ? 0.42 : basemap === 'dark' ? 0.5 : 0.36;
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
      grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${alpha * 0.58})`);
      grad.addColorStop(0.8, `rgba(${r}, ${g}, ${b}, ${alpha * 0.16})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(item.pt.x, item.pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [heatmap, showHeatmap, basemap]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const initialCenter: [number, number] = coords ? [coords.lat, coords.lon] : [21.5, 78.5];
    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: coords ? 12.2 : 5,
      zoomControl: false,
      attributionControl: false,
    });

    const cfg = getTileConfig(basemap);
    const tileLayer = L.tileLayer(cfg.url, { maxZoom: 19 });
    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;

    const pane = map.getPane('tilePane');
    if (pane) pane.style.filter = cfg.filter;

    // Place the smooth heatmap canvas INSIDE Leaflet's container at z-index 350
    // (above tilePane=200, below markerPane=600 and popupPane=700) so pills/popups stay crisp.
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '350';
    map.getContainer().appendChild(canvas);
    canvasRef.current = canvas;

    L.control.attribution({ position: 'bottomright', prefix: cfg.attribution }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    map.on('move zoom moveend zoomend', () => {
      drawHeatmapRef.current();
    });
    map.on('moveend zoomend', () => {
      if (panTimerRef.current) clearTimeout(panTimerRef.current);
      panTimerRef.current = setTimeout(() => fetchViewportHeatmap(map), 450);
    });

    setTimeout(() => {
      map.invalidateSize();
      fetchViewportHeatmap(map);
    }, 250);

    return () => {
      if (panTimerRef.current) clearTimeout(panTimerRef.current);
      if (heatAbortRef.current) heatAbortRef.current.abort();
      if (canvasRef.current) {
        canvasRef.current.remove();
        canvasRef.current = null;
      }
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      userMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update basemap tiles dynamically
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const cfg = getTileConfig(basemap);
    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }
    const nextLayer = L.tileLayer(cfg.url, { maxZoom: 19 }).addTo(map);
    nextLayer.bringToBack();
    tileLayerRef.current = nextLayer;

    const pane = map.getPane('tilePane');
    if (pane) pane.style.filter = cfg.filter;

    drawSmoothHeatmap();
  }, [basemap, drawSmoothHeatmap]);

  // Redraw heatmap whenever data/toggle changes (and keep latest closure in ref for pan/zoom events)
  useEffect(() => {
    drawHeatmapRef.current = drawSmoothHeatmap;
    drawSmoothHeatmap();
  }, [drawSmoothHeatmap]);

  // Update clean user GPS marker + clickable Ward Risk Centroid Pills (zero fake rectangles!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markers = markersLayerRef.current;
    if (!map || !markers) return;

    // A. User GPS dot
    const gpsIcon = L.divIcon({
      className: 'gps-pulse-marker',
      html: `
        <div style="position:relative; width:36px; height:36px; display:flex; align-items:center; justify-content:center;">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none" style="overflow:visible;">
            <circle cx="18" cy="18" r="15" fill="#0071E3" fill-opacity="0.28">
              <animate attributeName="r" values="7;16;7" dur="2s" repeatCount="indefinite" />
              <animate attributeName="fill-opacity" values="0.4;0.05;0.4" dur="2s" repeatCount="indefinite" />
            </circle>
            <circle cx="18" cy="18" r="6.5" fill="#0071E3" stroke="#FFFFFF" stroke-width="2.5" style="filter: drop-shadow(0 2px 5px rgba(0,0,0,0.28));" />
          </svg>
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    if (coords) {
      if (!userMarkerRef.current) {
        userMarkerRef.current = L.marker([coords.lat, coords.lon], {
          icon: gpsIcon,
          zIndexOffset: 1000,
        }).addTo(map);
      } else {
        userMarkerRef.current.setLatLng([coords.lat, coords.lon]);
      }
    } else if (userMarkerRef.current) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }

    // B. Soft translucent centroid halos + crisp clickable ward pills
    markers.clearLayers();
    if (!showWardMarkers || !mapData?.features?.length) return;

    for (const feature of mapData.features) {
      const center = featureCentroid(feature);
      if (!center) continue;
      const props = feature.properties;
      const colors = getRiskColors(props.risk_level);
      const isSelected = selectedArea?.area_id === props.area_id;
      const shortName = escapeHtml(props.area_name.split(':')[0].trim());
      const scoreText =
        typeof props.risk_score === 'number' && Number.isFinite(props.risk_score)
          ? String(Math.round(props.risk_score))
          : '—';

      if (isSelected) {
        L.circle(center, {
          radius: 900,
          color: colors.stroke,
          weight: 1.5,
          opacity: 0.65,
          fillColor: colors.fill,
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(markers);
      }

      const pillIcon = L.divIcon({
        className: 'ward-risk-pill',
        html: `
          <div style="
            display:inline-flex; align-items:center; gap:5px;
            padding:3px 9px; border-radius:999px;
            background:${isSelected ? '#0F172A' : 'rgba(255,255,255,0.94)'};
            color:${isSelected ? '#FFFFFF' : '#0F172A'};
            border:1.5px solid ${isSelected ? '#0F172A' : colors.stroke};
            box-shadow:0 4px 12px rgba(15,23,42,0.16);
            font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
            font-size:11px; font-weight:700; white-space:nowrap;
            transform:translate(-50%,-50%);
            cursor:pointer;
          ">
            <span style="width:7px; height:7px; border-radius:999px; background:${colors.dot}; flex-shrink:0;"></span>
            <span>${shortName}</span>
            <span style="color:${isSelected ? '#FDBA74' : colors.text}; font-weight:800;">${scoreText}</span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const m = L.marker(center, { icon: pillIcon, zIndexOffset: isSelected ? 800 : 300 });
      m.on('click', () => {
        setSelectedArea(props);
        onSelectWardId?.(props.area_id);
      });
      m.bindPopup(
        `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; font-size:12px; line-height:1.45; padding:2px; min-width:190px;">
          <div style="font-weight:800; color:#0f172a; font-size:13px; margin-bottom:2px;">${escapeHtml(props.area_name)}</div>
          <div style="display:inline-flex; align-items:center; gap:5px; font-weight:700; color:${colors.stroke}; margin-bottom:6px;">
            <span style="width:8px; height:8px; border-radius:999px; background:${colors.dot};"></span>
            ${escapeHtml(props.risk_level)} Risk · Score ${scoreText}/100
          </div>
          <div style="background:${colors.bg}; border:1px solid ${colors.stroke}33; border-radius:10px; padding:6px 8px; font-size:11px; color:#334155; margin-bottom:5px;">
            ${escapeHtml(props.current_status)}
          </div>
          <div style="font-size:10px; color:#64748b;">Approximate ward center · ${escapeHtml(props.last_updated)} · <strong>${escapeHtml(props.data_status)}</strong></div>
        </div>`
      );
      m.addTo(markers);
    }
  }, [mapData, selectedArea, coords, showWardMarkers, onSelectWardId]);

  const handleRecenter = () => {
    if (mapInstanceRef.current && coords) {
      mapInstanceRef.current.flyTo([coords.lat, coords.lon], 12.5, { duration: 0.8 });
    } else {
      requestBrowserGps();
    }
  };

  const manualLocations = [
    { label: 'Shivajinagar', lat: 18.5314, lon: 73.8446 },
    { label: 'Kasba Peth', lat: 18.5178, lon: 73.8582 },
    { label: 'Kothrud', lat: 18.5074, lon: 73.8077 },
    { label: 'Hadapsar', lat: 18.5089, lon: 73.926 },
    { label: 'Aundh', lat: 18.5626, lon: 73.8087 },
  ];

  const handleSelectPreset = (presetLat: number, presetLon: number) => {
    setCoords({ lat: presetLat, lon: presetLon });
    fetchMapData(presetLat, presetLon);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([presetLat, presetLon], 12.5, { duration: 0.9 });
    }
  };

  return (
    <div className="space-y-4">
      {gpsStatus === 'denied' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{gpsErrorMsg || 'Location permission was denied. Select a ward below or enable GPS.'}</span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-bold text-amber-800">Quick Switch:</span>
            {manualLocations.map((loc) => (
              <button
                key={loc.label}
                onClick={() => handleSelectPreset(loc.lat, loc.lon)}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold text-[11px] text-slate-800 hover:bg-amber-100 transition whitespace-nowrap cursor-pointer"
              >
                {loc.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative rounded-3xl overflow-hidden border border-black/10 bg-slate-100 shadow-sm">
        {/* Top-left compact basemap & layer toggles */}
        <div className="absolute top-3.5 left-3.5 z-40 flex flex-wrap items-center gap-1.5 pointer-events-auto">
          <div className="inline-flex items-center bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl p-0.5 shadow-md">
            {(['light', 'satellite', 'dark'] as BasemapMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBasemap(mode)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold capitalize transition cursor-pointer ${
                  basemap === mode
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-2xl text-[11px] font-bold border shadow-md backdrop-blur-md transition cursor-pointer ${
              showHeatmap
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-white/95 text-slate-700 border-black/10'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Heatmap</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWardMarkers((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-2xl text-[11px] font-bold border shadow-md backdrop-blur-md transition cursor-pointer ${
              showWardMarkers
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white/95 text-slate-700 border-black/10'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Wards</span>
          </button>
        </div>

        {/* Top-right navigation controls */}
        <div className="absolute top-3.5 right-3.5 z-40 pointer-events-auto flex flex-col gap-1.5">
          <button
            onClick={handleRecenter}
            className="p-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-md text-slate-700 hover:text-blue-600 hover:bg-white transition cursor-pointer"
            title="Recenter on My Location"
          >
            <Navigation className="w-4 h-4" />
          </button>
          <button
            onClick={() => mapInstanceRef.current?.zoomIn()}
            className="p-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-md text-slate-700 hover:bg-white transition cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => mapInstanceRef.current?.zoomOut()}
            className="p-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-md text-slate-700 hover:bg-white transition cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => (coords ? fetchMapData(coords.lat, coords.lon) : requestBrowserGps())}
            disabled={isLoading}
            className="p-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-black/10 shadow-md text-slate-700 hover:bg-white transition disabled:opacity-50 cursor-pointer"
            title="Refresh Heat-Risk Map"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-orange-600' : ''}`} />
          </button>
        </div>

        {/* Leaflet Map Container (heatmap canvas mounted inside at z-index 350) */}
        <div ref={mapContainerRef} className="w-full h-[420px] sm:h-[500px] z-10" />

        {/* Bottom-left compact gradient legend */}
        <div className="absolute bottom-3 left-3 z-40 pointer-events-none bg-white/92 backdrop-blur-md border border-black/10 rounded-2xl px-3 py-2 shadow-md">
          <div className="flex items-center justify-between gap-4 text-[10px] font-bold text-slate-700 mb-1">
            <span>Low</span>
            <span>Moderate</span>
            <span>High</span>
            <span>Extreme</span>
          </div>
          <div
            className="w-40 h-2 rounded-full"
            style={{
              background: 'linear-gradient(90deg, #22C55E 0%, #EAB308 30%, #F97316 58%, #DC2626 82%, #7E22CE 100%)',
            }}
          />
          <div className="mt-1 text-[9px] font-medium text-slate-500">
            Model heat grid · approximate ward centers
          </div>
        </div>

        {isLoading && (
          <div className="absolute inset-0 z-30 bg-white/40 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <div className="p-3.5 rounded-2xl bg-white/95 border border-black/10 shadow-lg flex items-center gap-2.5 text-xs font-bold text-slate-800">
              <RefreshCw className="w-4 h-4 text-orange-600 animate-spin" />
              <span>Updating thermal risk heatmap...</span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => (coords ? fetchMapData(coords.lat, coords.lon) : requestBrowserGps())}
            className="px-3 py-1 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
