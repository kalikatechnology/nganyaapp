import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createInitialNganyas, INITIAL_ROUTES } from './src/data/nairobiSeed';
import type {
  AppStatePayload,
  ClientWsMessage,
  Direction,
  LocationReport,
  Nganya,
  ServerWsMessage,
  Stage,
  TransitRoute,
} from './src/types';
import { findNearestNextStage, interpolateAlongStages } from './src/utils/geo';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'rada-state.json');

interface PersistedState {
  routes: TransitRoute[];
  nganyas: Nganya[];
  reports: LocationReport[];
}

function loadOrCreateState(): PersistedState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedState;
      if (
        Array.isArray(parsed.routes) &&
        Array.isArray(parsed.nganyas) &&
        Array.isArray(parsed.reports)
      ) {
        for (const n of parsed.nganyas) {
          if ((n.status as string) === 'pending') {
            n.status = 'approved';
          }
        }
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to load persisted state, using seed:', err);
  }
  return {
    routes: structuredClone(INITIAL_ROUTES),
    nganyas: createInitialNganyas(),
    reports: [],
  };
}

function saveState(state: PersistedState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

const state = loadOrCreateState();

// Track route progress for pilot-feed vehicles so they move smoothly along real Nairobi corridors
const pilotProgress: Record<string, { progress: number; speedKmh: number }> = {};
state.nganyas.forEach((n, idx) => {
  pilotProgress[n.id] = {
    progress: ((idx * 0.19 + 0.15) % 0.85) + 0.05,
    speedKmh: n.telemetry.speedKmh || 32,
  };
});

// Track WebSocket -> owned nganyaId so if a crew tab disconnects, we cleanly stop its live device broadcast
const socketOwnedNganya = new Map<WebSocket, string>();

const app = express();
app.use(express.json({ limit: '256kb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function buildPayload(): AppStatePayload {
  return {
    routes: state.routes,
    nganyas: state.nganyas,
    reports: state.reports,
    serverTime: Date.now(),
  };
}

function broadcast(msg: ServerWsMessage): void {
  const encoded = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(encoded);
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(
    JSON.stringify({
      type: 'state:init',
      payload: buildPayload(),
    } satisfies ServerWsMessage)
  );

  ws.on('message', (raw) => {
    let msg: ClientWsMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientWsMessage;
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== 'string' || !msg.nganyaId) return;
    const nganya = state.nganyas.find((n) => n.id === msg.nganyaId);
    if (!nganya || nganya.status !== 'approved') return;

    const route = state.routes.find(
      (r) => r.id === ('routeId' in msg && msg.routeId ? msg.routeId : nganya.routeId)
    );

    if (msg.type === 'crew:start') {
      socketOwnedNganya.set(ws, nganya.id);
      nganya.routeId = route ? route.id : nganya.routeId;
      nganya.crewName = msg.crewName.trim().slice(0, 60) || nganya.crewName;
      nganya.crewRole = msg.crewRole === 'Conductor' ? 'Conductor' : 'Driver';
      nganya.telemetry = {
        ...nganya.telemetry,
        lat: Number(msg.lat),
        lng: Number(msg.lng),
        heading: Number(msg.heading) || 0,
        speedKmh: Math.max(0, Math.min(120, Number(msg.speedKmh) || 0)),
        direction: msg.direction === 'outbound' ? 'outbound' : 'inbound',
        isSharing: true,
        batterySaver: Boolean(msg.batterySaver),
        source: 'crew-device',
        lastUpdatedAt: Date.now(),
        seatsAvailable: Math.max(
          0,
          Math.min(nganya.telemetry.capacity, Number(msg.seatsAvailable) || 0)
        ),
        nextStageName: findNearestNextStage(
          { lat: Number(msg.lat), lng: Number(msg.lng) },
          route,
          msg.direction === 'outbound' ? 'outbound' : 'inbound'
        ),
      };
      saveState(state);
      broadcast({
        type: 'nganya:telemetry',
        nganya,
        serverTime: Date.now(),
      });
    } else if (msg.type === 'crew:gps') {
      socketOwnedNganya.set(ws, nganya.id);
      const direction: Direction =
        msg.direction === 'outbound' ? 'outbound' : 'inbound';
      nganya.routeId = route ? route.id : nganya.routeId;
      nganya.telemetry = {
        ...nganya.telemetry,
        lat: Number(msg.lat),
        lng: Number(msg.lng),
        heading: Number(msg.heading) || nganya.telemetry.heading,
        speedKmh: Math.max(0, Math.min(120, Number(msg.speedKmh) || 0)),
        direction,
        isSharing: true,
        batterySaver: Boolean(msg.batterySaver),
        source: 'crew-device',
        lastUpdatedAt: Date.now(),
        seatsAvailable:
          typeof msg.seatsAvailable === 'number'
            ? Math.max(0, Math.min(nganya.telemetry.capacity, msg.seatsAvailable))
            : nganya.telemetry.seatsAvailable,
        nextStageName: findNearestNextStage(
          { lat: Number(msg.lat), lng: Number(msg.lng) },
          route,
          direction
        ),
      };
      broadcast({
        type: 'nganya:telemetry',
        nganya,
        serverTime: Date.now(),
      });
    } else if (msg.type === 'crew:seats') {
      nganya.telemetry = {
        ...nganya.telemetry,
        seatsAvailable: Math.max(
          0,
          Math.min(nganya.telemetry.capacity, Number(msg.seatsAvailable) || 0)
        ),
        lastUpdatedAt: Date.now(),
      };
      saveState(state);
      broadcast({
        type: 'nganya:telemetry',
        nganya,
        serverTime: Date.now(),
      });
    } else if (msg.type === 'crew:stop') {
      if (socketOwnedNganya.get(ws) === nganya.id) {
        socketOwnedNganya.delete(ws);
      }
      nganya.telemetry = {
        ...nganya.telemetry,
        isSharing: false,
        speedKmh: 0,
        lastUpdatedAt: Date.now(),
      };
      saveState(state);
      broadcast({
        type: 'nganya:telemetry',
        nganya,
        serverTime: Date.now(),
      });
    }
  });

  ws.on('close', () => {
    const ownedId = socketOwnedNganya.get(ws);
    if (ownedId) {
      socketOwnedNganya.delete(ws);
      const nganya = state.nganyas.find((n) => n.id === ownedId);
      if (nganya && nganya.telemetry.source === 'crew-device') {
        nganya.telemetry.isSharing = false;
        nganya.telemetry.speedKmh = 0;
        nganya.telemetry.lastUpdatedAt = Date.now();
        broadcast({
          type: 'nganya:telemetry',
          nganya,
          serverTime: Date.now(),
        });
      }
    }
  });
});

// Authoritative server pilot-feed ticker for pilot nganyas without an active browser crew session
setInterval(() => {
  const now = Date.now();
  for (const nganya of state.nganyas) {
    if (
      nganya.status !== 'approved' ||
      !nganya.telemetry.isSharing ||
      nganya.telemetry.source !== 'pilot-feed'
    ) {
      continue;
    }
    // If batterySaver is enabled on a pilot feed vehicle, broadcast less often (~12s)
    if (
      nganya.telemetry.batterySaver &&
      now - nganya.telemetry.lastUpdatedAt < 10000
    ) {
      continue;
    }
    const route = state.routes.find((r) => r.id === nganya.routeId);
    if (!route || route.stages.length < 2) continue;

    const tracker = pilotProgress[nganya.id] ?? {
      progress: 0.25,
      speedKmh: 34,
    };
    const delta = (tracker.speedKmh / 3600) * 0.22;
    tracker.progress += delta;
    if (tracker.progress >= 0.98) {
      tracker.progress = 0.02;
      nganya.telemetry.direction =
        nganya.telemetry.direction === 'inbound' ? 'outbound' : 'inbound';
    }
    pilotProgress[nganya.id] = tracker;

    const pos = interpolateAlongStages(
      route.stages,
      tracker.progress,
      nganya.telemetry.direction
    );
    nganya.telemetry = {
      ...nganya.telemetry,
      lat: Number(pos.lat.toFixed(6)),
      lng: Number(pos.lng.toFixed(6)),
      heading: pos.heading,
      speedKmh: tracker.speedKmh,
      nextStageName: pos.nextStageName,
      lastUpdatedAt: now,
    };
    broadcast({
      type: 'nganya:telemetry',
      nganya,
      serverTime: now,
    });
  }
}, 2500);

// REST API Routes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, serverTime: Date.now() });
});

app.get('/api/state', (_req, res) => {
  res.json(buildPayload());
});

app.post('/api/crew/register', (req, res) => {
  const { name, plate, sacco, routeId, crewName, crewRole, crewPhone, vibe, capacity } =
    req.body ?? {};

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof plate !== 'string' ||
    !plate.trim() ||
    typeof sacco !== 'string' ||
    !sacco.trim() ||
    typeof routeId !== 'string' ||
    !state.routes.some((r) => r.id === routeId)
  ) {
    res.status(400).json({ error: 'Name, number plate, sacco, and valid route are required.' });
    return;
  }

  const normalizedPlate = plate.trim().toUpperCase().slice(0, 12);
  if (state.nganyas.some((n) => n.plate.toUpperCase() === normalizedPlate)) {
    res.status(409).json({ error: 'A nganya with this number plate is already registered.' });
    return;
  }

  const route = state.routes.find((r) => r.id === routeId)!;
  const startStage = route.stages[0] ?? { lat: -1.2921, lng: 36.8219, name: 'CBD' };
  const cap = Number(capacity) === 14 ? 14 : 33;

  const newNganya: Nganya = {
    id: `ng-${Date.now().toString(36)}`,
    name: name.trim().slice(0, 40),
    plate: normalizedPlate,
    sacco: sacco.trim().slice(0, 50),
    routeId: route.id,
    crewName: typeof crewName === 'string' && crewName.trim() ? crewName.trim().slice(0, 50) : 'Crew Member',
    crewRole: crewRole === 'Conductor' ? 'Conductor' : 'Driver',
    crewPhone: typeof crewPhone === 'string' ? crewPhone.trim().slice(0, 24) : '',
    vibe: typeof vibe === 'string' && vibe.trim() ? vibe.trim().slice(0, 40) : 'Afrobeats & Reggae',
    photoUrl: '',
    accentColor: route.color,
    status: 'approved',
    reportCount: 0,
    telemetry: {
      lat: startStage.lat,
      lng: startStage.lng,
      heading: 0,
      speedKmh: 0,
      direction: 'inbound',
      isSharing: false,
      batterySaver: false,
      source: 'crew-device',
      lastUpdatedAt: Date.now(),
      seatsAvailable: cap,
      capacity: cap,
      nextStageName: startStage.name,
    },
  };

  state.nganyas.push(newNganya);
  pilotProgress[newNganya.id] = { progress: 0.1, speedKmh: 32 };
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.status(201).json({ nganya: newNganya });
});

app.post('/api/reports', (req, res) => {
  const { nganyaId, reason } = req.body ?? {};
  const nganya = state.nganyas.find((n) => n.id === nganyaId);
  if (!nganya) {
    res.status(404).json({ error: 'Nganya not found.' });
    return;
  }
  const cleanReason =
    typeof reason === 'string' && reason.trim()
      ? reason.trim().slice(0, 140)
      : 'Reported wrong GPS location on map';

  nganya.reportCount += 1;
  const report: LocationReport = {
    id: `rep-${Date.now().toString(36)}`,
    nganyaId: nganya.id,
    nganyaName: nganya.name,
    plate: nganya.plate,
    reason: cleanReason,
    reportedAt: Date.now(),
    resolved: false,
  };
  state.reports.unshift(report);
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.status(201).json({ report });
});

app.patch('/api/admin/nganyas/:id', (req, res) => {
  const nganya = state.nganyas.find((n) => n.id === req.params.id);
  if (!nganya) {
    res.status(404).json({ error: 'Nganya not found.' });
    return;
  }
  const { status, routeId } = req.body ?? {};
  if (status === 'approved' || status === 'suspended') {
    nganya.status = status;
    if (status !== 'approved') {
      nganya.telemetry.isSharing = false;
      nganya.telemetry.speedKmh = 0;
    }
  }
  if (typeof routeId === 'string' && state.routes.some((r) => r.id === routeId)) {
    nganya.routeId = routeId;
  }
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.json({ nganya });
});

app.delete('/api/admin/nganyas/:id', (req, res) => {
  const idx = state.nganyas.findIndex((n) => n.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Nganya not found.' });
    return;
  }
  state.nganyas.splice(idx, 1);
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.json({ ok: true });
});

app.post('/api/admin/reports/:id/resolve', (req, res) => {
  const report = state.reports.find((r) => r.id === req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  report.resolved = true;
  const nganya = state.nganyas.find((n) => n.id === report.nganyaId);
  if (nganya && req.body?.clearCount) {
    nganya.reportCount = 0;
  }
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.json({ report });
});

app.post('/api/admin/routes', (req, res) => {
  const { code, name, corridor, color } = req.body ?? {};
  if (
    typeof code !== 'string' ||
    !code.trim() ||
    typeof name !== 'string' ||
    !name.trim()
  ) {
    res.status(400).json({ error: 'Route code and name are required.' });
    return;
  }
  const newRoute: TransitRoute = {
    id: `route-${Date.now().toString(36)}`,
    code: code.trim().slice(0, 10),
    name: name.trim().slice(0, 60),
    corridor:
      typeof corridor === 'string' && corridor.trim()
        ? corridor.trim().slice(0, 100)
        : name.trim().slice(0, 100),
    color: typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#0284C7',
    stages: [
      {
        id: `st-${Date.now().toString(36)}-1`,
        name: 'CBD Terminus',
        lat: -1.2864,
        lng: 36.8245,
        order: 1,
      },
      {
        id: `st-${Date.now().toString(36)}-2`,
        name: `${name.trim().slice(0, 30)} Stage`,
        lat: -1.275,
        lng: 36.84,
        order: 2,
      },
    ],
  };
  state.routes.push(newRoute);
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.status(201).json({ route: newRoute });
});

app.post('/api/admin/routes/:routeId/stages', (req, res) => {
  const route = state.routes.find((r) => r.id === req.params.routeId);
  if (!route) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }
  const { name, lat, lng } = req.body ?? {};
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    Number.isNaN(parsedLat) ||
    Number.isNaN(parsedLng)
  ) {
    res.status(400).json({ error: 'Stage name, lat, and lng are required.' });
    return;
  }
  const stage: Stage = {
    id: `st-${Date.now().toString(36)}`,
    name: name.trim().slice(0, 50),
    lat: parsedLat,
    lng: parsedLng,
    order: route.stages.length + 1,
  };
  route.stages.push(stage);
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.status(201).json({ stage });
});

app.delete('/api/admin/routes/:routeId/stages/:stageId', (req, res) => {
  const route = state.routes.find((r) => r.id === req.params.routeId);
  if (!route) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }
  if (route.stages.length <= 2) {
    res.status(400).json({ error: 'A route must have at least 2 stages.' });
    return;
  }
  route.stages = route.stages
    .filter((s) => s.id !== req.params.stageId)
    .map((s, idx) => ({ ...s, order: idx + 1 }));
  saveState(state);
  broadcast({ type: 'state:sync', payload: buildPayload() });
  res.json({ ok: true });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Rada live nganya server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
