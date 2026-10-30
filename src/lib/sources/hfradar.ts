import { REGION_BBOX } from "@/lib/config";

/**
 * NOAA CoastWatch ERDDAP mirror of the SCCOOS HF radar network. ucsdHfrW1 is
 * the 1 km hourly real-time vector product for the US West Coast; the mirror
 * sometimes drops it for hours while the 2 km product stays up, so the 2 km
 * grid is the fallback rather than an empty map.
 */
const ERDDAP_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap";
export const RADAR_DATASETS = [
  { id: "ucsdHfrW1", resolutionKm: 1 },
  { id: "ucsdHfrW2", resolutionKm: 2 },
] as const;
type RadarDataset = (typeof RADAR_DATASETS)[number];
/**
 * The newest hour often arrives with a fraction of its cells filled while the
 * remaining radials are still being combined, which leaves the map nearly
 * empty. Fetch a few recent hours and use the newest one that is reasonably
 * complete compared with the best of them.
 */
const LOOKBACK_HOURS = 4;
const MIN_COVERAGE_OF_BEST = 0.5;

export interface CurrentGrid {
  /** ISO timestamp of the observation hour. */
  time: string;
  /** Ascending latitudes (rows). */
  lats: number[];
  /** Ascending longitudes (columns). */
  lons: number[];
  /** Eastward velocity m/s, row-major [lat][lon], null where no data. */
  u: (number | null)[];
  /** Northward velocity m/s, row-major [lat][lon], null where no data. */
  v: (number | null)[];
  resolutionKm: number;
  source: { dataset: string; url: string };
}

interface ErddapTable {
  table: {
    columnNames: string[];
    rows: (string | number | null)[][];
  };
}

export function buildCurrentsUrl(hours: number = LOOKBACK_HOURS, dataset: RadarDataset = RADAR_DATASETS[0]): string {
  const { minLat, maxLat, minLon, maxLon } = REGION_BBOX;
  // Index form: last-n counts hourly steps. The value form (last-n) would mean n seconds.
  const time = hours > 1 ? `[last-${hours - 1}:last]` : "[last]";
  const dims = `${time}[(${minLat}):(${maxLat})][(${minLon}):(${maxLon})]`;
  const query = `water_u${dims},water_v${dims}`;
  return `${ERDDAP_BASE}/${dataset.id}.json?${encodeURIComponent(query)}`;
}

function observed(r: (string | number | null)[], iU: number, iV: number): boolean {
  const ru = r[iU];
  const rv = r[iV];
  return typeof ru === "number" && Number.isFinite(ru) && typeof rv === "number" && Number.isFinite(rv);
}

/** The newest hour with at least half the observed cells of the best hour. */
function chooseHour(rows: (string | number | null)[][], iT: number, iU: number, iV: number): string {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const t = r[iT] as string;
    counts.set(t, (counts.get(t) ?? 0) + (observed(r, iU, iV) ? 1 : 0));
  }
  const best = Math.max(...counts.values());
  const hours = [...counts.keys()].sort();
  for (let i = hours.length - 1; i >= 0; i--) {
    if (counts.get(hours[i])! >= best * MIN_COVERAGE_OF_BEST) return hours[i];
  }
  return hours[hours.length - 1];
}

/** Convert the ERDDAP row table into a dense grid for one hour. Exported for tests. */
export function parseErddapGrid(json: ErddapTable, url: string, dataset: RadarDataset = RADAR_DATASETS[0]): CurrentGrid {
  const { columnNames, rows } = json.table;
  const iT = columnNames.indexOf("time");
  const iLat = columnNames.indexOf("latitude");
  const iLon = columnNames.indexOf("longitude");
  const iU = columnNames.indexOf("water_u");
  const iV = columnNames.indexOf("water_v");
  if ([iT, iLat, iLon, iU, iV].some((i) => i < 0)) {
    throw new Error("ERDDAP response missing expected columns");
  }
  if (rows.length === 0) throw new Error("ERDDAP response has no rows");
  const hour = chooseHour(rows, iT, iU, iV);

  const latSet = new Set<number>();
  const lonSet = new Set<number>();
  for (const r of rows) {
    latSet.add(r[iLat] as number);
    lonSet.add(r[iLon] as number);
  }
  const lats = [...latSet].sort((a, b) => a - b);
  const lons = [...lonSet].sort((a, b) => a - b);
  const latIndex = new Map(lats.map((v, i) => [v, i]));
  const lonIndex = new Map(lons.map((v, i) => [v, i]));

  const n = lats.length * lons.length;
  const u = new Array<number | null>(n).fill(null);
  const v = new Array<number | null>(n).fill(null);
  for (const r of rows) {
    if (r[iT] !== hour || !observed(r, iU, iV)) continue;
    const k =
      latIndex.get(r[iLat] as number)! * lons.length +
      lonIndex.get(r[iLon] as number)!;
    u[k] = r[iU] as number;
    v[k] = r[iV] as number;
  }

  if (!u.some((value) => value !== null)) {
    throw new Error("HF radar has no current observations in this region");
  }

  return {
    time: hour,
    lats,
    lons,
    u,
    v,
    resolutionKm: dataset.resolutionKm,
    source: { dataset: dataset.id, url },
  };
}

export async function fetchCurrentGrid(signal?: AbortSignal): Promise<CurrentGrid> {
  const failures: string[] = [];
  for (const dataset of RADAR_DATASETS) {
    if (signal?.aborted) break;
    try {
      const url = buildCurrentsUrl(LOOKBACK_HOURS, dataset);
      const res = await fetch(url, { signal, next: { revalidate: 1800 } });
      if (!res.ok) throw new Error(`ERDDAP ${dataset.id} responded ${res.status}`);
      return parseErddapGrid((await res.json()) as ErddapTable, url, dataset);
    } catch (err) {
      if (signal?.aborted) throw err;
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(failures.join("; ") || "HF radar request aborted");
}
