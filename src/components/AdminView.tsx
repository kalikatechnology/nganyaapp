import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  MapPin,
  Plus,
  Route as RouteIcon,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { LocationReport, Nganya, TransitRoute } from '../types';

interface AdminViewProps {
  routes: TransitRoute[];
  nganyas: Nganya[];
  reports: LocationReport[];
  onRefresh: () => void;
}

export function AdminView({
  routes,
  nganyas,
  reports,
  onRefresh,
}: AdminViewProps) {
  const [activeTab, setActiveTab] = useState<'fleet' | 'routes'>('fleet');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add route form state
  const [newRouteCode, setNewRouteCode] = useState('');
  const [newRouteName, setNewRouteName] = useState('');
  const [newRouteCorridor, setNewRouteCorridor] = useState('');
  const [newRouteColor, setNewRouteColor] = useState('#0284C7');

  // Add stage form state
  const [stageRouteId, setStageRouteId] = useState(routes[0]?.id ?? '');
  const [stageName, setStageName] = useState('');
  const [stageLat, setStageLat] = useState('-1.2700');
  const [stageLng, setStageLng] = useState('36.8350');

  const activeFleet = nganyas;

  const openReports = useMemo(
    () => reports.filter((r) => !r.resolved),
    [reports]
  );

  const routesById = useMemo(() => {
    const map: Record<string, TransitRoute> = {};
    for (const r of routes) map[r.id] = r;
    return map;
  }, [routes]);

  const updateNganyaStatus = async (
    id: string,
    status: 'approved' | 'suspended'
  ) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/nganyas/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update status');
      setFeedback(`Updated vehicle status to ${status}.`);
      onRefresh();
    } catch {
      setFeedback('Could not update nganya status.');
    } finally {
      setBusyId(null);
    }
  };

  const deleteNganya = async (id: string, name: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/nganyas/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete');
      setFeedback(`Removed ${name} from fleet registry.`);
      onRefresh();
    } catch {
      setFeedback('Could not remove vehicle.');
    } finally {
      setBusyId(null);
    }
  };

  const resolveReport = async (reportId: string, clearCount: boolean) => {
    setBusyId(reportId);
    try {
      const res = await fetch(`/api/admin/reports/${reportId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearCount }),
      });
      if (!res.ok) throw new Error('Failed to resolve');
      setFeedback('Report marked resolved.');
      onRefresh();
    } catch {
      setFeedback('Could not resolve report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newRouteCode,
          name: newRouteName,
          corridor: newRouteCorridor,
          color: newRouteColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? 'Failed to add route');
        return;
      }
      setNewRouteCode('');
      setNewRouteName('');
      setNewRouteCorridor('');
      setFeedback(`Added Route ${data.route.code}.`);
      onRefresh();
    } catch {
      setFeedback('Network error adding route.');
    }
  };

  const handleAddStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const targetRouteId = stageRouteId || routes[0]?.id;
    if (!targetRouteId) return;
    try {
      const res = await fetch(`/api/admin/routes/${targetRouteId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: stageName,
          lat: Number(stageLat),
          lng: Number(stageLng),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? 'Failed to add stage');
        return;
      }
      setStageName('');
      setFeedback(`Added stage "${data.stage.name}".`);
      onRefresh();
    } catch {
      setFeedback('Network error adding stage.');
    }
  };

  const handleDeleteStage = async (routeId: string, stageId: string) => {
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/routes/${routeId}/stages/${stageId}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? 'Could not remove stage.');
        return;
      }
      onRefresh();
    } catch {
      setFeedback('Network error removing stage.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Sacco & Route Admin
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review passenger location flags, moderate fleet accounts, and manage Nairobi routes and stages.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('fleet')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'fleet'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Fleet & Reports
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('routes')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'routes'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Routes & Stages
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Active Nganyas</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {nganyas.filter((n) => n.status === 'approved').length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Sharing Live GPS</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {nganyas.filter((n) => n.status === 'approved' && n.telemetry.isSharing).length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Open Location Flags</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-700 tabular-nums">
            {openReports.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Mapped Routes</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {routes.length}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-900">
          {feedback}
        </div>
      )}

      {activeTab === 'fleet' ? (
        <div className="space-y-6">

          {/* Passenger Wrong Location Reports */}
          {openReports.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-rose-200 bg-white">
              <div className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-5 py-3.5">
                <AlertTriangle className="h-4 w-4 text-rose-700" />
                <h2 className="font-display text-sm font-bold text-rose-950">
                  Wrong Location Reports ({openReports.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-200">
                {openReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        {rep.nganyaName} ({rep.plate})
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {rep.reason} ·{' '}
                        <span className="font-mono tabular-nums">
                          {new Date(rep.reportedAt).toLocaleTimeString()}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => resolveReport(rep.id, true)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Dismiss & Clear
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rep.nganyaId}
                        onClick={() => updateNganyaStatus(rep.nganyaId, 'suspended')}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Suspend Vehicle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Active Fleet Registry Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Registered Fleet & Crew Accounts ({activeFleet.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Nganya</th>
                    <th className="px-4 py-2.5 font-semibold">Plate</th>
                    <th className="px-4 py-2.5 font-semibold">Route · Sacco</th>
                    <th className="px-4 py-2.5 font-semibold">Crew</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Flags</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeFleet.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {n.name}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                        {n.plate}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        Route {routesById[n.routeId]?.code ?? '?'} · {n.sacco}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {n.crewName} ({n.crewRole})
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-medium ${
                            n.status === 'approved'
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {n.status === 'approved' ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {n.reportCount}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {n.status === 'approved' ? (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => updateNganyaStatus(n.id, 'suspended')}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <ShieldAlert className="h-3 w-3 text-amber-600" />
                              <span>Suspend</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => updateNganyaStatus(n.id, 'approved')}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              <Check className="h-3 w-3" />
                              <span>Restore</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === n.id}
                            onClick={() => deleteNganya(n.id, n.name)}
                            aria-label={`Remove ${n.name}`}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Existing Routes & Stages */}
          <div className="space-y-4 lg:col-span-7">
            {routes.map((route) => (
              <section
                key={route.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-block h-3 w-3 rounded-full"
                      style={{ backgroundColor: route.color }}
                    />
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Route {route.code} · {route.name}
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {route.stages.length} stages
                  </span>
                </div>
                <div className="divide-y divide-slate-200">
                  {route.stages.map((stage) => (
                    <div
                      key={stage.id}
                      className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-slate-400 tabular-nums">
                          {String(stage.order).padStart(2, '0')}
                        </span>
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        <span className="truncate font-medium text-slate-900">
                          {stage.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {stage.lat.toFixed(4)}, {stage.lng.toFixed(4)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteStage(route.id, stage.id)}
                          aria-label={`Delete stage ${stage.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>

          {/* Right: Add Route & Add Stage Forms */}
          <div className="space-y-6 lg:col-span-5">
            <form
              onSubmit={handleAddRoute}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
            >
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                <RouteIcon className="h-4 w-4 text-slate-600" />
                <span>Add Nairobi Route</span>
              </h2>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Code
                  </label>
                  <input
                    required
                    value={newRouteCode}
                    onChange={(e) => setNewRouteCode(e.target.value)}
                    placeholder="46"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Route Name
                  </label>
                  <input
                    required
                    value={newRouteName}
                    onChange={(e) => setNewRouteName(e.target.value)}
                    placeholder="Kawangware — CBD"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3">
                <div className="col-span-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Corridor Summary
                  </label>
                  <input
                    value={newRouteCorridor}
                    onChange={(e) => setNewRouteCorridor(e.target.value)}
                    placeholder="Kencom · Yaya · Valley Arcade · Kawangware"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Color
                  </label>
                  <input
                    type="color"
                    value={newRouteColor}
                    onChange={(e) => setNewRouteColor(e.target.value)}
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Route</span>
              </button>
            </form>

            <form
              onSubmit={handleAddStage}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
            >
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                <MapPin className="h-4 w-4 text-slate-600" />
                <span>Add Stage to Route</span>
              </h2>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Route
                </label>
                <select
                  value={stageRouteId || routes[0]?.id || ''}
                  onChange={(e) => setStageRouteId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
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
                  Stage Name
                </label>
                <input
                  required
                  value={stageName}
                  onChange={(e) => setStageName(e.target.value)}
                  placeholder="e.g. Pangani Stage"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Latitude
                  </label>
                  <input
                    required
                    value={stageLat}
                    onChange={(e) => setStageLat(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Longitude
                  </label>
                  <input
                    required
                    value={stageLng}
                    onChange={(e) => setStageLng(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Stage</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
