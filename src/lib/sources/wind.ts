import { NWS_HOURLY_FORECAST_URL, UPSTREAM_USER_AGENT } from "@/lib/config";

const COMPASS_TO_DEG: Record<string, number> = {
  N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
  S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5,
};
const MPH_TO_MS = 0.44704;
const HOURS_TO_KEEP = 48;

export interface WindHour {
  /** ISO timestamp with offset, as given by NWS. */
  time: string;
  /** m/s */
  speedMs: number;
  /** Direction wind comes from, degrees true. Null when calm. */
  fromDeg: number | null;
  shortForecast: string;
}

export interface WindForecast {
  hours: WindHour[];
  source: { url: string };
}

interface NwsPeriod {
  startTime: string;
  windSpeed: string;
  windDirection: string;
  shortForecast: string;
}

interface NwsResponse {
  properties?: { periods?: NwsPeriod[] };
}

/** "10 mph" or "5 to 10 mph" -> m/s (upper bound of a range). */
export function parseWindSpeed(text: string): number {
  const nums = text.match(/\d+(\.\d+)?/g);
  if (!nums || nums.length === 0) throw new Error(`NWS wind speed unparseable: ${text}`);
  return Number(nums[nums.length - 1]) * MPH_TO_MS;
}

export function parseWindForecast(json: NwsResponse, url: string): WindForecast {
  const periods = json.properties?.periods;
  if (!periods || periods.length === 0) throw new Error("NWS forecast: no periods");
  const hours = periods.slice(0, HOURS_TO_KEEP).map((p) => {
    const dir = p.windDirection.trim();
    const fromDeg = dir === "" ? null : COMPASS_TO_DEG[dir];
    if (fromDeg === undefined) throw new Error(`NWS wind direction unknown: ${dir}`);
    return {
      time: p.startTime,
      speedMs: parseWindSpeed(p.windSpeed),
      fromDeg,
      shortForecast: p.shortForecast,
    };
  });
  return { hours, source: { url } };
}

export async function fetchWindForecast(signal?: AbortSignal): Promise<WindForecast> {
  const url = NWS_HOURLY_FORECAST_URL;
  const res = await fetch(url, {
    signal,
    headers: { "User-Agent": UPSTREAM_USER_AGENT, Accept: "application/geo+json" },
    next: { revalidate: 3600 },
  });
  if (!res.ok) throw new Error(`NWS responded ${res.status}`);
  return parseWindForecast((await res.json()) as NwsResponse, url);
}
