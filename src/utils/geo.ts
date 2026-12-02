import type { Direction, Stage, TransitRoute } from '../types';

const EARTH_RADIUS_KM = 6371;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeBearing(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function interpolateAlongStages(
  stages: Stage[],
  progress: number,
  direction: Direction
): {
  lat: number;
  lng: number;
  heading: number;
  nextStageName: string;
} {
  if (stages.length === 0) {
    return { lat: -1.2921, lng: 36.8219, heading: 0, nextStageName: 'CBD' };
  }
  if (stages.length === 1) {
    return {
      lat: stages[0].lat,
      lng: stages[0].lng,
      heading: 0,
      nextStageName: stages[0].name,
    };
  }

  const ordered =
    direction === 'outbound' ? [...stages] : [...stages].reverse();

  const totalSegments = ordered.length - 1;
  const clamped = Math.max(0, Math.min(0.9999, progress));
  const scaled = clamped * totalSegments;
  const idx = Math.min(totalSegments - 1, Math.floor(scaled));
  const localT = scaled - idx;

  const from = ordered[idx];
  const to = ordered[idx + 1];

  return {
    lat: from.lat + (to.lat - from.lat) * localT,
    lng: from.lng + (to.lng - from.lng) * localT,
    heading: Math.round(computeBearing(from, to)),
    nextStageName: to.name,
  };
}

export function estimateEtaMinutes(
  nganyaPos: { lat: number; lng: number },
  speedKmh: number,
  targetStage: Stage
): { distanceKm: number; etaMinutes: number } {
  const straightKm = haversineKm(nganyaPos, targetStage);
  // Nairobi road factor (~1.25x straight-line distance)
  const roadKm = straightKm * 1.25;
  const effectiveSpeed = Math.max(speedKmh, 22);
  const etaMinutes = Math.max(1, Math.round((roadKm / effectiveSpeed) * 60));
  return {
    distanceKm: Number(roadKm.toFixed(1)),
    etaMinutes,
  };
}

export function findNearestNextStage(
  pos: { lat: number; lng: number },
  route: TransitRoute | undefined,
  direction: Direction
): string {
  if (!route || route.stages.length === 0) return 'En route';
  const ordered =
    direction === 'outbound' ? route.stages : [...route.stages].reverse();
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < ordered.length; i++) {
    const d = haversineKm(pos, ordered[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  const nextIdx = Math.min(ordered.length - 1, bestIdx + 1);
  return ordered[nextIdx]?.name ?? ordered[bestIdx].name;
}
