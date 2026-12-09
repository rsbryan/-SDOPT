import { CELL_COAST } from "@/lib/geo/coast";
import { sampleField } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/**
 * The one current field the map animates: the ocean model everywhere, with
 * the HF radar blended in wherever it reported this hour. The model fills the
 * whole ocean but is coarse and unmeasured; the radar is measured and fine but
 * patchy. Measured water wins where it exists.
 */

/** Spacing of the composed grid, degrees: about 2 km, the radar's fallback resolution. */
const FIELD_STEP_DEG = 1 / 48;
const FIELD_RESOLUTION_KM = 2;
/**
 * Rings of land cells filled from their sea neighbours before resampling. The
 * model's sea cells stop a few km short of the beach; without this the flow
 * would end in a blank strip along the whole coast.
 */
const COAST_FILL_RINGS = 2;
/**
 * The radar's weight at a point is the share of this neighbourhood it covers,
 * so the field eases from model to radar across the edge of a radar patch
 * instead of kinking there.
 */
const BLEND_RADIUS_CELLS = 2;
/** Water this close to the open-coast line counts as the beach, degrees of longitude. */
const SHORE_MARGIN_DEG = 0.0015;
const DECIMALS = 1000;

/**
 * Longitude of the open coast by latitude, south to north, beyond the ends of
 * the traced cell coastline. East of this line is land, San Diego Bay or
 * Mission Bay, none of which the ocean field describes. Points north of the
 * cell are county sampling stations on the open coast.
 */
const COAST_SOUTH: readonly [lat: number, lon: number][] = [
  [32.1, -116.89],
  [32.2, -116.92],
  [32.34, -117.06],
];
const COAST_NORTH: readonly [lat: number, lon: number][] = [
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
  [33.3, -117.48],
];
const OPEN_COAST: readonly [lat: number, lon: number][] = [
  ...COAST_SOUTH,
  ...CELL_COAST.filter(([, lat]) => lat < COAST_NORTH[0][0]).map(([lon, lat]) => [lat, lon] as [number, number]),
  ...COAST_NORTH,
];

/** Longitude of the open coast at a latitude, clamped to the table's ends. */
export function openCoastLon(lat: number): number {
  if (lat <= OPEN_COAST[0][0]) return OPEN_COAST[0][1];
  for (let i = 1; i < OPEN_COAST.length; i++) {
    const [lat1, lon1] = OPEN_COAST[i];
    if (lat <= lat1) {
      const [lat0, lon0] = OPEN_COAST[i - 1];
      return lon0 + ((lat - lat0) / (lat1 - lat0)) * (lon1 - lon0);
    }
  }
  return OPEN_COAST[OPEN_COAST.length - 1][1];
}

/**
 * Whether a point is open ocean. The composed field deliberately runs a little
 * way inland so it has values right up to the beach; this is what stops the
 * map drawing them there, or in the bays.
 */
export function isOpenOcean(lon: number, lat: number): boolean {
  return lon < openCoastLon(lat) - SHORE_MARGIN_DEG;
}

function has(grid: CurrentGrid, k: number): boolean {
  return Number.isFinite(grid.u[k]) && Number.isFinite(grid.v[k]);
}

/** Fill land cells that touch the sea with the mean of their sea neighbours, ring by ring. */
export function fillCoast(grid: CurrentGrid, rings: number): CurrentGrid {
  const nx = grid.lons.length;
  const ny = grid.lats.length;
  let current = grid;
  for (let ring = 0; ring < rings; ring++) {
    const u = [...current.u];
    const v = [...current.v];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const k = iy * nx + ix;
        if (has(current, k)) continue;
        let sumU = 0;
        let sumV = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const jx = ix + dx;
            const jy = iy + dy;
            if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
            const j = jy * nx + jx;
            if (!has(current, j)) continue;
            sumU += current.u[j]!;
            sumV += current.v[j]!;
            n++;
          }
        }
        if (n > 0) {
          u[k] = sumU / n;
          v[k] = sumV / n;
        }
      }
    }
    current = { ...current, u, v };
  }
  return current;
}

function axis(first: number, last: number): number[] {
  const values: number[] = [];
  for (let x = first; x <= last + 1e-9; x += FIELD_STEP_DEG) values.push(Math.round(x * 1e5) / 1e5);
  return values;
}

function round(value: number): number {
  return Math.round(value * DECIMALS) / DECIMALS;
}

/** Compose the model and, where present, the radar into one grid for the map. */
export function composeField(model: CurrentGrid, radar: CurrentGrid | null): CurrentGrid {
  const filled = fillCoast(model, COAST_FILL_RINGS);
  const lats = axis(model.lats[0], model.lats[model.lats.length - 1]);
  const lons = axis(model.lons[0], model.lons[model.lons.length - 1]);
  const nx = lons.length;
  const ny = lats.length;
  const n = nx * ny;

  const radarAt = new Array<{ u: number; v: number } | null>(n).fill(null);
  if (radar) {
    for (let k = 0; k < n; k++) radarAt[k] = sampleField(radar, lons[k % nx], lats[Math.floor(k / nx)]);
  }

  const u = new Array<number | null>(n).fill(null);
  const v = new Array<number | null>(n).fill(null);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iy * nx + ix;
      const modelled = sampleField(filled, lons[ix], lats[iy]);
      const measured = radarAt[k];
      if (!measured) {
        if (modelled) {
          u[k] = round(modelled.u);
          v[k] = round(modelled.v);
        }
        continue;
      }
      let covered = 0;
      let cells = 0;
      for (let dy = -BLEND_RADIUS_CELLS; dy <= BLEND_RADIUS_CELLS; dy++) {
        for (let dx = -BLEND_RADIUS_CELLS; dx <= BLEND_RADIUS_CELLS; dx++) {
          const jx = ix + dx;
          const jy = iy + dy;
          if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
          cells++;
          if (radarAt[jy * nx + jx]) covered++;
        }
      }
      const w = modelled ? covered / cells : 1;
      u[k] = round(w * measured.u + (1 - w) * (modelled?.u ?? 0));
      v[k] = round(w * measured.v + (1 - w) * (modelled?.v ?? 0));
    }
  }

  return {
    time: model.time,
    lats,
    lons,
    u,
    v,
    resolutionKm: FIELD_RESOLUTION_KM,
    source: { dataset: radar ? `${model.source.dataset}+${radar.source.dataset}` : model.source.dataset, url: model.source.url },
  };
}
