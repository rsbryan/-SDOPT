import { OCEAN_DETAIL_BBOX, OCEAN_FIELD_BBOX } from "@/lib/config";
import { DEG } from "@/lib/geo/angles";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/**
 * Surface currents from the Open-Meteo marine API, which serves the Mercator
 * Ocean global model. It is far coarser than the HF radar and is a model, not
 * a measurement, but it has a value for every sea cell every hour, past and
 * forecast, which the radar never does. The map uses it as the base field.
 *
 * Two requests cover the field: every model cell near San Diego, and every
 * other cell across the wider bight, where the picture is context and the
 * API's per-location quota is better spent elsewhere.
 */
const MARINE_API = "https://marine-api.open-meteo.com/v1/marine";
/** The model's cells are 1/12 of a degree, centred on the half steps. */
const CELLS_PER_DEGREE = 12;
const MODEL_RESOLUTION_KM = 8;
const KMH_PER_MS = 3.6;
/** A returned point further than this from the one asked for is a different cell. */
const SAME_CELL_DEG = 0.02;
const HOUR_MS = 3600 * 1000;
/** Hours of hindcast and forecast kept either side of now. */
export const MODEL_PAST_HOURS = 48;
export const MODEL_FUTURE_HOURS = 96;
/**
 * The requested window moves in steps this long, and the URL with it. A
 * response is cached under its URL for good, so the cache can never serve a
 * window older than one step, which a timed revalidation cannot promise: that
 * hands the first visitor after a quiet spell whatever the last one saw.
 */
const WINDOW_STEP_HOURS = 3;
/** Keep every nth cell of the model lattice in the wide request. */
const WIDE_STRIDE = 2;

interface MarinePoint {
  latitude: number;
  longitude: number;
  hourly?: {
    time: string[];
    ocean_current_velocity: (number | null)[];
    /** Degrees true the water is moving toward. */
    ocean_current_direction: (number | null)[];
  };
}

/** One lattice of model cells through time. Velocities are [hour][row-major cell]. */
export interface ModelLattice {
  lats: number[];
  lons: number[];
  u: (number | null)[][];
  v: (number | null)[][];
}

export interface OceanModelSeries {
  /** ISO timestamps of the hours held, ascending. */
  times: string[];
  /** Every model cell near San Diego. */
  detail: ModelLattice;
  /** Every other model cell across the whole field. */
  wide: ModelLattice;
  source: { url: string };
}

/** Cell centres of the model lattice between two bounds, ascending. */
export function latticeCentres(min: number, max: number, stride = 1): number[] {
  const centres: number[] = [];
  const first = Math.ceil(min * CELLS_PER_DEGREE - 0.5);
  for (let n = first; (n + 0.5) / CELLS_PER_DEGREE <= max; n += stride) centres.push((n + 0.5) / CELLS_PER_DEGREE);
  return centres;
}

function coordinateList(values: number[]): string {
  return values.map((v) => v.toFixed(4)).join(",");
}

function hourStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 13) + ":00";
}

export function buildOceanModelUrl(lats: number[], lons: number[], nowMs: number): string {
  const step = WINDOW_STEP_HOURS * HOUR_MS;
  const anchor = Math.floor(nowMs / step) * step;
  const pointLats = lats.flatMap((lat) => lons.map(() => lat));
  const pointLons = lats.flatMap(() => lons);
  return (
    `${MARINE_API}?latitude=${coordinateList(pointLats)}&longitude=${coordinateList(pointLons)}` +
    `&hourly=ocean_current_velocity,ocean_current_direction` +
    `&start_hour=${hourStamp(anchor - MODEL_PAST_HOURS * HOUR_MS)}&end_hour=${hourStamp(anchor + MODEL_FUTURE_HOURS * HOUR_MS)}`
  );
}

/** Convert the API's one-object-per-point response into per-hour grids. Exported for tests. */
export function parseOceanModel(json: MarinePoint[], lats: number[], lons: number[]): { times: string[]; lattice: ModelLattice } {
  if (!Array.isArray(json) || json.length !== lats.length * lons.length) {
    throw new Error("Ocean model response does not match the requested grid");
  }
  const stamps = json.find((p) => p.hourly?.time.length)?.hourly?.time;
  if (!stamps) throw new Error("Ocean model response has no hours");
  const cells = json.length;
  const u = stamps.map(() => new Array<number | null>(cells).fill(null));
  const v = stamps.map(() => new Array<number | null>(cells).fill(null));
  let sea = 0;
  json.forEach((point, k) => {
    const lat = lats[Math.floor(k / lons.length)];
    const lon = lons[k % lons.length];
    const sameCell = Math.abs(point.latitude - lat) < SAME_CELL_DEG && Math.abs(point.longitude - lon) < SAME_CELL_DEG;
    if (!sameCell || !point.hourly) return;
    for (let h = 0; h < stamps.length; h++) {
      const speedKmh = point.hourly.ocean_current_velocity[h];
      const toward = point.hourly.ocean_current_direction[h];
      if (typeof speedKmh !== "number" || typeof toward !== "number") continue;
      const speedMs = speedKmh / KMH_PER_MS;
      u[h][k] = speedMs * Math.sin(toward * DEG);
      v[h][k] = speedMs * Math.cos(toward * DEG);
      sea++;
    }
  });
  if (sea === 0) throw new Error("Ocean model has no sea cells in this region");
  // The API reports GMT without a zone suffix.
  return { times: stamps.map((t) => `${t}:00Z`), lattice: { lats, lons, u, v } };
}

async function fetchLattice(lats: number[], lons: number[], nowMs: number, signal?: AbortSignal) {
  const url = buildOceanModelUrl(lats, lons, nowMs);
  const res = await fetch(url, { signal, cache: "force-cache" });
  if (!res.ok) throw new Error(`Open-Meteo marine responded ${res.status}`);
  return { url, ...parseOceanModel((await res.json()) as MarinePoint[], lats, lons) };
}

export async function fetchOceanModel(signal?: AbortSignal): Promise<OceanModelSeries> {
  const nowMs = Date.now();
  const d = OCEAN_DETAIL_BBOX;
  const f = OCEAN_FIELD_BBOX;
  const [detail, wide] = await Promise.all([
    fetchLattice(latticeCentres(d.minLat, d.maxLat), latticeCentres(d.minLon, d.maxLon), nowMs, signal),
    fetchLattice(latticeCentres(f.minLat, f.maxLat, WIDE_STRIDE), latticeCentres(f.minLon, f.maxLon, WIDE_STRIDE), nowMs, signal),
  ]);
  if (detail.times.length !== wide.times.length || detail.times[0] !== wide.times[0]) {
    throw new Error("Ocean model requests returned different hours");
  }
  return { times: detail.times, detail: detail.lattice, wide: wide.lattice, source: { url: wide.url } };
}

/** Index of the held hour nearest a time. */
export function nearestHour(series: OceanModelSeries, timeMs: number): number {
  let best = 0;
  for (let h = 1; h < series.times.length; h++) {
    if (Math.abs(Date.parse(series.times[h]) - timeMs) < Math.abs(Date.parse(series.times[best]) - timeMs)) best = h;
  }
  return best;
}

function atHour(lattice: ModelLattice, hour: number, time: string, url: string): CurrentGrid {
  return {
    time,
    lats: lattice.lats,
    lons: lattice.lons,
    u: lattice.u[hour],
    v: lattice.v[hour],
    resolutionKm: MODEL_RESOLUTION_KM,
    source: { dataset: "open-meteo-marine", url },
  };
}

/** The two lattices for the held hour nearest a time. */
export function oceanModelAt(series: OceanModelSeries, timeMs: number): { detail: CurrentGrid; wide: CurrentGrid } {
  const hour = nearestHour(series, timeMs);
  const time = series.times[hour];
  return {
    detail: atHour(series.detail, hour, time, series.source.url),
    wide: { ...atHour(series.wide, hour, time, series.source.url), resolutionKm: MODEL_RESOLUTION_KM * WIDE_STRIDE },
  };
}
