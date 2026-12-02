import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BatteryCharging,
  CheckCircle2,
  Compass,
  MapPin,
  Minus,
  Plus,
  Radio,
  ShieldCheck,
  Square,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ClientWsMessage, Direction, Nganya, TransitRoute } from '../types';
import { interpolateAlongStages } from '../utils/geo';
import { NganyaVisual } from './NganyaVisual';

interface CrewShareViewProps {
  routes: TransitRoute[];
  nganyas: Nganya[];
  sendCrewMessage: (msg: ClientWsMessage) => boolean;
  onRegistered: () => void;
}

export function CrewShareView({
  routes,
  nganyas,
  sendCrewMessage,
  onRegistered,
}: CrewShareViewProps) {
  const approvedNganyas = useMemo(
    () => nganyas.filter((n) => n.status === 'approved'),
    [nganyas]
  );

  const [selectedNganyaId, setSelectedNganyaId] = useState<string>(
    approvedNganyas[0]?.id ?? ''
  );
  const selectedNganya = useMemo(
    () => approvedNganyas.find((n) => n.id === selectedNganyaId) ?? approvedNganyas[0],
    [approvedNganyas, selectedNganyaId]
  );

  const [crewRole, setCrewRole] = useState<'Driver' | 'Conductor'>('Driver');
  const [crewName, setCrewName] = useState<string>(
    selectedNganya?.crewName ?? 'Benson Mwangi'
  );
  const [routeId, setRouteId] = useState<string>(
    selectedNganya?.routeId ?? routes[0]?.id ?? ''
  );
  const [direction, setDirection] = useState<Direction>('inbound');
  const [batterySaver, setBatterySaver] = useState<boolean>(false);
  const [gpsMode, setGpsMode] = useState<'device' | 'route'>('route');
  const [consentAccepted, setConsentAccepted] = useState<boolean>(true);
  const [seatsAvailable, setSeatsAvailable] = useState<number>(
    selectedNganya?.telemetry.seatsAvailable ?? 12
  );

  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [packetsSent, setPacketsSent] = useState<number>(0);
  const [liveCoords, setLiveCoords] = useState<{
    lat: number;
    lng: number;
    speedKmh: number;
    heading: number;
  } | null>(null);

  // Registration form state
  const [showRegister, setShowRegister] = useState(false);
  const [regName, setRegName] = useState('');
  const [regPlate, setRegPlate] = useState('');
  const [regSacco, setRegSacco] = useState('');
  const [regRouteId, setRegRouteId] = useState(routes[0]?.id ?? '');
  const [regCrewName, setRegCrewName] = useState('');
  const [regCrewPhone, setRegCrewPhone] = useState('');
  const [regCapacity, setRegCapacity] = useState<14 | 33>(33);
  const [regStatus, setRegStatus] = useState<string | null>(null);

  const progressRef = useRef<number>(0.18);
  const lastPacketTimeRef = useRef<number>(0);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!selectedNganya) return;
    if (!isSharing) {
      setCrewName(selectedNganya.crewName);
      setCrewRole(selectedNganya.crewRole);
      setRouteId(selectedNganya.routeId);
      setSeatsAvailable(selectedNganya.telemetry.seatsAvailable);
    }
  }, [selectedNganya, isSharing]);

  useEffect(() => {
    if (!regRouteId && routes[0]?.id) {
      setRegRouteId(routes[0].id);
    }
  }, [routes, regRouteId]);

  const activeRoute = useMemo(
    () => routes.find((r) => r.id === routeId) ?? routes[0],
    [routes, routeId]
  );

  // Manage live GPS streaming when isSharing is active
  useEffect(() => {
    if (!isSharing || !selectedNganya || !activeRoute) return;

    const minIntervalMs = batterySaver ? 12000 : 3000;
    const stationaryIntervalMs = 30000;

    if (gpsMode === 'device') {
      if (!('geolocation' in navigator)) {
        setGpsError(
          'Browser Geolocation is not available on this device. Switch to Route Drive GPS to broadcast.'
        );
        setIsSharing(false);
        return;
      }

      const watchId = navigator.geolocation.watchPosition(
        (position) => {
          const now = Date.now();
          const speedKmh = position.coords.speed
            ? Math.round(position.coords.speed * 3.6)
            : 0;
          const requiredGap =
            batterySaver && speedKmh < 3 ? stationaryIntervalMs : minIntervalMs;

          if (now - lastPacketTimeRef.current < requiredGap) {
            return;
          }
          lastPacketTimeRef.current = now;

          const lat = Number(position.coords.latitude.toFixed(6));
          const lng = Number(position.coords.longitude.toFixed(6));
          const heading = Math.round(position.coords.heading ?? 0);

          setLiveCoords({ lat, lng, speedKmh, heading });
          setLastSentAt(now);
          setPacketsSent((p) => p + 1);
          setGpsError(null);

          sendCrewMessage({
            type: 'crew:gps',
            nganyaId: selectedNganya.id,
            routeId: activeRoute.id,
            direction,
            batterySaver,
            lat,
            lng,
            heading,
            speedKmh,
            seatsAvailable,
          });
        },
        (err) => {
          setGpsError(
            `GPS permission or signal unavailable (${err.message}). You can switch to Route Drive GPS to test live broadcasting.`
          );
        },
        {
          enableHighAccuracy: !batterySaver,
          maximumAge: batterySaver ? 15000 : 3000,
          timeout: 10000,
        }
      );

      watchIdRef.current = watchId;
      return () => {
        navigator.geolocation.clearWatch(watchId);
        watchIdRef.current = null;
      };
    }

    // Route Drive GPS mode: streams real WebSocket GPS positions along the chosen Nairobi route
    const sendRouteTick = () => {
      const now = Date.now();
      progressRef.current += batterySaver ? 0.035 : 0.015;
      if (progressRef.current >= 0.96) {
        progressRef.current = 0.04;
      }
      const pos = interpolateAlongStages(
        activeRoute.stages,
        progressRef.current,
        direction
      );
      const speedKmh = 36;
      setLiveCoords({
        lat: Number(pos.lat.toFixed(6)),
        lng: Number(pos.lng.toFixed(6)),
        speedKmh,
        heading: pos.heading,
      });
      setLastSentAt(now);
      setPacketsSent((p) => p + 1);

      sendCrewMessage({
        type: 'crew:gps',
        nganyaId: selectedNganya.id,
        routeId: activeRoute.id,
        direction,
        batterySaver,
        lat: Number(pos.lat.toFixed(6)),
        lng: Number(pos.lng.toFixed(6)),
        heading: pos.heading,
        speedKmh,
        seatsAvailable,
      });
    };

    const interval = window.setInterval(
      sendRouteTick,
      batterySaver ? 12000 : 3000
    );
    return () => window.clearInterval(interval);
  }, [
    isSharing,
    gpsMode,
    batterySaver,
    selectedNganya,
    activeRoute,
    direction,
    seatsAvailable,
    sendCrewMessage,
  ]);

  const handleToggleSharing = () => {
    if (!selectedNganya || !activeRoute) return;

    if (isSharing) {
      sendCrewMessage({
        type: 'crew:stop',
        nganyaId: selectedNganya.id,
      });
      setIsSharing(false);
      return;
    }

    if (!consentAccepted) {
      setGpsError('Please confirm tracking consent before starting GPS sharing.');
      return;
    }

    setGpsError(null);
    const startPos = interpolateAlongStages(
      activeRoute.stages,
      progressRef.current,
      direction
    );
    const initialLat = Number(startPos.lat.toFixed(6));
    const initialLng = Number(startPos.lng.toFixed(6));

    const ok = sendCrewMessage({
      type: 'crew:start',
      nganyaId: selectedNganya.id,
      routeId: activeRoute.id,
      direction,
      crewName,
      crewRole,
      batterySaver,
      lat: initialLat,
      lng: initialLng,
      heading: startPos.heading,
      speedKmh: gpsMode === 'route' ? 34 : 0,
      seatsAvailable,
    });

    if (!ok) {
      setGpsError('WebSocket connection is reconnecting. Try again in a moment.');
      return;
    }

    setLiveCoords({
      lat: initialLat,
      lng: initialLng,
      speedKmh: gpsMode === 'route' ? 34 : 0,
      heading: startPos.heading,
    });
    lastPacketTimeRef.current = Date.now();
    setLastSentAt(Date.now());
    setPacketsSent((p) => p + 1);
    setIsSharing(true);
  };

  const handleSeatsChange = (delta: number) => {
    if (!selectedNganya) return;
    const next = Math.max(
      0,
      Math.min(selectedNganya.telemetry.capacity, seatsAvailable + delta)
    );
    setSeatsAvailable(next);
    if (isSharing) {
      sendCrewMessage({
        type: 'crew:seats',
        nganyaId: selectedNganya.id,
        seatsAvailable: next,
      });
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegStatus(null);
    try {
      const res = await fetch('/api/crew/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName,
          plate: regPlate,
          sacco: regSacco,
          routeId: regRouteId,
          crewName: regCrewName,
          crewRole,
          crewPhone: regCrewPhone,
          capacity: regCapacity,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRegStatus(data.error ?? 'Failed to submit registration.');
        return;
      }
      setRegStatus(
        `${data.nganya.name} (${data.nganya.plate}) added to the fleet and ready to share GPS.`
      );
      setSelectedNganyaId(data.nganya.id);
      setShowRegister(false);
      setRegName('');
      setRegPlate('');
      setRegSacco('');
      setRegCrewName('');
      setRegCrewPhone('');
      onRegistered();
    } catch {
      setRegStatus('Network error submitting registration.');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
      {/* Unmistakable "You are being tracked" live indicator */}
      {isSharing && selectedNganya && (
        <div
          role="status"
          aria-live="polite"
          className="mb-6 flex flex-col justify-between gap-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3">
            <span className="mt-1 inline-flex h-3 w-3 shrink-0 rounded-full bg-emerald-600 animate-pulse" />
            <div>
              <p className="font-display text-sm font-bold">
                You are being tracked — Live GPS sharing active
              </p>
              <p className="mt-0.5 text-xs text-emerald-900">
                Broadcasting {selectedNganya.name} ({selectedNganya.plate}) on Route{' '}
                {activeRoute?.code} ({direction === 'inbound' ? 'To CBD' : 'Outbound'}) ·{' '}
                <span className="font-mono tabular-nums">
                  {packetsSent} updates sent
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleSharing}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>Stop Sharing</span>
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Crew Sign-in & Shift Configuration */}
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                Crew GPS Broadcaster
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Log in for your shift, pick your nganya and route, and stream live location to waiting passengers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRegister((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{showRegister ? 'Back to Shift' : 'Register Nganya'}</span>
            </button>
          </div>

          {showRegister ? (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Register New Nganya & Crew
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Nganya Name
                  </label>
                  <input
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Souljah"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Number Plate
                  </label>
                  <input
                    required
                    value={regPlate}
                    onChange={(e) => setRegPlate(e.target.value)}
                    placeholder="e.g. KDP 309A"
                    className="mt-1 w-full rounded-lg border border-slate-200 font-mono text-sm uppercase px-3 py-2 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Sacco Name
                  </label>
                  <input
                    required
                    value={regSacco}
                    onChange={(e) => setRegSacco(e.target.value)}
                    placeholder="e.g. Super Metro"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Primary Route
                  </label>
                  <select
                    value={regRouteId}
                    onChange={(e) => setRegRouteId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        Route {r.code} · {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Crew Full Name
                  </label>
                  <input
                    required
                    value={regCrewName}
                    onChange={(e) => setRegCrewName(e.target.value)}
                    placeholder="e.g. John Kamau"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Phone Number
                  </label>
                  <input
                    value={regCrewPhone}
                    onChange={(e) => setRegCrewPhone(e.target.value)}
                    placeholder="+254 7..."
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-slate-700">Capacity:</span>
                {[14, 33].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setRegCapacity(cap as 14 | 33)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      regCapacity === cap
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {cap} Seater
                  </button>
                ))}
              </div>
              {regStatus && (
                <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-900">
                  {regStatus}
                </p>
              )}
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Register & Join Fleet
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Crew Role & Name */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Crew Role
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                    {(['Driver', 'Conductor'] as const).map((role) => (
                      <button
                        key={role}
                        type="button"
                        disabled={isSharing}
                        onClick={() => setCrewRole(role)}
                        className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                          crewRole === role
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        } disabled:opacity-60`}
                      >
                        {role}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="crew-name"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Crew Name
                  </label>
                  <input
                    id="crew-name"
                    type="text"
                    disabled={isSharing}
                    value={crewName}
                    onChange={(e) => setCrewName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* Nganya & Route Picker */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="crew-nganya"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Select Nganya
                  </label>
                  <select
                    id="crew-nganya"
                    disabled={isSharing}
                    value={selectedNganya?.id ?? ''}
                    onChange={(e) => setSelectedNganyaId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  >
                    {approvedNganyas.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} · {n.plate} ({n.sacco})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="crew-route"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Active Route
                  </label>
                  <select
                    id="crew-route"
                    disabled={isSharing}
                    value={routeId}
                    onChange={(e) => setRouteId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  >
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        Route {r.code} · {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Direction & GPS Source */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium text-slate-700">
                    Trip Direction
                  </span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDirection('inbound')}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        direction === 'inbound'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      To CBD
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirection('outbound')}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        direction === 'outbound'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Outbound
                    </button>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700">
                    GPS Input Source
                  </span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={() => setGpsMode('device')}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        gpsMode === 'device'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      } disabled:opacity-60`}
                    >
                      Phone GPS
                    </button>
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={() => setGpsMode('route')}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        gpsMode === 'route'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      } disabled:opacity-60`}
                    >
                      Route Drive GPS
                    </button>
                  </div>
                </div>
              </div>

              {/* Battery Saver & Seats Available */}
              <div className="grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                  <div className="pr-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <BatteryCharging className="h-4 w-4 text-emerald-600" />
                      <span>Battery Saver</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {batterySaver
                        ? '12s moving · 30s when stopped'
                        : 'Normal cadence (every 3s)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={batterySaver}
                    onClick={() => setBatterySaver((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      batterySaver ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        batterySaver ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Users className="h-4 w-4 text-slate-700" />
                      <span>Seats Available</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      {seatsAvailable} of {selectedNganya?.telemetry.capacity ?? 33} free
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSeatsChange(-1)}
                      aria-label="Decrease free seats"
                      className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSeatsChange(1)}
                      aria-label="Increase free seats"
                      className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Explicit Privacy & ODPC Consent */}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  disabled={isSharing}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                <span>
                  <strong className="text-slate-900">Tracking consent:</strong> I agree to share live GPS coordinates while on shift. Tracking stops immediately when I switch sharing off.
                </span>
              </label>

              {gpsError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {gpsError}
                </p>
              )}

              {/* Primary Start / Stop Switch */}
              <button
                type="button"
                onClick={handleToggleSharing}
                className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-semibold text-white transition-colors ${
                  isSharing
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {isSharing ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    <span>Stop Sharing Location</span>
                  </>
                ) : (
                  <>
                    <Radio className="h-4 w-4" />
                    <span>Start Sharing Live GPS</span>
                  </>
                )}
              </button>
            </div>
          )}
        </section>

        {/* Right: Live Crew Vehicle Card & Telemetry Readout */}
        <aside className="space-y-5 lg:col-span-5">
          {selectedNganya && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <NganyaVisual
                name={selectedNganya.name}
                plate={selectedNganya.plate}
                sacco={selectedNganya.sacco}
                photoUrl={selectedNganya.photoUrl}
                accentColor={selectedNganya.accentColor}
                className="h-48 w-full"
              />
              <div className="space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>Active Fleet Vehicle</span>
                  </div>
                  <span className="text-xs font-medium text-slate-700">
                    {isSharing ? 'Live on Passenger Map' : 'Standby'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs">
                  <div>
                    <p className="text-slate-500">Coordinates</p>
                    <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {liveCoords
                        ? `${liveCoords.lat.toFixed(4)}, ${liveCoords.lng.toFixed(4)}`
                        : `${selectedNganya.telemetry.lat.toFixed(4)}, ${selectedNganya.telemetry.lng.toFixed(4)}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Speed & Heading</p>
                    <p className="mt-0.5 flex items-center gap-1 font-mono font-medium text-slate-900 tabular-nums">
                      <Compass className="h-3.5 w-3.5 text-slate-400" />
                      {liveCoords?.speedKmh ?? selectedNganya.telemetry.speedKmh} km/h ·{' '}
                      {liveCoords?.heading ?? selectedNganya.telemetry.heading}°
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Next Stage</p>
                    <p className="mt-0.5 flex items-center gap-1 font-medium text-slate-900">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      <span className="truncate">
                        {selectedNganya.telemetry.nextStageName}
                      </span>
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Last Packet</p>
                    <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {lastSentAt
                        ? new Date(lastSentAt).toLocaleTimeString()
                        : 'Not started'}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Why crews share on Rada</span>
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Passengers save their favourite nganyas and get 5-minute arrival alerts, filling seats faster along the corridor with zero commission fees.
                  </p>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
