import { CELL_COAST } from "@/lib/geo/coast";
import { ISLANDS, MAINLAND_COAST } from "@/lib/geo/landOutlines";

/**
 * Where the land is, for keeping the ocean field off it. The mainland is one
 * polygon whose west side is the shore; the islands are their own rings.
 *
 * Around San Diego the shore used is the open coast, not the true coastline:
 * the line runs straight across the mouths of San Diego Bay and Mission Bay,
 * because the ocean field says nothing about the water inside them.
 */

/** Open coast north of the traced cell coastline, [lat, lon]. County sampling stations on the open coast. */
const OPEN_COAST_NORTH: readonly [lat: number, lon: number][] = [
  [32.665, -117.245],
  [32.72, -117.257],
  [32.76, -117.254],
  [32.8, -117.262],
  [32.83, -117.281],
  [32.85, -117.279],
  [32.86, -117.256],
  [32.935, -117.261],
  [32.96, -117.269],
  [33.0, -117.278],
  [33.035, -117.293],
  [33.1, -117.319],
  [33.2, -117.39],
];
/** Latitudes between which the open-coast line above replaces the traced mainland. */
const OPEN_COAST_FROM_LAT = CELL_COAST[0][1];
const OPEN_COAST_TO_LAT = OPEN_COAST_NORTH[OPEN_COAST_NORTH.length - 1][0];
/** Anything east of this is inland; it closes the mainland polygon. */
const INLAND_LON = -115.5;
/** Water this close to the shore counts as the beach, degrees. */
const SHORE_MARGIN_DEG = 0.0015;
/** Height of the latitude bands the polygon edges are indexed by, degrees. */
const BAND_DEG = 0.02;

type Point = readonly [lon: number, lat: number];

function mainlandShore(): Point[] {
  const firstInside = MAINLAND_COAST.findIndex(([, lat]) => lat >= OPEN_COAST_FROM_LAT);
  const lastInside = MAINLAND_COAST.findLastIndex(([, lat]) => lat <= OPEN_COAST_TO_LAT);
  const south = MAINLAND_COAST.slice(0, firstInside);
  const north = MAINLAND_COAST.slice(lastInside + 1);
  const openCoast: Point[] = [
    ...CELL_COAST.filter(([, lat]) => lat < OPEN_COAST_NORTH[0][0]),
    ...OPEN_COAST_NORTH.map(([lat, lon]) => [lon, lat] as const),
  ];
  return [...south, ...openCoast, ...north];
}

const MAINLAND_SHORE = mainlandShore();
const ISLAND_RINGS: Point[][] = ISLANDS.map((ring) => [...ring]);

/** Every shoreline as a path of [lon, lat]: the mainland shore, then each island closed on itself. */
export const SHORE_PATHS: readonly (readonly Point[])[] = [
  MAINLAND_SHORE,
  ...ISLAND_RINGS.map((ring) => [...ring, ring[0]]),
];

function mainlandRing(): Point[] {
  const shore = MAINLAND_SHORE;
  return [...shore, [INLAND_LON, shore[shore.length - 1][1]], [INLAND_LON, shore[0][1]]];
}

interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const RINGS: Point[][] = [mainlandRing(), ...ISLAND_RINGS];
const SOUTH_LAT = Math.min(...RINGS.flat().map(([, lat]) => lat));
const NORTH_LAT = Math.max(...RINGS.flat().map(([, lat]) => lat));

/** Edges of every ring, bucketed by the latitude bands they cross, so a lookup tests a handful rather than all. */
const BANDS: Edge[][] = (() => {
  const bands: Edge[][] = Array.from({ length: Math.ceil((NORTH_LAT - SOUTH_LAT) / BAND_DEG) + 1 }, () => []);
  for (const ring of RINGS) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      if (y1 === y2) continue;
      const from = Math.floor((Math.min(y1, y2) - SOUTH_LAT) / BAND_DEG);
      const to = Math.floor((Math.max(y1, y2) - SOUTH_LAT) / BAND_DEG);
      for (let b = from; b <= to; b++) bands[b].push({ x1, y1, x2, y2 });
    }
  }
  return bands;
})();

/** Whether a point is on the mainland, in one of its bays, or on an island. */
export function isLand(lon: number, lat: number): boolean {
  if (lat < SOUTH_LAT || lat > NORTH_LAT) return false;
  const band = BANDS[Math.floor((lat - SOUTH_LAT) / BAND_DEG)];
  // Count shoreline crossings on the way east; an odd count means inside a ring.
  let inside = false;
  for (const e of band) {
    if (e.y1 > lat === e.y2 > lat) continue;
    if (lon < e.x1 + ((lat - e.y1) / (e.y2 - e.y1)) * (e.x2 - e.x1)) inside = !inside;
  }
  return inside;
}

/**
 * Whether a point is open ocean. The composed current field deliberately has
 * values a little way inland so it reaches the beach; this is what stops the
 * map drawing them there.
 */
export function isOpenOcean(lon: number, lat: number): boolean {
  return !isLand(lon + SHORE_MARGIN_DEG, lat);
}
