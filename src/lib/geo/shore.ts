import { isLand, SHORE_PATHS } from "@/lib/geo/land";

/**
 * Steering a current field around the land. The ocean model is sampled far
 * more coarsely than the islands are wide, so the interpolated field runs
 * straight through them. Water cannot, so near a shore the part of the flow
 * heading into the land is taken out and what is left runs along it.
 */

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON_EQUATOR = 111.32;
const DEG = Math.PI / 180;
/** Distance from shore at which the land stops steering the flow, km. */
const INFLUENCE_KM = 12;
/** The most a steered current is sped up to keep the speed it arrived with. */
const MAX_SPEEDUP = 1.6;

export interface Shore {
  /** Distance to the nearest shoreline, km. */
  distanceKm: number;
  /** Unit vector pointing from the land out to sea, east and north parts. */
  seawardX: number;
  seawardY: number;
  /** Whether the point itself is on land. */
  onLand: boolean;
}

/** The nearest shoreline to a point and which way the sea lies from it. */
export function nearestShore(lon: number, lat: number): Shore {
  const kmPerDegLon = KM_PER_DEG_LON_EQUATOR * Math.cos(lat * DEG);
  let best = Infinity;
  let bestX = 0;
  let bestY = 0;
  for (const path of SHORE_PATHS) {
    for (let i = 0; i + 1 < path.length; i++) {
      const ax = (path[i][0] - lon) * kmPerDegLon;
      const ay = (path[i][1] - lat) * KM_PER_DEG_LAT;
      const bx = (path[i + 1][0] - lon) * kmPerDegLon;
      const by = (path[i + 1][1] - lat) * KM_PER_DEG_LAT;
      const dx = bx - ax;
      const dy = by - ay;
      const lengthSq = dx * dx + dy * dy;
      const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq));
      const x = ax + t * dx;
      const y = ay + t * dy;
      const distSq = x * x + y * y;
      if (distSq < best) {
        best = distSq;
        bestX = x;
        bestY = y;
      }
    }
  }
  const distanceKm = Math.sqrt(best);
  const onLand = isLand(lon, lat);
  if (distanceKm === 0) return { distanceKm, seawardX: 0, seawardY: 0, onLand };
  // From the sea the shore lies landward; from the land it lies seaward.
  const sign = onLand ? 1 : -1;
  return { distanceKm, seawardX: (sign * bestX) / distanceKm, seawardY: (sign * bestY) / distanceKm, onLand };
}

/**
 * Take out the part of a current that heads into the land: all of it at the
 * shore, easing to none at the edge of the land's influence. The current
 * keeps its speed where it can, so water speeds past a headland rather than
 * stalling against it.
 */
export function steerAlongShore(u: number, v: number, shore: Shore): { u: number; v: number } {
  const strength = shore.onLand ? 1 : 1 - shore.distanceKm / INFLUENCE_KM;
  if (strength <= 0) return { u, v };
  const seaward = u * shore.seawardX + v * shore.seawardY;
  if (seaward >= 0) return { u, v };
  const su = u - strength * seaward * shore.seawardX;
  const sv = v - strength * seaward * shore.seawardY;
  const before = Math.hypot(u, v);
  const after = Math.hypot(su, sv);
  if (after === 0) return { u: su, v: sv };
  const keep = Math.min(before / after, MAX_SPEEDUP);
  return { u: su * keep, v: sv * keep };
}

const cache = new Map<string, Shore[]>();

/** The shore seen from every node of a grid, row by row. Worked out once per grid. */
export function shoreGrid(lats: readonly number[], lons: readonly number[]): Shore[] {
  const key = `${lats[0]},${lats.length},${lons[0]},${lons.length}`;
  const held = cache.get(key);
  if (held) return held;
  const shores: Shore[] = [];
  for (const lat of lats) for (const lon of lons) shores.push(nearestShore(lon, lat));
  cache.set(key, shores);
  return shores;
}
