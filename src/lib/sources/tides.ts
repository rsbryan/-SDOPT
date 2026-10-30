import { NOAA_TIDE_STATION } from "@/lib/config";

const NOAA_BASE = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";

export interface TideEvent {
  /** ISO timestamp, UTC. */
  time: string;
  /** Height in metres above MLLW. */
  heightM: number;
  type: "H" | "L";
}

export interface TidePredictions {
  stationId: string;
  events: TideEvent[];
  source: { url: string };
}

interface NoaaResponse {
  predictions?: { t: string; v: string; type: "H" | "L" }[];
  error?: { message: string };
}

function yyyymmdd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export function buildTidesUrl(now: Date = new Date()): string {
  const begin = new Date(now.getTime() - 12 * 3600 * 1000);
  const params = new URLSearchParams({
    station: NOAA_TIDE_STATION,
    product: "predictions",
    datum: "MLLW",
    time_zone: "gmt",
    units: "metric",
    interval: "hilo",
    format: "json",
    begin_date: yyyymmdd(begin),
    range: "72",
  });
  return `${NOAA_BASE}?${params.toString()}`;
}

export function parseTides(json: NoaaResponse, url: string): TidePredictions {
  if (json.error) throw new Error(`NOAA tides: ${json.error.message}`);
  if (!json.predictions) throw new Error("NOAA tides: no predictions in response");
  const events = json.predictions.map((p) => ({
    time: p.t.replace(" ", "T") + ":00Z",
    heightM: Number(p.v),
    type: p.type,
  }));
  return { stationId: NOAA_TIDE_STATION, events, source: { url } };
}

export async function fetchTides(signal?: AbortSignal): Promise<TidePredictions> {
  const url = buildTidesUrl();
  const res = await fetch(url, { signal, next: { revalidate: 3600 } });
  if (!res.ok) throw new Error(`NOAA tides responded ${res.status}`);
  return parseTides((await res.json()) as NoaaResponse, url);
}
