import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  Map as GoogleMap,
  Polyline,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Compass,
  Flag,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { NAIROBI_CENTER } from '../data/nairobiSeed';
import type { Nganya, Stage, TransitRoute } from '../types';
import { estimateEtaMinutes, haversineKm } from '../utils/geo';
import { NganyaVisual } from './NganyaVisual';

interface PassengerMapViewProps {
  routes: TransitRoute[];
  nganyas: Nganya[];
  loading: boolean;
  onReportSubmitted: () => void;
}

const FAVOURITES_STORAGE_KEY = 'rada_favourite_nganyas';
const ALERTS_STORAGE_KEY = 'rada_arrival_alerts_enabled';

interface ArrivalAlert {
  key: string;
  nganyaId: string;
  nganyaName: string;
  plate: string;
  routeCode: string;
  stageId: string;
  stageName: string;
  etaMinutes: number;
  distanceKm: number;
  triggeredAt: number;
}

function MapCameraSync({
  focusTarget,
  selectedRoute,
}: {
  focusTarget: { lat: number; lng: number; zoom?: number; ts: number } | null;
  selectedRoute: TransitRoute | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    if (focusTarget.zoom) {
      map.setZoom(focusTarget.zoom);
    }
  }, [map, focusTarget]);

  useEffect(() => {
    if (!map || !selectedRoute || selectedRoute.stages.length < 2) return;
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const s of selectedRoute.stages) {
      if (s.lat > north) north = s.lat;
      if (s.lat < south) south = s.lat;
      if (s.lng > east) east = s.lng;
      if (s.lng < west) west = s.lng;
    }
    map.fitBounds({ north, south, east, west }, 56);
  }, [map, selectedRoute]);

  return null;
}

function FallbackSchematicMap({
  routes,
  nganyas,
  selectedNganyaId,
  userLocation,
  onSelectNganya,
}: {
  routes: TransitRoute[];
  nganyas: Nganya[];
  selectedNganyaId: string | null;
  userLocation: { lat: number; lng: number } | null;
  onSelectNganya: (id: string) => void;
}) {
  // Normalize Nairobi coordinates into SVG viewport 0..800 x 0..500
  const minLat = -1.41;
  const maxLat = -1.20;
  const minLng = 36.64;
  const maxLng = 36.93;

  const project = (lat: number, lng: number) => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 740 + 30;
    const y = ((maxLat - lat) / (maxLat - minLat)) * 440 + 30;
    return { x, y };
  };

  return (
    <div className="relative h-full w-full bg-slate-100">
      <svg
        viewBox="0 0 800 500"
        className="h-full w-full"
        role="img"
        aria-label="Nairobi transit corridors live radar"
      >
        <rect width="800" height="500" fill="#f1f5f9" />
        {routes.map((route) => {
          const pts = route.stages
            .map((s) => {
              const p = project(s.lat, s.lng);
              return `${p.x},${p.y}`;
            })
            .join(' ');
          return (
            <g key={route.id}>
              <polyline
                points={pts}
                fill="none"
                stroke={route.color}
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
              />
              {route.stages.map((st) => {
                const p = project(st.lat, st.lng);
                return (
                  <g key={st.id}>
                    <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                    <text
                      x={p.x + 7}
                      y={p.y + 3}
                      fontSize="9"
                      fill="#475569"
                      fontFamily="Public Sans, sans-serif"
                    >
                      {st.name.split('/')[0].trim()}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
        {nganyas.map((n) => {
          const p = project(n.telemetry.lat, n.telemetry.lng);
          const isSelected = n.id === selectedNganyaId;
          return (
            <g
              key={n.id}
              transform={`translate(${p.x}, ${p.y})`}
              onClick={() => onSelectNganya(n.id)}
              className="cursor-pointer"
            >
              <circle
                r={isSelected ? 11 : 8}
                fill={n.accentColor}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <text
                x="12"
                y="4"
                fontSize="11"
                fontWeight="600"
                fill="#0f172a"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {n.name}
              </text>
            </g>
          );
        })}
        {userLocation && (() => {
          const p = project(userLocation.lat, userLocation.lng);
          return (
            <g transform={`translate(${p.x}, ${p.y})`}>
              <circle r="10" fill="#2563eb" opacity="0.2" />
              <circle r="5" fill="#2563eb" stroke="#ffffff" strokeWidth="2" />
            </g>
          );
        })()}
      </svg>
    </div>
  );
}

export function PassengerMapView({
  routes,
  nganyas,
  loading,
  onReportSubmitted,
}: PassengerMapViewProps) {
  const apiStatus = useApiLoadingStatus();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState<string>('all');
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState<string>('st-111-3');
  const [selectedNganyaId, setSelectedNganyaId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    ts: number;
  } | null>(null);

  const [favourites, setFavourites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(FAVOURITES_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as string[];
    } catch {
      // Ignore storage error
    }
    return ['ng-mood', 'ng-catalyst'];
  });

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ALERTS_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [arrivalAlerts, setArrivalAlerts] = useState<ArrivalAlert[]>([]);
  const dismissedAlertKeysRef = useRef<Record<string, boolean>>({});
  const notifiedIdsRef = useRef<Record<string, number>>({});
  const [reportReason, setReportReason] = useState('');
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locationStatus, setLocationStatus] = useState<
    'locating' | 'active' | 'denied' | 'unavailable'
  >('locating');

  const requestUserLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationStatus('unavailable');
      return;
    }
    setLocationStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocationStatus('active');
      },
      (err) => {
        setLocationStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationStatus('unavailable');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocationStatus('active');
      },
      (err) => {
        setLocationStatus((prev) =>
          prev === 'active'
            ? prev
            : err.code === err.PERMISSION_DENIED
              ? 'denied'
              : 'unavailable'
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(favourites));
    } catch {
      // Ignore storage error
    }
  }, [favourites]);

  useEffect(() => {
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, String(notificationsEnabled));
    } catch {
      // Ignore storage error
    }
  }, [notificationsEnabled]);

  const routesById = useMemo(() => {
    const dict: Record<string, TransitRoute> = {};
    for (const r of routes) dict[r.id] = r;
    return dict;
  }, [routes]);

  const approvedActiveNganyas = useMemo(
    () => nganyas.filter((n) => n.status === 'approved'),
    [nganyas]
  );

  const selectedRoute =
    selectedRouteId === 'all' ? null : (routesById[selectedRouteId] ?? null);

  const availableStages = useMemo(() => {
    if (selectedRoute) return selectedRoute.stages;
    return routes.flatMap((r) => r.stages);
  }, [routes, selectedRoute]);

  const selectedStage: Stage | undefined = useMemo(() => {
    return (
      availableStages.find((s) => s.id === selectedStageId) ??
      availableStages[0]
    );
  }, [availableStages, selectedStageId]);

  useEffect(() => {
    if (selectedRoute && selectedRoute.stages.length > 0) {
      const stillExists = selectedRoute.stages.some(
        (s) => s.id === selectedStageId
      );
      if (!stillExists) {
        const mid =
          selectedRoute.stages[Math.min(2, selectedRoute.stages.length - 1)];
        setSelectedStageId(mid.id);
      }
    }
  }, [selectedRoute, selectedStageId]);

  const filteredNganyas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvedActiveNganyas
      .filter((n) => {
        if (selectedRouteId !== 'all' && n.routeId !== selectedRouteId) {
          return false;
        }
        if (onlyFavourites && !favourites.includes(n.id)) {
          return false;
        }
        if (!q) return true;
        const route = routesById[n.routeId];
        return (
          n.name.toLowerCase().includes(q) ||
          n.plate.toLowerCase().includes(q) ||
          n.sacco.toLowerCase().includes(q) ||
          (route?.code.toLowerCase().includes(q) ?? false) ||
          (route?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .map((n) => {
        const eta = selectedStage
          ? estimateEtaMinutes(
              { lat: n.telemetry.lat, lng: n.telemetry.lng },
              n.telemetry.speedKmh,
              selectedStage
            )
          : { distanceKm: 0, etaMinutes: 0 };
        return {
          nganya: n,
          route: routesById[n.routeId],
          distanceKm: eta.distanceKm,
          etaMinutes: eta.etaMinutes,
        };
      })
      .sort((a, b) => {
        if (a.nganya.telemetry.isSharing !== b.nganya.telemetry.isSharing) {
          return a.nganya.telemetry.isSharing ? -1 : 1;
        }
        return a.etaMinutes - b.etaMinutes;
      });
  }, [
    approvedActiveNganyas,
    selectedRouteId,
    onlyFavourites,
    favourites,
    searchQuery,
    routesById,
    selectedStage,
  ]);

  // Favourites approaching within 5 minutes of the passenger's selected waiting stage
  const approachingFavourites = useMemo(() => {
    if (!selectedStage) return [];
    return approvedActiveNganyas
      .filter((n) => favourites.includes(n.id) && n.telemetry.isSharing)
      .map((n) => {
        const eta = estimateEtaMinutes(
          { lat: n.telemetry.lat, lng: n.telemetry.lng },
          n.telemetry.speedKmh,
          selectedStage
        );
        return {
          nganya: n,
          route: routesById[n.routeId],
          distanceKm: eta.distanceKm,
          etaMinutes: eta.etaMinutes,
        };
      })
      .filter((item) => item.etaMinutes <= 5)
      .sort((a, b) => a.etaMinutes - b.etaMinutes);
  }, [approvedActiveNganyas, favourites, selectedStage, routesById]);

  useEffect(() => {
    if (!selectedStage) {
      setArrivalAlerts([]);
      return;
    }

    if (!notificationsEnabled) {
      setArrivalAlerts([]);
      return;
    }

    const activeKeys: Record<string, boolean> = {};
    const nextAlerts: ArrivalAlert[] = [];
    const now = Date.now();

    for (const item of approachingFavourites) {
      const key = `${item.nganya.id}:${selectedStage.id}`;
      activeKeys[key] = true;

      if (!dismissedAlertKeysRef.current[key]) {
        nextAlerts.push({
          key,
          nganyaId: item.nganya.id,
          nganyaName: item.nganya.name,
          plate: item.nganya.plate,
          routeCode: item.route?.code ?? '?',
          stageId: selectedStage.id,
          stageName: selectedStage.name,
          etaMinutes: item.etaMinutes,
          distanceKm: item.distanceKm,
          triggeredAt: now,
        });
      }

      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        const lastNotified = notifiedIdsRef.current[key] ?? 0;
        if (now - lastNotified > 120000) {
          notifiedIdsRef.current[key] = now;
          new Notification(
            `Rada Alert: ${item.nganya.name} is ${item.etaMinutes} min away`,
            {
              body: `${item.nganya.plate} (Route ${item.route?.code ?? '?'}) approaching ${selectedStage.name}`,
            }
          );
        }
      }
    }

    // Reset dismissals for nganyas that have moved outside the 5-minute window
    for (const key of Object.keys(dismissedAlertKeysRef.current)) {
      if (!activeKeys[key]) {
        delete dismissedAlertKeysRef.current[key];
      }
    }

    setArrivalAlerts(nextAlerts);
  }, [approachingFavourites, notificationsEnabled, selectedStage]);

  const dismissArrivalAlert = useCallback((key: string) => {
    dismissedAlertKeysRef.current[key] = true;
    setArrivalAlerts((prev) => prev.filter((a) => a.key !== key));
  }, []);

  const toggleFavourite = useCallback((id: string) => {
    setFavourites((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleEnableAlerts = async () => {
    const nextEnabled = !notificationsEnabled;
    setNotificationsEnabled(nextEnabled);
    if (nextEnabled) {
      dismissedAlertKeysRef.current = {};
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default'
      ) {
        try {
          await Notification.requestPermission();
        } catch {
          // Ignore permission prompt cancellation
        }
      }
    }
  };

  const handleSelectNganya = (n: Nganya) => {
    setSelectedNganyaId(n.id);
    setShowReportForm(false);
    setReportFeedback(null);
    setFocusTarget({
      lat: n.telemetry.lat,
      lng: n.telemetry.lng,
      zoom: 14,
      ts: Date.now(),
    });
  };

  const selectedProfile = useMemo(
    () =>
      filteredNganyas.find((i) => i.nganya.id === selectedNganyaId) ??
      (selectedNganyaId
        ? (() => {
            const found = approvedActiveNganyas.find(
              (n) => n.id === selectedNganyaId
            );
            if (!found) return null;
            const eta = selectedStage
              ? estimateEtaMinutes(
                  { lat: found.telemetry.lat, lng: found.telemetry.lng },
                  found.telemetry.speedKmh,
                  selectedStage
                )
              : { distanceKm: 0, etaMinutes: 0 };
            return {
              nganya: found,
              route: routesById[found.routeId],
              distanceKm: eta.distanceKm,
              etaMinutes: eta.etaMinutes,
            };
          })()
        : null),
    [
      filteredNganyas,
      selectedNganyaId,
      approvedActiveNganyas,
      selectedStage,
      routesById,
    ]
  );

  const selectedDistanceFromUserKm = useMemo(() => {
    if (!selectedProfile || !userLocation) return null;
    return haversineKm(userLocation, {
      lat: selectedProfile.nganya.telemetry.lat,
      lng: selectedProfile.nganya.telemetry.lng,
    });
  }, [selectedProfile, userLocation]);

  const handleSubmitReport = async (nganyaId: string) => {
    setReportSubmitting(true);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nganyaId,
          reason: reportReason.trim() || 'Wrong GPS location reported by passenger',
        }),
      });
      if (!res.ok) throw new Error('Failed to send report');
      setReportReason('');
      setShowReportForm(false);
      setReportFeedback('Location report sent to admin review.');
      onReportSubmitted();
    } catch {
      setReportFeedback('Could not submit report right now.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const mapUnavailable =
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE;

  const visibleRoutes = useMemo(() => {
    if (selectedRoute) return [selectedRoute];
    return routes;
  }, [routes, selectedRoute]);

  return (
    <div className="flex h-[calc(100vh-65px)] flex-col lg:flex-row">
      {/* Left Fleet & Stage Radar Panel */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:h-full lg:w-[410px] lg:border-r lg:border-b-0">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                Live Nganya Radar
              </h1>
              <p className="text-xs text-slate-500">
                {approvedActiveNganyas.filter((n) => n.telemetry.isSharing).length} sharing live GPS across {routes.length} Nairobi routes
              </p>
            </div>
            <button
              type="button"
              onClick={handleEnableAlerts}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                notificationsEnabled
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Toggle 5-minute arrival alerts for favourites"
            >
              {notificationsEnabled ? (
                <BellRing className="h-3.5 w-3.5 text-amber-600" />
              ) : (
                <Bell className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>{notificationsEnabled ? 'Alerts On' : 'Alerts Off'}</span>
            </button>
          </div>

          {/* Search by route, sacco, name or plate */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search plate, nganya name, sacco, or route..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Route Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedRouteId('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedRouteId === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Routes
            </button>
            {routes.map((route) => (
              <button
                key={route.id}
                type="button"
                onClick={() => setSelectedRouteId(route.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedRouteId === route.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {route.code}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyFavourites((v) => !v)}
              className={`ml-auto inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                onlyFavourites
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              <span>Saved</span>
            </button>
          </div>

          {/* Stage Selector for Live ETA */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="waiting-stage"
              className="text-xs font-medium text-slate-600 whitespace-nowrap shrink-0"
            >
              Waiting at
            </label>
            <select
              id="waiting-stage"
              value={selectedStage?.id ?? ''}
              onChange={(e) => {
                setSelectedStageId(e.target.value);
                const st = availableStages.find((s) => s.id === e.target.value);
                if (st) {
                  setFocusTarget({
                    lat: st.lat,
                    lng: st.lng,
                    zoom: 13,
                    ts: Date.now(),
                  });
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {availableStages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 5-Minute Favourite Arrival Alert Banner */}
        {notificationsEnabled && approachingFavourites.length > 0 && selectedStage && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5">
            <div className="flex items-start gap-2.5">
              <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="min-w-0 flex-1 text-xs text-amber-950">
                <p className="font-semibold">
                  Favourite within 5 min of {selectedStage.name}
                </p>
                {approachingFavourites.map((item) => (
                  <button
                    key={item.nganya.id}
                    type="button"
                    onClick={() => handleSelectNganya(item.nganya)}
                    className="mt-0.5 block text-left text-amber-900 underline-offset-2 hover:underline"
                  >
                    {item.nganya.name} ({item.nganya.plate}) · ~{item.etaMinutes} min away ({item.distanceKm} km)
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Live Nganya List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {loading ? (
            <div className="space-y-3 p-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-lg bg-slate-100"
                />
              ))}
            </div>
          ) : filteredNganyas.length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-display text-sm font-semibold text-slate-900">
                No nganyas match your filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try clearing your search or switching back to All Routes.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedRouteId('all');
                  setOnlyFavourites(false);
                }}
                className="mt-3 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filteredNganyas.map(({ nganya, route, distanceKm, etaMinutes }) => {
              const isSelected = nganya.id === selectedNganyaId;
              const isFav = favourites.includes(nganya.id);
              const isLive = nganya.telemetry.isSharing;
              return (
                <div
                  key={nganya.id}
                  onClick={() => handleSelectNganya(nganya)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectNganya(nganya);
                    }
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: isLive
                            ? route?.color ?? nganya.accentColor
                            : '#94a3b8',
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-display text-sm font-bold text-slate-900">
                        {nganya.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {nganya.plate}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <span className="font-medium text-slate-800">
                        Route {route?.code ?? '?'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{nganya.sacco}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {nganya.telemetry.seatsAvailable} seats free
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                      <span>
                        {isLive
                          ? `Next: ${nganya.telemetry.nextStageName}`
                          : 'Offline · Last parked'}
                      </span>
                      {nganya.telemetry.source === 'crew-device' && isLive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-emerald-700">
                            Crew GPS
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {isLive ? `${etaMinutes} min` : 'Offline'}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {isLive ? `${distanceKm} km` : '—'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavourite(nganya.id);
                      }}
                      aria-label={
                        isFav ? `Remove ${nganya.name} from saved` : `Save ${nganya.name}`
                      }
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/70 hover:text-amber-600"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          isFav ? 'fill-amber-500 text-amber-500' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Map Viewport */}
      <main className="relative min-h-[420px] flex-1 bg-slate-100">
        {mapUnavailable ? (
          <FallbackSchematicMap
            routes={visibleRoutes}
            nganyas={filteredNganyas.map((i) => i.nganya)}
            selectedNganyaId={selectedNganyaId}
            userLocation={userLocation}
            onSelectNganya={(id) => {
              const found = approvedActiveNganyas.find((n) => n.id === id);
              if (found) handleSelectNganya(found);
            }}
          />
        ) : (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={NAIROBI_CENTER}
            defaultZoom={12}
            gestureHandling="greedy"
            disableDefaultUI={false}
            streetViewControl={false}
            mapTypeControl={false}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="h-full w-full"
          >
            <MapCameraSync
              focusTarget={focusTarget}
              selectedRoute={selectedRoute}
            />

            {/* Route Corridors */}
            {visibleRoutes.map((route) => (
              <Polyline
                key={route.id}
                path={route.stages.map((s) => ({ lat: s.lat, lng: s.lng }))}
                strokeColor={route.color}
                strokeOpacity={selectedRoute ? 0.9 : 0.65}
                strokeWeight={selectedRoute ? 5 : 3.5}
              />
            ))}

            {/* Stage Pins */}
            {visibleRoutes.flatMap((route) =>
              route.stages.map((stage) => {
                const isWaitingStage = stage.id === selectedStage?.id;
                return (
                  <AdvancedMarker
                    key={stage.id}
                    position={{ lat: stage.lat, lng: stage.lng }}
                    title={stage.name}
                    onClick={() => {
                      setSelectedRouteId(route.id);
                      setSelectedStageId(stage.id);
                    }}
                  >
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium shadow-sm ${
                          isWaitingStage
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white/95 text-slate-800'
                        }`}
                      >
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="max-w-[120px] truncate">
                          {stage.name.split('/')[0].trim()}
                        </span>
                      </div>
                    </div>
                  </AdvancedMarker>
                );
              })
            )}

            {/* Moving Nganya Markers */}
            {filteredNganyas.map(({ nganya, route }) => {
              const isSelected = nganya.id === selectedNganyaId;
              const isLive = nganya.telemetry.isSharing;
              const isFav = favourites.includes(nganya.id);
              const color = isLive
                ? route?.color ?? nganya.accentColor
                : '#64748b';

              return (
                <AdvancedMarker
                  key={nganya.id}
                  position={{
                    lat: nganya.telemetry.lat,
                    lng: nganya.telemetry.lng,
                  }}
                  title={`${nganya.name} (${nganya.plate})`}
                  zIndex={isSelected ? 50 : isLive ? 20 : 10}
                  onClick={() => handleSelectNganya(nganya)}
                >
                  <div className="flex flex-col items-center">
                    <div
                      className={`flex items-center gap-1.5 rounded-lg border-2 px-2 py-1 text-xs font-semibold shadow-md transition-transform ${
                        isSelected ? 'scale-110' : 'hover:scale-105'
                      }`}
                      style={{
                        backgroundColor: '#0f172a',
                        borderColor: isSelected ? '#f59e0b' : color,
                        color: '#ffffff',
                      }}
                    >
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold text-white"
                        style={{ backgroundColor: color }}
                      >
                        <Navigation
                          className="h-3 w-3"
                          style={{
                            transform: `rotate(${nganya.telemetry.heading}deg)`,
                          }}
                        />
                      </span>
                      <span className="whitespace-nowrap">{nganya.name}</span>
                      {isFav && (
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      )}
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* User Device Geolocation Marker */}
            {userLocation && (
              <AdvancedMarker
                position={userLocation}
                title="Your current location"
                zIndex={40}
              >
                <div className="relative flex items-center justify-center">
                  <span className="absolute h-7 w-7 rounded-full bg-blue-500/25" />
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-blue-600 shadow" />
                </div>
              </AdvancedMarker>
            )}
          </GoogleMap>
        )}

        {/* Floating Favourite Arrival Alert Notification Toasts */}
        {notificationsEnabled && arrivalAlerts.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="absolute top-3 left-3 z-20 flex max-w-xs flex-col gap-2 sm:max-w-sm"
          >
            {arrivalAlerts.map((alert) => (
              <div
                key={alert.key}
                className="rounded-xl border border-amber-300 bg-white p-3.5 shadow-lg"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0">
                      <p className="font-display text-xs font-bold text-slate-900">
                        Favourite Arrival Alert · ~{alert.etaMinutes} min away
                      </p>
                      <p className="mt-0.5 text-xs text-slate-700">
                        {alert.nganyaName} ({alert.plate}) · Route {alert.routeCode} is{' '}
                        <span className="font-mono font-medium tabular-nums">
                          {alert.distanceKm} km
                        </span>{' '}
                        from {alert.stageName}.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissArrivalAlert(alert.key)}
                    aria-label="Dismiss arrival alert"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const found = approvedActiveNganyas.find(
                        (n) => n.id === alert.nganyaId
                      );
                      if (found) handleSelectNganya(found);
                    }}
                    className="rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                  >
                    Track on Map
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Quick Recenter on User Device Location */}
        <div className="absolute top-3 right-3 z-10">
          <button
            type="button"
            onClick={() => {
              if (userLocation) {
                setFocusTarget({
                  lat: userLocation.lat,
                  lng: userLocation.lng,
                  zoom: 14,
                  ts: Date.now(),
                });
              } else {
                requestUserLocation();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            <LocateFixed
              className={`h-3.5 w-3.5 ${
                locationStatus === 'active' ? 'text-blue-600' : 'text-slate-500'
              }`}
            />
            <span>
              {locationStatus === 'active'
                ? 'My Location'
                : locationStatus === 'locating'
                  ? 'Locating...'
                  : 'Enable Location'}
            </span>
          </button>
        </div>

        {/* Nganya Profile Drawer / Card */}
        {selectedProfile && (
          <section
            aria-label="Selected nganya profile"
            className="absolute right-4 bottom-4 left-4 z-20 max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg sm:left-auto sm:w-[380px]"
          >
            <div className="relative">
              <NganyaVisual
                name={selectedProfile.nganya.name}
                plate={selectedProfile.nganya.plate}
                sacco={selectedProfile.nganya.sacco}
                photoUrl={selectedProfile.nganya.photoUrl}
                accentColor={selectedProfile.nganya.accentColor}
                className="h-36 w-full"
              />
              <button
                type="button"
                onClick={() => setSelectedNganyaId(null)}
                aria-label="Close nganya profile"
                className="absolute top-2.5 right-2.5 rounded-lg bg-slate-950/70 p-1.5 text-white hover:bg-slate-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Route {selectedProfile.route?.code ?? '?'} ·{' '}
                  {selectedProfile.route?.name ?? ''}
                </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedProfile.nganya.telemetry.isSharing
                    ? `${selectedProfile.nganya.telemetry.speedKmh} km/h`
                    : 'Offline'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-slate-200 py-2.5 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-slate-500">From You</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {selectedDistanceFromUserKm !== null
                      ? selectedDistanceFromUserKm < 1
                        ? `${Math.round(selectedDistanceFromUserKm * 1000)} m`
                        : `${selectedDistanceFromUserKm.toFixed(1)} km`
                      : locationStatus === 'locating'
                        ? 'Locating...'
                        : 'No GPS'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">ETA to Stage</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {selectedProfile.nganya.telemetry.isSharing
                      ? `~${selectedProfile.etaMinutes} min`
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Seats Free</p>
                  <p className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-slate-900 tabular-nums">
                    <Users className="h-3.5 w-3.5 text-slate-500" />
                    {selectedProfile.nganya.telemetry.seatsAvailable}/
                    {selectedProfile.nganya.telemetry.capacity}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Direction</p>
                  <p className="mt-0.5 flex items-center gap-1 font-medium text-slate-900">
                    <Compass className="h-3.5 w-3.5 text-slate-500" />
                    {selectedProfile.nganya.telemetry.direction === 'inbound'
                      ? 'To CBD'
                      : 'Outbound'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Crew: <strong className="text-slate-900">{selectedProfile.nganya.crewName}</strong> ({selectedProfile.nganya.crewRole})
                </span>
                <span>Vibe: {selectedProfile.nganya.vibe}</span>
              </div>

              {reportFeedback && (
                <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800">
                  {reportFeedback}
                </p>
              )}

              {showReportForm ? (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <label
                    htmlFor="report-reason"
                    className="block text-xs font-medium text-slate-700"
                  >
                    What looks wrong with this GPS pin?
                  </label>
                  <input
                    id="report-reason"
                    type="text"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="e.g. Stuck at stage for 20 mins / wrong road"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReportForm(false)}
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={reportSubmitting}
                      onClick={() => handleSubmitReport(selectedProfile.nganya.id)}
                      className="rounded-md bg-rose-600 px-3 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {reportSubmitting ? 'Sending...' : 'Submit Report'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleFavourite(selectedProfile.nganya.id)}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      favourites.includes(selectedProfile.nganya.id)
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        favourites.includes(selectedProfile.nganya.id)
                          ? 'fill-amber-500 text-amber-500'
                          : ''
                      }`}
                    />
                    <span>
                      {favourites.includes(selectedProfile.nganya.id)
                        ? 'Favourited'
                        : 'Favourite'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReportForm(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Flag className="h-3.5 w-3.5 text-rose-600" />
                    <span>Report Wrong Location</span>
                  </button>
                </div>
              )}

              {selectedProfile.nganya.reportCount > 0 && (
                <p className="flex items-center gap-1.5 text-[11px] text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {selectedProfile.nganya.reportCount} location report(s) under admin review
                  </span>
                </p>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
