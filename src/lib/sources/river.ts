/**
 * Tijuana River discharge at the International Boundary, from the IBWC
 * Aquarius WebPortal bulk export. 15-minute telemetry, ingested hourly.
 */
const EXPORT_URL = "https://waterdata.ibwc.gov/AQWebPortal/Export/DataSet";
const LOCATION_ID = "11013300";
const DATASET = `Discharge.Telemetry@${LOCATION_ID}`;
const LOOKBACK_HOURS = 72;
const CMS_TO_CFS = 35.3147;

export interface RiverSample {
  /** ISO timestamp, UTC. */
  time: string;
  /** Discharge, m^3/s. */
  cms: number;
}

export interface RiverFlow {
  locationId: string;
  stationName: string;
  lat: number;
  lon: number;
  samples: RiverSample[];
  latest: RiverSample;
  /** Mean discharge over the trailing 24 h of samples, m^3/s. */
  mean24hCms: number;
  source: { url: string };
}

export const RIVER_STATION = {
  locationId: LOCATION_ID,
  name: "Tijuana River at International Boundary",
  lat: 32.5433,
  lon: -117.0503,
};

export function cmsToCfs(cms: number): number {
  return cms * CMS_TO_CFS;
}

function isoNoZone(d: Date): string {
  return d.toISOString().slice(0, 19);
}

export function buildRiverUrl(now: Date = new Date()): string {
  const start = new Date(now.getTime() - LOOKBACK_HOURS * 3600 * 1000);
  const params = new URLSearchParams({
    DataSet: DATASET,
    ExportFormat: "csv",
    Compressed: "false",
    RoundData: "true",
    Calendar: "CALENDARYEAR",
    Timezone: "0",
    DateRange: "Custom",
    StartTime: isoNoZone(start),
    EndTime: isoNoZone(now),
  });
  return `${EXPORT_URL}?${params.toString()}`;
}

/** Parse the CSV export. Timestamps are taken as UTC (request uses Timezone=0). */
export function parseRiverCsv(text: string, url: string): RiverFlow {
  if (!/^Timestamp/m.test(text)) throw new Error("IBWC export: no timestamp header (empty response?)");
  const samples: RiverSample[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}),(-?[\d.]+)/);
    if (!m) continue;
    samples.push({ time: `${m[1]}T${m[2]}Z`, cms: Number(m[3]) });
  }
  if (samples.length === 0) throw new Error("IBWC export: no samples");
  const latest = samples[samples.length - 1];
  const cutoff = new Date(latest.time).getTime() - 24 * 3600 * 1000;
  const last24 = samples.filter((s) => new Date(s.time).getTime() > cutoff);
  const mean24hCms = last24.reduce((a, s) => a + s.cms, 0) / last24.length;
  return {
    locationId: LOCATION_ID,
    stationName: RIVER_STATION.name,
    lat: RIVER_STATION.lat,
    lon: RIVER_STATION.lon,
    samples,
    latest,
    mean24hCms,
    source: { url },
  };
}

export async function fetchRiverFlow(signal?: AbortSignal): Promise<RiverFlow> {
  const url = buildRiverUrl();
  const res = await fetch(url, {
    signal,
    headers: { Cookie: "disclaimer=accepted" },
    next: { revalidate: 1800 },
  });
  if (!res.ok) throw new Error(`IBWC export responded ${res.status}`);
  return parseRiverCsv(await res.text(), url);
}
