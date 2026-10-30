import { REGION_BBOX } from "@/lib/config";

/**
 * NOAA CoastWatch ERDDAP mirror of the SCCOOS HF radar network.
 * ucsdHfrW1 is the 1 km hourly real-time vector product for the US West Coast.
 */
const ERDDAP_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap";
const DATASET_ID = "ucsdHfrW1";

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
  source: { dataset: string; url: string };
}

interface ErddapTable {
  table: {
    columnNames: string[];
    rows: (string | number | null)[][];
  };
}

export function buildCurrentsUrl(): string {
  const { minLat, maxLat, minLon, maxLon } = REGION_BBOX;
  const dims = `[(last)][(${minLat}):(${maxLat})][(${minLon}):(${maxLon})]`;
  const query = `water_u${dims},water_v${dims}`;
  return `${ERDDAP_BASE}/${DATASET_ID}.json?${encodeURIComponent(query)}`;
}

/** Convert the ERDDAP row table into a dense grid. Exported for tests. */
export function parseErddapGrid(json: ErddapTable, url: string): CurrentGrid {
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
    const k =
      latIndex.get(r[iLat] as number)! * lons.length +
      lonIndex.get(r[iLon] as number)!;
    const ru = r[iU];
    const rv = r[iV];
    if (typeof ru === "number" && Number.isFinite(ru) && typeof rv === "number" && Number.isFinite(rv)) {
      u[k] = ru;
      v[k] = rv;
    }
  }

  if (!u.some((value) => value !== null)) {
    throw new Error("HF radar has no current observations in this region");
  }

  return {
    time: rows[0][iT] as string,
    lats,
    lons,
    u,
    v,
    source: { dataset: DATASET_ID, url },
  };
}

export async function fetchCurrentGrid(signal?: AbortSignal): Promise<CurrentGrid> {
  const url = buildCurrentsUrl();
  const res = await fetch(url, { signal, next: { revalidate: 1800 } });
  if (!res.ok) throw new Error(`ERDDAP ${DATASET_ID} responded ${res.status}`);
  const json = (await res.json()) as ErddapTable;
  return parseErddapGrid(json, url);
}
