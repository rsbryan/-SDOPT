import { OCEAN_FIELD_BBOX } from "@/lib/config";
import { DEG } from "@/lib/geo/angles";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/**
 * Surface currents from the Open-Meteo marine API, which serves the Mercator
 * Ocean global model. It is far coarser than the HF radar and is a model, not
 * a measurement, but it has a value for every sea cell every hour, which the
 * radar never does. The map uses it as the base field.
 */
const MARINE_API = "https://marine-api.open-meteo.com/v1/marine";
/** The model's cells are 1/12 of a degree, centred on the half steps. */
const CELLS_PER_DEGREE = 12;
const MODEL_RESOLUTION_KM = 8;
const KMH_PER_MS = 3.6;
/** A returned point further than this from the one asked for is a different cell. */
const SAME_CELL_DEG = 0.02;
const REVALIDATE_SECONDS = 3600;

interface MarinePoint {
  latitude: number;
  longitude: number;
  current?: {
    time: string;
    ocean_current_velocity: number | null;
    /** Degrees true the water is moving toward. */
    ocean_current_direction: number | null;
  };
}

/** Cell centres of the model lattice between two bounds, ascending. */
export function latticeCentres(min: number, max: number): number[] {
  const centres: number[] = [];
  for (let n = Math.floor(min * CELLS_PER_DEGREE); (n + 0.5) / CELLS_PER_DEGREE <= max; n++) {
    const c = (n + 0.5) / CELLS_PER_DEGREE;
    if (c >= min) centres.push(c);
  }
  return centres;
}

function coordinateList(values: number[]): string {
  return values.map((v) => v.toFixed(4)).join(",");
}

export function buildOceanModelUrl(lats: number[], lons: number[]): string {
  const pointLats = lats.flatMap((lat) => lons.map(() => lat));
  const pointLons = lats.flatMap(() => lons);
  return `${MARINE_API}?latitude=${coordinateList(pointLats)}&longitude=${coordinateList(pointLons)}&current=ocean_current_velocity,ocean_current_direction`;
}

/** Convert the API's one-object-per-point response into a row-major grid. Exported for tests. */
export function parseOceanModel(json: MarinePoint[], lats: number[], lons: number[], url: string): CurrentGrid {
  if (!Array.isArray(json) || json.length !== lats.length * lons.length) {
    throw new Error("Ocean model response does not match the requested grid");
  }
  const u: (number | null)[] = [];
  const v: (number | null)[] = [];
  let time = "";
  json.forEach((point, k) => {
    const lat = lats[Math.floor(k / lons.length)];
    const lon = lons[k % lons.length];
    const speedKmh = point.current?.ocean_current_velocity;
    const toward = point.current?.ocean_current_direction;
    const sameCell = Math.abs(point.latitude - lat) < SAME_CELL_DEG && Math.abs(point.longitude - lon) < SAME_CELL_DEG;
    if (!sameCell || typeof speedKmh !== "number" || typeof toward !== "number") {
      u.push(null);
      v.push(null);
      return;
    }
    const speedMs = speedKmh / KMH_PER_MS;
    u.push(speedMs * Math.sin(toward * DEG));
    v.push(speedMs * Math.cos(toward * DEG));
    time ||= point.current!.time;
  });
  if (!u.some((value) => value !== null)) throw new Error("Ocean model has no sea cells in this region");
  return {
    // The API reports GMT without a zone suffix.
    time: `${time}:00Z`,
    lats,
    lons,
    u,
    v,
    resolutionKm: MODEL_RESOLUTION_KM,
    source: { dataset: "open-meteo-marine", url },
  };
}

export async function fetchOceanModel(signal?: AbortSignal): Promise<CurrentGrid> {
  const lats = latticeCentres(OCEAN_FIELD_BBOX.minLat, OCEAN_FIELD_BBOX.maxLat);
  const lons = latticeCentres(OCEAN_FIELD_BBOX.minLon, OCEAN_FIELD_BBOX.maxLon);
  const url = buildOceanModelUrl(lats, lons);
  const res = await fetch(url, { signal, next: { revalidate: REVALIDATE_SECONDS } });
  if (!res.ok) throw new Error(`Open-Meteo marine responded ${res.status}`);
  return parseOceanModel((await res.json()) as MarinePoint[], lats, lons, url);
}
