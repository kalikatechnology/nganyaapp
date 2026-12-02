export type NganyaStatus = 'approved' | 'suspended';

export type Direction = 'inbound' | 'outbound';

export interface Stage {
  id: string;
  name: string;
  lat: number;
  lng: number;
  order: number;
}

export interface TransitRoute {
  id: string;
  code: string;
  name: string;
  corridor: string;
  color: string;
  stages: Stage[];
}

export interface NganyaTelemetry {
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  direction: Direction;
  isSharing: boolean;
  batterySaver: boolean;
  source: 'crew-device' | 'pilot-feed';
  lastUpdatedAt: number;
  seatsAvailable: number;
  capacity: number;
  nextStageName: string;
}

export interface Nganya {
  id: string;
  name: string;
  plate: string;
  sacco: string;
  routeId: string;
  crewName: string;
  crewRole: 'Driver' | 'Conductor';
  crewPhone: string;
  vibe: string;
  photoUrl: string;
  accentColor: string;
  status: NganyaStatus;
  reportCount: number;
  telemetry: NganyaTelemetry;
}

export interface LocationReport {
  id: string;
  nganyaId: string;
  nganyaName: string;
  plate: string;
  reason: string;
  reportedAt: number;
  resolved: boolean;
}

export interface AppStatePayload {
  routes: TransitRoute[];
  nganyas: Nganya[];
  reports: LocationReport[];
  serverTime: number;
}

export type ClientWsMessage =
  | {
      type: 'crew:start';
      nganyaId: string;
      routeId: string;
      direction: Direction;
      crewName: string;
      crewRole: 'Driver' | 'Conductor';
      batterySaver: boolean;
      lat: number;
      lng: number;
      heading: number;
      speedKmh: number;
      seatsAvailable: number;
    }
  | {
      type: 'crew:gps';
      nganyaId: string;
      routeId: string;
      direction: Direction;
      batterySaver: boolean;
      lat: number;
      lng: number;
      heading: number;
      speedKmh: number;
      seatsAvailable?: number;
    }
  | {
      type: 'crew:seats';
      nganyaId: string;
      seatsAvailable: number;
    }
  | {
      type: 'crew:stop';
      nganyaId: string;
    };

export type ServerWsMessage =
  | {
      type: 'state:init';
      payload: AppStatePayload;
    }
  | {
      type: 'nganya:telemetry';
      nganya: Nganya;
      serverTime: number;
    }
  | {
      type: 'state:sync';
      payload: AppStatePayload;
    };
