import { shoreGrid, steerAlongShore } from "@/lib/geo/shore";
import { sampleField } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/**
 * The one current field the map animates: the ocean model everywhere, with
 * the HF radar blended in wherever it reported this hour. The model fills the
 * whole ocean but is coarse and unmeasured; the radar is measured and fine but
 * patchy. Measured water wins where it exists.
 *
 * The model is far coarser than the islands, so its flow is steered along
 * every shore here; the radar is a measurement and is left as it is.
 *
 * The field deliberately has values a little way inland, so that it reaches
 * the beach. Keeping particles off the land is the land mask's job.
 */

/** Spacing of the composed grid, degrees: about 3 km. */
const FIELD_STEP_DEG = 1 / 32;
const FIELD_RESOLUTION_KM = 3;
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
const DECIMALS = 1000;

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

export interface ModelGrids {
  /** Every model cell near San Diego. Preferred wherever it has a value. */
  detail: CurrentGrid;
  /** A sparser sampling of the model across the whole field. Sets the extent. */
  wide: CurrentGrid;
}

/** Compose the model and, where present, the radar into one grid for the map. */
export function composeField(model: ModelGrids, radar: CurrentGrid | null): CurrentGrid {
  const detail = fillCoast(model.detail, COAST_FILL_RINGS);
  const wide = fillCoast(model.wide, COAST_FILL_RINGS);
  const lats = axis(wide.lats[0], wide.lats[wide.lats.length - 1]);
  const lons = axis(wide.lons[0], wide.lons[wide.lons.length - 1]);
  const nx = lons.length;
  const ny = lats.length;
  const n = nx * ny;
  const shores = shoreGrid(lats, lons);

  const radarAt = new Array<{ u: number; v: number } | null>(n).fill(null);
  if (radar) {
    for (let k = 0; k < n; k++) radarAt[k] = sampleField(radar, lons[k % nx], lats[Math.floor(k / nx)]);
  }

  const u = new Array<number | null>(n).fill(null);
  const v = new Array<number | null>(n).fill(null);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iy * nx + ix;
      const raw = sampleField(detail, lons[ix], lats[iy]) ?? sampleField(wide, lons[ix], lats[iy]);
      const modelled = raw && steerAlongShore(raw.u, raw.v, shores[k]);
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
    time: wide.time,
    lats,
    lons,
    u,
    v,
    resolutionKm: FIELD_RESOLUTION_KM,
    source: {
      dataset: radar ? `${wide.source.dataset}+${radar.source.dataset}` : wide.source.dataset,
      url: wide.source.url,
    },
  };
}
