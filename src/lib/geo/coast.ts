/**
 * The open coast of the Silver Strand littoral cell, from the San Antonio de
 * los Buenos plant at Punta Bandera north to Coronado North Beach, as a
 * polyline of [lon, lat] vertices. Surfzone water travels along this line, so
 * distances "along the beach" are measured on it rather than as the crow
 * flies. Vertices north of the border sit on county sampling stations; the
 * Mexican stretch follows the OpenStreetMap coastline.
 */
export const CELL_COAST: readonly [number, number][] = [
  [-117.1075, 32.446],
  [-117.1128, 32.4506],
  [-117.1137, 32.4559],
  [-117.1154, 32.4593],
  [-117.1171, 32.4638],
  [-117.1199, 32.4685],
  [-117.1205, 32.4732],
  [-117.121, 32.4799],
  [-117.1238, 32.4846],
  [-117.1242, 32.492],
  [-117.1236, 32.4999],
  [-117.124, 32.5036],
  [-117.1246, 32.5096],
  [-117.1241, 32.5162],
  [-117.1242, 32.5248],
  [-117.1243, 32.5343],
  [-117.1252, 32.5434],
  [-117.1285, 32.553],
  [-117.1326, 32.5629],
  [-117.1334, 32.5727],
  [-117.1334, 32.5857],
  [-117.135, 32.6],
  [-117.137, 32.615],
  [-117.1394, 32.6264],
  [-117.1432, 32.6358],
  [-117.15, 32.646],
  [-117.158, 32.656],
  [-117.166, 32.666],
  [-117.1723, 32.6741],
  [-117.1853, 32.6818],
  [-117.1943, 32.6856],
];

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON_EQUATOR = 111.32;
const REF_LAT_RAD = (32.57 * Math.PI) / 180;
const KM_PER_DEG_LON = KM_PER_DEG_LON_EQUATOR * Math.cos(REF_LAT_RAD);

type Xy = { x: number; y: number };

function toKm([lon, lat]: readonly [number, number]): Xy {
  return { x: lon * KM_PER_DEG_LON, y: lat * KM_PER_DEG_LAT };
}

function toLonLat({ x, y }: Xy): [number, number] {
  return [x / KM_PER_DEG_LON, y / KM_PER_DEG_LAT];
}

const VERTICES = CELL_COAST.map(toKm);

/** Cumulative distance in km from the southern end to each vertex. */
const CUMULATIVE: number[] = VERTICES.reduce<number[]>((acc, v, i) => {
  if (i === 0) return [0];
  const p = VERTICES[i - 1];
  acc.push(acc[i - 1] + Math.hypot(v.x - p.x, v.y - p.y));
  return acc;
}, []);

/** Length of the cell coastline in km. */
export const COAST_LENGTH_KM = CUMULATIVE[CUMULATIVE.length - 1];

export interface CoastPosition {
  /** Distance along the coast from Punta Bandera, km. */
  alongKm: number;
  /** Perpendicular distance from the coastline, km. */
  offsetKm: number;
}

/** Project a point onto the cell coastline. */
export function projectOntoCoast(lon: number, lat: number): CoastPosition {
  const p = toKm([lon, lat]);
  let best: CoastPosition = { alongKm: 0, offsetKm: Infinity };
  for (let i = 1; i < VERTICES.length; i++) {
    const a = VERTICES[i - 1];
    const b = VERTICES[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const offset = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (offset < best.offsetKm) {
      best = { alongKm: CUMULATIVE[i - 1] + t * Math.sqrt(len2), offsetKm: offset };
    }
  }
  return best;
}

/** The [lon, lat] point at a distance along the coast, clamped to its ends. */
export function pointAlongCoast(alongKm: number): [number, number] {
  const d = Math.max(0, Math.min(COAST_LENGTH_KM, alongKm));
  for (let i = 1; i < VERTICES.length; i++) {
    if (d <= CUMULATIVE[i]) {
      const a = VERTICES[i - 1];
      const b = VERTICES[i];
      const seg = CUMULATIVE[i] - CUMULATIVE[i - 1];
      const t = seg === 0 ? 0 : (d - CUMULATIVE[i - 1]) / seg;
      return toLonLat({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  }
  return CELL_COAST[CELL_COAST.length - 1] as [number, number];
}

/** Half-width of the stretch the shore tangent is averaged over, so it turns smoothly past a vertex. */
const TANGENT_WINDOW_KM = 0.5;

/**
 * The [lon, lat] point a distance seaward of the coast, measured square to the
 * local shoreline. The ocean is on the left of a northbound traveller here.
 */
export function pointOffshore(alongKm: number, offshoreKm: number): [number, number] {
  const at = toKm(pointAlongCoast(alongKm));
  const behind = toKm(pointAlongCoast(alongKm - TANGENT_WINDOW_KM));
  const ahead = toKm(pointAlongCoast(alongKm + TANGENT_WINDOW_KM));
  const tx = ahead.x - behind.x;
  const ty = ahead.y - behind.y;
  const len = Math.hypot(tx, ty);
  return toLonLat({ x: at.x - (ty / len) * offshoreKm, y: at.y + (tx / len) * offshoreKm });
}

/** The coastline between two along-coast distances, as [lon, lat] vertices. */
export function coastBetween(fromKm: number, toKm: number): [number, number][] {
  const lo = Math.max(0, Math.min(fromKm, toKm));
  const hi = Math.min(COAST_LENGTH_KM, Math.max(fromKm, toKm));
  const inner = CELL_COAST.filter((_, i) => CUMULATIVE[i] > lo && CUMULATIVE[i] < hi).map(
    (v) => [v[0], v[1]] as [number, number],
  );
  return [pointAlongCoast(lo), ...inner, pointAlongCoast(hi)];
}
