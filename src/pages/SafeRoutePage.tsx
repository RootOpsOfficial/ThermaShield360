import React, { useState, useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import { useCitizen } from '../context/CitizenContext.js';
import { GoogleThermalGisMap } from '../components/GoogleThermalGisMap.js';
import { MapEngineToggle } from '../components/maps/MapEngineToggle.js';
import { MapEngineChoice, useGoogleMapsStatus } from '../lib/useGoogleMapsStatus.js';
import {
  SafeRouteOption,
  RouteWaypoint,
  DepartureAdvice,
  RouteResourcePoint,
  RouteApiResponse,
  RiskLevel,
} from '../types.js';
import {
  Route,
  Navigation,
  MapPin,
  Clock,
  Compass,
  Trees,
  Droplets,
  Snowflake,
  Cross,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  Sparkles,
  ArrowRight,
  Shield,
  LocateFixed,
  ChevronRight,
  ArrowLeftRight,
  Info,
  Maximize2,
  Sun,
  Flame,
  Check,
  Globe2,
} from 'lucide-react';

// Curated transit landmarks across Pune
const POPULAR_DESTINATIONS = [
  { name: 'Mahatma Phule Mandai', label: 'Mandai Heritage Market', lat: 18.5134, lng: 73.8561, zone: 'Heritage Core' },
  { name: 'Sarasbaug Lake Gardens', label: 'Sarasbaug Lake Gardens', lat: 18.5005, lng: 73.8542, zone: 'South' },
  { name: 'FC Road (Goodluck Chowk)', label: 'FC Road Boulevard', lat: 18.5186, lng: 73.8415, zone: 'Central' },
  { name: 'Pune Railway Junction', label: 'Pune Railway Station', lat: 18.5284, lng: 73.8743, zone: 'Cantonment' },
  { name: 'Savitribai Phule University', label: 'Pune University Campus', lat: 18.5529, lng: 73.8248, zone: 'North-West' },
  { name: 'Empress Botanical Garden', label: 'Empress Botanical Garden', lat: 18.5081, lng: 73.8968, zone: 'East' },
  { name: 'Swargate Bus Terminal', label: 'Swargate Transit Hub', lat: 18.5022, lng: 73.8584, zone: 'South' },
  { name: 'Kothrud Karve Statue', label: 'Karve Road Kothrud', lat: 18.5065, lng: 73.8192, zone: 'West' },
];

const POPULAR_ORIGINS = [
  { name: 'Current GPS Location', lat: 18.5314, lng: 73.8446, isGps: true },
  { name: 'Shivajinagar Station', lat: 18.5322, lng: 73.8504, isGps: false },
  { name: 'Kasba Peth (Wada)', lat: 18.5178, lng: 73.8558, isGps: false },
  { name: 'Aundh Parihar Chowk', lat: 18.5594, lng: 73.8052, isGps: false },
  { name: 'Hadapsar Gadital', lat: 18.5089, lng: 73.9259, isGps: false },
];

export const SafeRoutePage: React.FC = () => {
  const { location, formatTemp } = useCitizen();

  // Origin & Destination state
  const [originCoords, setOriginCoords] = useState<{ lat: number; lng: number }>({
    lat: location.lat || 18.5314,
    lng: location.lng || 73.8446,
  });
  const [originLabel, setOriginLabel] = useState<string>(
    location.isGps ? 'Current GPS Location' : location.ward?.name || 'Shivajinagar, Pune'
  );

  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number }>({
    lat: 18.5134,
    lng: 73.8561,
  });
  const [destLabel, setDestLabel] = useState<string>('Mahatma Phule Mandai');

  // Search input state
  const [destinationSearch, setDestinationSearch] = useState<string>('Mahatma Phule Mandai');
  const [destSearchResults, setDestSearchResults] = useState<any[]>([]);
  const [isSearchingDest, setIsSearchingDest] = useState<boolean>(false);
  const { canUseGoogle, failed: googleMapsFailed } = useGoogleMapsStatus();
  const [mapEngine, setMapEngine] = useState<'google' | 'leaflet'>(canUseGoogle ? 'google' : 'leaflet');
  const [mapEngineHint, setMapEngineHint] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; zoom?: number; key: string } | null>(null);

  useEffect(() => {
    if (!canUseGoogle && mapEngine === 'google') {
      setMapEngine('leaflet');
    }
  }, [canUseGoogle, mapEngine]);

  const handleMapEngineToggle = (next: MapEngineChoice) => {
    if (next === 'google' && !canUseGoogle) {
      setMapEngineHint(
        googleMapsFailed
          ? 'Google Maps failed to load — automatically using OpenStreetMap.'
          : 'Google Maps key not configured yet — add VITE_GOOGLE_MAPS_API_KEY in Cloudflare Builds to enable Google Maps. Showing OpenStreetMap.'
      );
      setMapEngine('leaflet');
      return;
    }
    setMapEngineHint(null);
    setMapEngine(next === 'google' ? 'google' : 'leaflet');
  };
  const [municipalCoolingNotice, setMunicipalCoolingNotice] = useState<string>(
    'Municipal department has not yet published verified cooling centre locations for this area. Exact cooling-shelter availability is hard to determine, so route comparison currently references real mapped parks, gardens, forests, tree rows (OpenStreetMap), and water/medical places (Google Places) as proxy guidance.'
  );

  // Live Google Geocoding search for destination
  useEffect(() => {
    if (!destinationSearch || destinationSearch.trim().length < 3) {
      setDestSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingDest(true);
      try {
        const res = await fetch(`/api/geocode/search?q=${encodeURIComponent(destinationSearch.trim())}`);
        if (res.ok) {
          const results = await res.json();
          if (Array.isArray(results)) {
            setDestSearchResults(results);
          }
        }
      } catch (err) {
        console.warn('Destination geocoding search failed:', err);
      } finally {
        setIsSearchingDest(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [destinationSearch]);

  // Route & calculation state
  const [routes, setRoutes] = useState<SafeRouteOption[]>([]);
  const [selectedRouteType, setSelectedRouteType] = useState<'balanced' | 'safe' | 'fastest'>('fastest');
  const [departureAdvice, setDepartureAdvice] = useState<DepartureAdvice | null>(null);
  const [nearbyResources, setNearbyResources] = useState<RouteResourcePoint[]>([]);
  const [currentThermalStress, setCurrentThermalStress] = useState<RiskLevel>('High');
  const [weatherData, setWeatherData] = useState<any>(null);
  const [isCalculating, setIsCalculating] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Map selection interaction state
  const [mapPickMode, setMapPickMode] = useState<'none' | 'origin' | 'destination'>('none');
  const [resourceFilter, setResourceFilter] = useState<'all' | 'water' | 'cooling' | 'shade' | 'healthcare'>('all');
  const [selectedStepIndex, setSelectedStepIndex] = useState<number | null>(null);

  // Leaflet map refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const userGpsMarkerRef = useRef<L.Marker | null>(null);
  const activeRoutePolylineRef = useRef<L.Polyline | null>(null);
  const altRoutePolylinesRef = useRef<L.Polyline[]>([]);
  const resourceMarkersLayerRef = useRef<L.LayerGroup | null>(null);

  // 1. Fetch routes from backend
  const fetchRoutes = useCallback(
    async (
      orig: { lat: number; lng: number; label: string },
      dest: { lat: number; lng: number; label: string }
    ) => {
      setIsCalculating(true);
      setRouteError(null);

      try {
        const res = await fetch('/api/routes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            start: { lat: orig.lat, lng: orig.lng, label: orig.label },
            destination: { lat: dest.lat, lng: dest.lng, label: dest.label },
          }),
        });

        if (!res.ok) {
          throw new Error(`Server returned HTTP ${res.status}`);
        }

        const data: RouteApiResponse = await res.json();
        setRoutes(data.routes || []);
        if (data.assessment?.municipalCoolingNotice) {
          setMunicipalCoolingNotice(data.assessment.municipalCoolingNotice);
        }
        if (data.departureAdvice) setDepartureAdvice(data.departureAdvice);
        if (data.nearbyResources) setNearbyResources(data.nearbyResources);
        if (data.currentThermalStress) setCurrentThermalStress(data.currentThermalStress);
        if (data.weather) setWeatherData(data.weather);
      } catch (err: any) {
        console.error('Error fetching safe routes:', err);
        setRouteError('Could not calculate real-time road geometries. Please retry.');
      } finally {
        setIsCalculating(false);
      }
    },
    []
  );

  // Initial load
  useEffect(() => {
    fetchRoutes(
      { lat: originCoords.lat, lng: originCoords.lng, label: originLabel },
      { lat: destCoords.lat, lng: destCoords.lng, label: destLabel }
    );
  }, []);

  // Sync location from context if changed to a new city/ward
  useEffect(() => {
    if (location.lat && location.lng) {
      const dist = Math.hypot(location.lat - originCoords.lat, location.lng - originCoords.lng);
      if (dist > 0.05) {
        const newOrigin = {
          lat: location.lat,
          lng: location.lng,
          label: location.isGps ? 'Current GPS Location' : (location.ward?.name?.split(':')[0] || 'Origin Area'),
        };
        const newDest = {
          lat: location.lat - 0.015,
          lng: location.lng + 0.012,
          label: `${location.ward.city || 'District'} Civic Center`,
        };
        setOriginCoords({ lat: newOrigin.lat, lng: newOrigin.lng });
        setOriginLabel(newOrigin.label);
        setDestCoords({ lat: newDest.lat, lng: newDest.lng });
        setDestLabel(newDest.label);
        setDestinationSearch(newDest.label);
        fetchRoutes(newOrigin, newDest);
      } else if (location.isGps) {
        setOriginCoords({ lat: location.lat, lng: location.lng });
        setOriginLabel('Current GPS Location');
      }
    }
  }, [location.lat, location.lng, location.ward, location.isGps, fetchRoutes, originCoords.lat, originCoords.lng]);

  // Derived active and alternative routes
  const balancedRoute = routes.find((r) => r.routeType === 'balanced');
  const safeRoute = routes.find((r) => r.routeType === 'safe');
  const fastestRoute = routes.find((r) => r.routeType === 'fastest') ?? routes[0];

  const activeRoute =
    (selectedRouteType === 'balanced' ? balancedRoute : selectedRouteType === 'safe' ? safeRoute : fastestRoute) ?? fastestRoute;
  const alternateRoutes = routes.filter((r) => r.id !== activeRoute?.id);

  // 2. Initialize Leaflet Map whenever mapEngine switches to 'leaflet' (and tear down cleanly on switch away)
  useEffect(() => {
    if (mapEngine !== 'leaflet') return;
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [originCoords.lat, originCoords.lng],
      zoom: 14,
      zoomControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    resourceMarkersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const initTimer = setTimeout(() => {
      if (mapInstanceRef.current === map && (map as any)._loaded && (map as any)._mapPane) {
        try { map.invalidateSize(); } catch { /* ignore */ }
      }
    }, 150);

    return () => {
      clearTimeout(initTimer);
      mapInstanceRef.current = null;
      startMarkerRef.current = null;
      destMarkerRef.current = null;
      userGpsMarkerRef.current = null;
      activeRoutePolylineRef.current = null;
      altRoutePolylinesRef.current = [];
      resourceMarkersLayerRef.current = null;
      try { map.off(); } catch { /* ignore */ }
      try { map.stop(); } catch { /* ignore */ }
      try { map.remove(); } catch { /* ignore */ }
    };
  }, [mapEngine]);

  // Handle map click for picking start or destination
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || mapEngine !== 'leaflet') return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const roundedLat = Math.round(lat * 10000) / 10000;
      const roundedLng = Math.round(lng * 10000) / 10000;

      if (mapPickMode === 'origin') {
        const newLabel = `Map Point (${roundedLat.toFixed(3)}, ${roundedLng.toFixed(3)})`;
        setOriginCoords({ lat, lng });
        setOriginLabel(newLabel);
        setMapPickMode('none');
        fetchRoutes(
          { lat, lng, label: newLabel },
          { lat: destCoords.lat, lng: destCoords.lng, label: destLabel }
        );
      } else if (mapPickMode === 'destination') {
        const newLabel = `Map Point (${roundedLat.toFixed(3)}, ${roundedLng.toFixed(3)})`;
        setDestCoords({ lat, lng });
        setDestLabel(newLabel);
        setDestinationSearch(newLabel);
        setMapPickMode('none');
        fetchRoutes(
          { lat: originCoords.lat, lng: originCoords.lng, label: originLabel },
          { lat, lng, label: newLabel }
        );
      }
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [mapPickMode, originCoords, destCoords, originLabel, destLabel, fetchRoutes, mapEngine]);

  // 3. Render Route Lines & Markers on Leaflet Map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || mapEngine !== 'leaflet' || !(map as any)._loaded || !(map as any)._mapPane) return;

    // A. Start Marker (A / 🟢)
    if (!startMarkerRef.current) {
      const startIcon = L.divIcon({
        className: 'route-start-pin',
        html: `
          <div style="
            width: 34px;
            height: 34px;
            background: #10B981;
            border-radius: 50%;
            border: 3px solid #FFFFFF;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-weight: 900;
            font-size: 14px;
            box-shadow: 0 4px 14px rgba(16,185,129,0.5);
          ">
            A
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      startMarkerRef.current = L.marker([originCoords.lat, originCoords.lng], {
        icon: startIcon,
        zIndexOffset: 800,
      }).addTo(map);

      startMarkerRef.current.bindTooltip(`<strong>Start:</strong> ${originLabel}`, {
        direction: 'top',
        offset: [0, -10],
      });
    } else {
      startMarkerRef.current.setLatLng([originCoords.lat, originCoords.lng]);
      startMarkerRef.current.setTooltipContent(`<strong>Start:</strong> ${originLabel}`);
    }

    // B. Destination Marker (B / 🏁)
    if (!destMarkerRef.current) {
      const destIcon = L.divIcon({
        className: 'route-dest-pin',
        html: `
          <div style="
            width: 36px;
            height: 36px;
            background: #DC2626;
            border-radius: 50%;
            border: 3px solid #FFFFFF;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 16px;
            box-shadow: 0 4px 14px rgba(220,38,38,0.5);
          ">
            🏁
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      destMarkerRef.current = L.marker([destCoords.lat, destCoords.lng], {
        icon: destIcon,
        zIndexOffset: 850,
      }).addTo(map);

      destMarkerRef.current.bindTooltip(`<strong>Destination:</strong> ${destLabel}`, {
        direction: 'top',
        offset: [0, -10],
      });
    } else {
      destMarkerRef.current.setLatLng([destCoords.lat, destCoords.lng]);
      destMarkerRef.current.setTooltipContent(`<strong>Destination:</strong> ${destLabel}`);
    }

    // C. User Current GPS Marker (Pulsing blue)
    if (location.lat && location.lng) {
      if (!userGpsMarkerRef.current) {
        const userIcon = L.divIcon({
          className: 'gps-pulse-pin',
          html: `
            <div style="width:24px; height:24px; display:flex; align-items:center; justify-content:center;">
              <span style="position:absolute; width:22px; height:22px; border-radius:50%; background:rgba(0,113,227,0.3); animation: ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
              <span style="width:12px; height:12px; border-radius:50%; background:#0071E3; border:2.5px solid #FFFFFF; box-shadow:0 2px 6px rgba(0,0,0,0.3);"></span>
            </div>
          `,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });

        userGpsMarkerRef.current = L.marker([location.lat, location.lng], {
          icon: userIcon,
          zIndexOffset: 700,
        }).addTo(map);
      } else {
        userGpsMarkerRef.current.setLatLng([location.lat, location.lng]);
      }
    }

    // D. Clear previous route polylines
    altRoutePolylinesRef.current.forEach((p) => p.remove());
    altRoutePolylinesRef.current = [];

    if (activeRoutePolylineRef.current) {
      activeRoutePolylineRef.current.remove();
      activeRoutePolylineRef.current = null;
    }

    // E. Draw Alternative Route lines (dashed / interactive)
    alternateRoutes.forEach((alt) => {
      if (!alt.pathCoordinates || alt.pathCoordinates.length === 0) return;

      const isAltBalanced = alt.routeType === 'balanced' || alt.name.includes('SAFE & FAST');
      const isAltSafe = alt.routeType === 'safe' || alt.name.includes('THERMAL-SAFE');
      const altColor = isAltBalanced ? '#4F46E5' : isAltSafe ? '#059669' : '#E11D48';

      const poly = L.polyline(alt.pathCoordinates, {
        color: altColor,
        weight: 4,
        opacity: 0.55,
        dashArray: '6, 8',
        lineCap: 'round',
      }).addTo(map);

      poly.bindTooltip(
        `<strong>${alt.name}</strong><br/>${alt.distanceKm} km • ~${alt.timeMins} min<br/><span style="font-size:10px; color:${altColor}; font-weight:700;">Click to select this route</span>`,
        { sticky: true }
      );

      poly.on('click', () => {
        setSelectedRouteType(
          alt.routeType || (alt.id === 'route-fastest' ? 'fastest' : alt.id === 'route-balanced' ? 'balanced' : 'safe')
        );
      });

      altRoutePolylinesRef.current.push(poly);
    });

    // F. Draw Active Route line (Bold Apple Indigo, Emerald, or Rose)
    if (activeRoute && activeRoute.pathCoordinates.length > 0) {
      const isThermalSafe = activeRoute.routeType === 'safe' || activeRoute.name.includes('THERMAL-SAFE');
      const isBalanced = activeRoute.routeType === 'balanced' || activeRoute.name.includes('SAFE & FAST');
      const mainColor = isBalanced ? '#4F46E5' : isThermalSafe ? '#059669' : '#DC2626';

      activeRoutePolylineRef.current = L.polyline(activeRoute.pathCoordinates, {
        color: mainColor,
        weight: 6,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map);

      activeRoutePolylineRef.current.bringToFront();

      activeRoutePolylineRef.current.bindTooltip(
        `<strong>${activeRoute.name}</strong><br/>${activeRoute.distanceKm} km • ~${activeRoute.timeMins} mins • ${activeRoute.heatExposureLevel} Heat`,
        { sticky: true }
      );

      // Fit map bounds to show start, destination, and entire active route
      const bounds = activeRoutePolylineRef.current.getBounds();
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16, animate: true });
    }

    // G. Protection & Heat Safety Markers along route corridor
    if (resourceMarkersLayerRef.current) {
      resourceMarkersLayerRef.current.clearLayers();

      nearbyResources.forEach((res) => {
        if (resourceFilter !== 'all' && res.type !== resourceFilter) return;

        let emoji = '💧';
        let bg = '#0284C7';
        let label = 'Water Kiosk';

        if (res.type === 'cooling') {
          emoji = '❄';
          bg = '#0D9488';
          label = 'Cooling Shelter';
        } else if (res.type === 'shade') {
          emoji = '🌳';
          bg = '#16A34A';
          label = 'Tree Canopy / Shaded Arbour';
        } else if (res.type === 'healthcare') {
          emoji = '🏥';
          bg = '#DC2626';
          label = 'Emergency Healthcare';
        }

        const icon = L.divIcon({
          className: 'corridor-protection-pin',
          html: `
            <div style="
              width: 26px;
              height: 26px;
              background: ${bg};
              border-radius: 50%;
              border: 2px solid #FFFFFF;
              display: flex;
              align-items: center;
              justify-content: center;
              font-size: 13px;
              box-shadow: 0 2px 8px rgba(0,0,0,0.3);
              cursor: pointer;
            ">
              ${emoji}
            </div>
          `,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });

        const marker = L.marker([res.lat, res.lng], {
          icon,
          zIndexOffset: 300,
        });

        marker.bindTooltip(
          `<strong>${res.name}</strong><br/><span style="font-size:10px; color:#666;">${label}</span>`,
          { direction: 'top', offset: [0, -8] }
        );

        marker.addTo(resourceMarkersLayerRef.current!);
      });
    }
  }, [
    originCoords,
    destCoords,
    originLabel,
    destLabel,
    activeRoute,
    alternateRoutes,
    selectedRouteType,
    nearbyResources,
    resourceFilter,
    location.lat,
    location.lng,
    mapEngine,
  ]);

  // Recenter on active route
  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (map && activeRoutePolylineRef.current) {
      map.invalidateSize();
      map.fitBounds(activeRoutePolylineRef.current.getBounds(), { padding: [50, 50], maxZoom: 16 });
    }
  };

  // Swap start and destination
  const handleSwap = () => {
    const tempCoords = { ...originCoords };
    const tempLabel = originLabel;

    setOriginCoords(destCoords);
    setOriginLabel(destLabel);

    setDestCoords(tempCoords);
    setDestLabel(tempLabel);
    setDestinationSearch(tempLabel);

    fetchRoutes(
      { lat: destCoords.lat, lng: destCoords.lng, label: destLabel },
      { lat: tempCoords.lat, lng: tempCoords.lng, label: tempLabel }
    );
  };

  // Select landmark destination
  const handleSelectDestination = (dest: (typeof POPULAR_DESTINATIONS)[0]) => {
    setDestCoords({ lat: dest.lat, lng: dest.lng });
    setDestLabel(dest.name);
    setDestinationSearch(dest.name);
    fetchRoutes(
      { lat: originCoords.lat, lng: originCoords.lng, label: originLabel },
      { lat: dest.lat, lng: dest.lng, label: dest.name }
    );
  };

  // Select start origin preset
  const handleSelectOrigin = (orig: (typeof POPULAR_ORIGINS)[0]) => {
    setOriginCoords({ lat: orig.lat, lng: orig.lng });
    setOriginLabel(orig.name);
    fetchRoutes(
      { lat: orig.lat, lng: orig.lng, label: orig.name },
      { lat: destCoords.lat, lng: destCoords.lng, label: destLabel }
    );
  };

  // Step highlight focus
  const handleFocusStep = (step: RouteWaypoint, index: number) => {
    setSelectedStepIndex(index);
    const lat = typeof step.lat === 'number' ? step.lat : step.coords?.[0];
    const lng = typeof step.lng === 'number' ? step.lng : step.coords?.[1];
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (mapEngine === 'google') {
      setFocusPoint({ lat, lng, zoom: 16, key: `${index}-${Date.now()}` });
      return;
    }
    const map = mapInstanceRef.current;
    if (map && (map as any)._loaded && (map as any)._mapPane) {
      map.setView([lat, lng], 16, { animate: true });
    }
  };

  return (
    <div className="space-y-6 pb-16 animate-in fade-in duration-200">
      {/* 1. Header with Thermal-Safe Routing Branding */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold">
              <Route className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Thermal-Safe Route Navigation
                </h1>
                <span className="apple-badge bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                  Microclimate Guided
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Compares walking routes from Google Routes API by duration and nearby mapped water, cooling, shade, and healthcare places. Tree canopy and route-specific heat exposure are not available.
              </p>
            </div>
          </div>
        </div>

        {/* Recalculate button */}
        <button
          onClick={() =>
            fetchRoutes(
              { lat: originCoords.lat, lng: originCoords.lng, label: originLabel },
              { lat: destCoords.lat, lng: destCoords.lng, label: destLabel }
            )
          }
          disabled={isCalculating}
          className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isCalculating ? 'animate-spin' : ''}`} />
          <span>Recalculate Route</span>
        </button>
      </div>

      {/* 2. Start & Destination Selection Bar */}
      <section className="apple-card p-3 sm:p-3.5 bg-white border border-slate-200/80 rounded-2xl shadow-xs">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2 sm:gap-3">
          {/* Origin Picker */}
          <div className="flex-1 min-w-0 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[8px] font-bold">
                  A
                </span>
                Start Location
              </span>
              <button
                onClick={() => setMapPickMode(mapPickMode === 'origin' ? 'none' : 'origin')}
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md transition-colors flex items-center gap-1 ${
                  mapPickMode === 'origin'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
                title="Click on the map to set start location"
              >
                <MapPin className="w-2.5 h-2.5" />
                <span>{mapPickMode === 'origin' ? 'Click Map...' : 'Pick on Map'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <span className="text-xs font-bold text-slate-800 truncate min-w-0 flex-1" title={originLabel}>
                {originLabel}
              </span>
              <select
                onChange={(e) => {
                  const found = POPULAR_ORIGINS.find((o) => o.name === e.target.value);
                  if (found) handleSelectOrigin(found);
                }}
                className="text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5 cursor-pointer focus:outline-hidden shrink-0 max-w-[125px] sm:max-w-[145px]"
              >
                <option value="">Change Start...</option>
                {POPULAR_ORIGINS.map((o) => (
                  <option key={o.name} value={o.name}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Swap Button */}
          <button
            onClick={handleSwap}
            className="self-center p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors shrink-0 shadow-2xs"
            title="Swap Origin and Destination"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>

          {/* Destination Picker */}
          <div className="flex-1 min-w-0 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-black uppercase text-red-600 tracking-wider flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-full bg-red-600 text-white flex items-center justify-center text-[8px] font-bold">
                  B
                </span>
                Destination
              </span>
              <button
                onClick={() => setMapPickMode(mapPickMode === 'destination' ? 'none' : 'destination')}
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md transition-colors flex items-center gap-1 ${
                  mapPickMode === 'destination'
                    ? 'bg-red-600 text-white'
                    : 'bg-red-50 text-red-800 hover:bg-red-100'
                }`}
                title="Click on the map to set destination"
              >
                <MapPin className="w-2.5 h-2.5" />
                <span>{mapPickMode === 'destination' ? 'Click Map...' : 'Pick on Map'}</span>
              </button>
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    value={destinationSearch}
                    onChange={(e) => setDestinationSearch(e.target.value)}
                    placeholder="Search any destination address..."
                    className="w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-1 focus:ring-red-400"
                  />
                  {isSearchingDest && (
                    <div className="absolute right-2 top-1.5">
                      <RefreshCw className="w-3 h-3 text-slate-400 animate-spin" />
                    </div>
                  )}
                  {destSearchResults.length > 0 && (
                    <div className="absolute left-0 top-full mt-1 z-50 w-full bg-white rounded-xl shadow-xl border border-slate-200 p-1 max-h-48 overflow-y-auto">
                      {destSearchResults.map((geo) => (
                        <button
                          key={geo.placeId || `${geo.lat}_${geo.lng}`}
                          type="button"
                          onClick={() => {
                            setDestCoords({ lat: geo.lat, lng: geo.lng });
                            setDestLabel(geo.displayName || geo.formattedAddress);
                            setDestinationSearch(geo.displayName || geo.formattedAddress);
                            setDestSearchResults([]);
                            fetchRoutes(
                              { lat: originCoords.lat, lng: originCoords.lng, label: originLabel },
                              { lat: geo.lat, lng: geo.lng, label: geo.displayName || geo.formattedAddress }
                            );
                          }}
                          className="w-full text-left px-2 py-1.5 text-xs hover:bg-red-50 rounded-lg text-slate-700 truncate block"
                        >
                          <div className="font-bold text-slate-900 truncate">{geo.displayName}</div>
                          <div className="text-[10px] text-slate-400 truncate">{geo.formattedAddress}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <select
                  value={destLabel}
                  onChange={(e) => {
                    const found = POPULAR_DESTINATIONS.find((d) => d.name === e.target.value);
                    if (found) handleSelectDestination(found);
                  }}
                  className="text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-1.5 py-1 cursor-pointer focus:outline-hidden shrink-0 max-w-[120px]"
                >
                  <option value="">Quick Pick...</option>
                  {POPULAR_DESTINATIONS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Map Selection Active Banner */}
      {mapPickMode !== 'none' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between animate-in fade-in shadow-xs">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-amber-700 animate-spin" />
            <span>
              <strong>Map Selection Active:</strong> Click anywhere on the map below to set your{' '}
              <strong className="uppercase">{mapPickMode}</strong>.
            </span>
          </div>
          <button
            onClick={() => setMapPickMode('none')}
            className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-[11px] transition-colors"
          >
            Cancel
          </button>
        </div>
      )}

      {/* 3. Honest Municipal Cooling-Centre Status Notice + Route Choice Cards */}
      <div className="space-y-3">
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300/80 text-amber-950 text-xs flex items-start gap-2.5 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong className="font-extrabold">Municipal Cooling Centre Data Pending: </strong>
            {municipalCoolingNotice}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {([
            {
              slot: 'fastest' as const,
              route: fastestRoute,
              title: 'FASTEST ROUTE',
            },
            {
              slot: 'safe' as const,
              route: safeRoute,
              title: safeRoute?.isCoolerReference
                ? 'GREENER · MORE TREES & PARKS'
                : 'MOST PROTECTION POINTS',
            },
            {
              slot: 'balanced' as const,
              route: balancedRoute,
              title: 'ALTERNATIVE ROUTE',
            },
          ]).filter((c) => c.route).map(({ slot, route, title }) => {
            const treesCount =
              typeof route!.greenCoverCount === 'number'
                ? route!.greenCoverCount
                : route!.protectionPointsCount?.parks ?? route!.protectionPointsCount?.shade ?? null;
            return (
              <div
                key={slot}
                onClick={() => setSelectedRouteType(slot)}
                className={`apple-card p-5 cursor-pointer transition-all border-2 relative overflow-hidden rounded-3xl ${
                  selectedRouteType === slot
                    ? slot === 'safe'
                      ? 'border-emerald-500 shadow-md bg-white ring-2 ring-emerald-500/20'
                      : slot === 'balanced'
                      ? 'border-indigo-500 shadow-md bg-white ring-2 ring-indigo-500/20'
                      : 'border-rose-500 shadow-md bg-white ring-2 ring-rose-500/20'
                    : 'border-slate-200/80 bg-white/70 hover:bg-white'
                }`}
              >
                <div className="pb-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-black text-xs uppercase tracking-wide text-slate-800">{title}</span>
                  {route!.isCoolerReference && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                      Tree/Park Proxy
                    </span>
                  )}
                </div>
                <div className="my-3 flex items-baseline justify-between gap-2 flex-wrap">
                  <div>
                    <span className="text-2xl font-black text-slate-900">{route!.timeMins} Mins</span>
                    <span className="text-xs text-slate-500 ml-2 font-medium">{route!.distanceKm} km</span>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                    {treesCount !== null ? `🌳 ${treesCount} Trees/Parks` : 'Trees/Parks: n/a'}
                  </span>
                </div>
                {route!.protectionPointsCount ? (
                  <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-700 font-semibold gap-2">
                    <span className="flex items-center gap-1">
                      <Droplets className="w-3.5 h-3.5 text-blue-600" />
                      <strong>{route!.protectionPointsCount.water}</strong> Water
                    </span>
                    <span className="flex items-center gap-1">
                      <Snowflake className="w-3.5 h-3.5 text-teal-600" />
                      <strong>{route!.protectionPointsCount.cooling}</strong> Cooling
                    </span>
                    <span className="flex items-center gap-1">
                      <Trees className="w-3.5 h-3.5 text-emerald-600" />
                      <strong>{treesCount ?? 'n/a'}</strong> Trees/Parks
                    </span>
                  </div>
                ) : (
                  <p className="mt-3.5 pt-3 border-t border-slate-100 text-xs text-slate-500">Nearby protection points not available.</p>
                )}
              </div>
            );
          })}
        </div>
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs leading-relaxed">
          Routes come from Google Routes API (English metric). <strong>Trees/Parks</strong> counts reflect real mapped forests, woods, tree rows,
          gardens &amp; parks within 300 m (OpenStreetMap Overpass + Google Places). Satellite canopy percentage and street-level temperature sensors are
          not yet integrated, so counts are proxy references rather than guaranteed cooling ratings.
        </div>
      </div>

      {/* 4. Large Interactive Navigation Map */}
      <section className="apple-card overflow-hidden relative shadow-sm border border-slate-200/80 bg-slate-100 rounded-3xl">
        {/* Map Container */}
        {mapEngineHint && (
          <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 font-medium">
            {mapEngineHint}
          </div>
        )}
        {mapEngine === 'google' && canUseGoogle ? (
          <div className="w-full h-[500px] sm:h-[560px]">
            <GoogleThermalGisMap
              heightClass="h-full"
              showLayerSelector={false}
              hideEngineToggle
              centerLat={originCoords.lat}
              centerLng={originCoords.lng}
              zoom={14}
              originPoint={{ lat: originCoords.lat, lng: originCoords.lng, label: originLabel }}
              destPoint={{ lat: destCoords.lat, lng: destCoords.lng, label: destLabel }}
              focusPoint={focusPoint}
              allRoutes={routes
                .filter((r) => Array.isArray(r.pathCoordinates) && r.pathCoordinates.length >= 2)
                .map((r) => ({
                  id: r.id,
                  coords: r.pathCoordinates,
                  color:
                    r.routeType === 'safe'
                      ? '#059669'
                      : r.routeType === 'balanced'
                      ? '#4F46E5'
                      : '#DC2626',
                  isActive: r.id === activeRoute?.id,
                }))}
              onSelectRoute={(routeId) => {
                const found = routes.find((r) => r.id === routeId);
                if (found?.routeType) setSelectedRouteType(found.routeType);
              }}
            />
          </div>
        ) : (
          <div ref={mapContainerRef} className="w-full h-[460px] sm:h-[520px]" />
        )}

        {/* Top Floating Map Controls & Protection Layer Filter */}
        <div className="absolute top-3 left-3 right-3 z-[1000] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          {/* Layer Filter Pills */}
          <div className="flex flex-wrap items-center gap-1 bg-white/95 backdrop-blur-md p-1 rounded-2xl shadow-md border border-slate-200/80 pointer-events-auto text-xs">
            <MapEngineToggle
              value={mapEngine === 'google' && canUseGoogle ? 'google' : 'osm'}
              onChange={handleMapEngineToggle}
              googleAvailable={canUseGoogle}
              googleFailed={googleMapsFailed}
            />

            <span className="text-[10px] font-bold text-slate-400 uppercase px-1.5 hidden sm:inline">
              Corridor Protection:
            </span>
            <button
              onClick={() => setResourceFilter('all')}
              className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition-colors ${
                resourceFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              All ({nearbyResources.length})
            </button>
            <button
              onClick={() => setResourceFilter('water')}
              className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition-colors flex items-center gap-1 ${
                resourceFilter === 'water'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>💧 Water</span>
            </button>
            <button
              onClick={() => setResourceFilter('cooling')}
              className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition-colors flex items-center gap-1 ${
                resourceFilter === 'cooling'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>❄ Cooling</span>
            </button>
            <button
              onClick={() => setResourceFilter('shade')}
              className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition-colors flex items-center gap-1 ${
                resourceFilter === 'shade'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>🌳 Shade</span>
            </button>
            <button
              onClick={() => setResourceFilter('healthcare')}
              className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition-colors flex items-center gap-1 ${
                resourceFilter === 'healthcare'
                  ? 'bg-red-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>🏥 Hospital</span>
            </button>
          </div>

          {/* Map Floating Actions */}
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              onClick={handleRecenter}
              className="p-2 rounded-xl bg-white/95 backdrop-blur-sm hover:bg-white text-slate-700 shadow-md border border-slate-200/80 transition-colors"
              title="Recenter Map on Active Route"
            >
              <LocateFixed className="w-4 h-4 text-blue-600" />
            </button>
          </div>
        </div>

        {/* Bottom Route Legend */}
        <div className="absolute bottom-3 left-3 z-[1000] bg-white/95 backdrop-blur-md rounded-xl p-2 shadow-md border border-slate-200/80 text-[11px] flex flex-wrap items-center gap-3">
          <span className="font-bold text-slate-500 text-[10px] uppercase">Route Key:</span>
          <span className="flex items-center gap-1 text-indigo-700 font-bold">
            <span className="w-3 h-1 rounded-full bg-indigo-600 inline-block"></span>
            Alternative
          </span>
          <span className="flex items-center gap-1 text-emerald-700 font-bold">
            <span className="w-3 h-1 rounded-full bg-emerald-600 inline-block"></span>
            Greener / Most protection
          </span>
          <span className="flex items-center gap-1 text-rose-600 font-semibold">
            <span className="w-3 h-1 rounded-full bg-rose-500 inline-block border-t border-dashed"></span>
            Fastest
          </span>
          <span className="flex items-center gap-1 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
            A Start
          </span>
          <span className="flex items-center gap-1 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block"></span>
            B Destination
          </span>
        </div>
      </section>

      {/* 5. Route Protection Summary Card */}
      {activeRoute && (
        <section className="apple-card p-5 bg-white border border-slate-200/80 rounded-3xl shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 gap-2">
            <div>
              <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">
                Corridor Safety Audit
              </span>
              <h3 className="text-base font-black text-slate-900 leading-tight">
                {activeRoute.name} Heat & Protection Summary
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="apple-badge bg-blue-50 text-blue-700 text-xs font-bold">
                {activeRoute.distanceKm} km • ~{activeRoute.timeMins} min
              </span>
              <span
                className={`apple-badge text-xs font-bold ${
                  activeRoute.heatExposureLevel === 'Extreme'
                    ? 'bg-red-100 text-red-800'
                    : activeRoute.heatExposureLevel === 'High'
                    ? 'bg-orange-100 text-orange-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                Ambient heat: {activeRoute.heatExposureLevel ?? "n/a"} (all routes)
              </span>
            </div>
          </div>

          {/* Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-0.5">
              <div className="flex items-center gap-1.5 text-blue-700 font-bold">
                <Droplets className="w-4 h-4 text-blue-600" />
                <span>Water Kiosks</span>
              </div>
              <span className="text-lg font-black text-slate-900 block">
                {activeRoute.protectionPointsCount ? activeRoute.protectionPointsCount.water : 'N/A'}
              </span>
              <span className="text-[10px] text-slate-400">Along active corridor</span>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-0.5">
              <div className="flex items-center gap-1.5 text-teal-700 font-bold">
                <Snowflake className="w-4 h-4 text-teal-600" />
                <span>Cooling Shelters</span>
              </div>
              <span className="text-lg font-black text-slate-900 block">
                {activeRoute.protectionPointsCount ? activeRoute.protectionPointsCount.cooling : 'N/A'}
              </span>
              <span className="text-[10px] text-slate-400">Municipal data pending</span>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-0.5">
              <div className="flex items-center gap-1.5 text-emerald-700 font-bold">
                <Trees className="w-4 h-4 text-emerald-600" />
                <span>Trees / Parks</span>
              </div>
              <span className="text-lg font-black text-slate-900 block">
                {typeof activeRoute.greenCoverCount === 'number'
                  ? activeRoute.greenCoverCount
                  : activeRoute.protectionPointsCount
                  ? activeRoute.protectionPointsCount.shade
                  : 'N/A'}
              </span>
              <span className="text-[10px] text-slate-400">
                {activeRoute.greenCoverSource === 'OpenStreetMap Overpass'
                  ? 'OSM forests, trees & parks'
                  : 'Google Places parks proxy'}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-0.5">
              <div className="flex items-center gap-1.5 text-red-700 font-bold">
                <Cross className="w-4 h-4 text-red-600" />
                <span>Healthcare Access</span>
              </div>
              <span className="text-lg font-black text-slate-900 block">
                {activeRoute.protectionPointsCount ? activeRoute.protectionPointsCount.healthcare : 'N/A'}
              </span>
              <span className="text-[10px] text-slate-400">Hospitals & UPHCs</span>
            </div>
          </div>
        </section>
      )}

      {/* 6. Departure Advice & Best Time to Leave */}
      {departureAdvice && (
        <section className="apple-card p-5 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-emerald-500/10 border-l-4 border-l-amber-500 border border-amber-200/80 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center justify-between pb-2 border-b border-amber-200/60">
            <div className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-600" />
              <h3 className="font-black text-slate-900 text-sm">Departure Timing Advisory</h3>
            </div>
            <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-lg">
              Based on calculated hourly WBGT
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Lowest-WBGT hour remaining today</span>
              <span className="font-extrabold text-slate-900 text-sm">{departureAdvice.bestTimeToLeave}</span>
              <p className="text-[11px] text-slate-600 mt-1">{departureAdvice.advice}</p>
            </div>

            <div className="p-3 rounded-2xl bg-white/80 border border-amber-200/60 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-red-700 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-red-600" /> Highest-WBGT hour
                </span>
                <span className="font-black text-red-700">{departureAdvice.peakHeatPeriod}</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Hour of maximum calculated WBGT for the origin location (not route-specific).
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 7. Turn-by-Turn Thermal Guidance & Segment Breakdown */}
      {activeRoute && activeRoute.waypoints.length > 0 && (
        <section className="apple-card p-5 sm:p-6 bg-white border border-slate-200/80 rounded-3xl shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-blue-600" />
              <h3 className="font-black text-slate-900 text-sm sm:text-base">
                Turn-by-Turn Route Segments ({activeRoute.name})
              </h3>
            </div>
            <span className="text-xs text-slate-400 font-medium">
              {activeRoute.waypoints.length} Guidance Segments • {activeRoute.distanceKm} km
            </span>
          </div>

          <div className="space-y-3">
            {activeRoute.waypoints.map((step, idx) => {
              const isSelected = selectedStepIndex === idx;

              return (
                <div
                  key={idx}
                  onClick={() => handleFocusStep(step, idx)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 text-xs ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/50 shadow-xs'
                      : step.isHighRiskSegment
                      ? 'border-red-200 bg-red-50/30 hover:bg-red-50/60'
                      : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100/70'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-full font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-blue-600 text-white'
                        : step.isHighRiskSegment
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-800 text-white'
                    }`}
                  >
                    {idx + 1}
                  </div>

                  <div className="flex-1 space-y-1">
                    <p className="font-bold text-slate-800 leading-snug">{step.instruction}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span>
                        Distance: <strong>{(step as any).distanceFromPrevM ?? step.distanceMeters ?? 0}m</strong>
                      </span>
                      {step.nearbyProtection && (
                        <>
                          <span>•</span>
                          <span className="text-emerald-700 font-bold flex items-center gap-1">
                            {step.nearbyProtection.type === 'water' && '💧'}
                            {step.nearbyProtection.type === 'cooling' && '❄'}
                            {step.nearbyProtection.type === 'shade' && '🌳'}
                            {step.nearbyProtection.type === 'healthcare' && '🏥'}
                            {step.nearbyProtection.name}
                            {step.nearbyProtection.distanceMeters && ` (~${step.nearbyProtection.distanceMeters}m)`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      step.thermalExposure === 'Extreme'
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : step.thermalExposure === 'High'
                        ? 'bg-orange-100 text-orange-700 border border-orange-200'
                        : step.thermalExposure === 'Moderate'
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {step.thermalExposure ? `${step.thermalExposure} Heat` : 'Heat n/a'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 8. Data Attribution & Transparency Footer */}
      <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 px-1 pt-2">
        <span>Routing: Google Routes API • Heat: calculated WBGT from Open-Meteo model data</span>
        <span>Protection points: Google Places (within 300 m of route)</span>
      </div>
    </div>
  );
};
