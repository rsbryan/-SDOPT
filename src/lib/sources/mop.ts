/**
 * CDIP MOP (Monitoring and Prediction) alongshore nearshore wave model.
 * Each "D" point is a 10 m depth site every 100 m along the San Diego
 * County coast, with the offshore buoy spectrum transformed to the site
 * including island and headland sheltering. The files expose the
 * alongshore radiation stress directly, which is the surfzone forcing.
 *
 * Served over OPeNDAP; we use the .ascii response to avoid a NetCDF client.
 */
const THREDDS_BASE = "https://thredds.cdip.ucsd.edu/thredds/dodsC/cdip/model/MOP_alongshore";
const NOWCAST_TAIL_HOURS = 24;
const GOOD_FLAG = 1;

export const MOP_SITE = {
  /** Point off the Imperial Beach pier. */
  id: "D0050",
  name: "Imperial Beach pier (MOP D0050)",
};

export interface MopRecord {
  /** ISO timestamp, UTC. */
  time: string;
  /** Significant wave height at the 10 m site, m. */
  hs: number;
  /** Peak period, s. */
  tp: number;
  /** Peak direction waves come from, degrees true. */
  dp: number;
  /** Sxy-weighted bulk direction, degrees true. */
  dm: number;
  /** Alongshore radiation stress / (rho g), m^2. Positive means waves from the south side of the shore normal, driving northward flow on this west-facing coast. */
  sxy: number;
  good: boolean;
}

export interface MopSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  depthM: number;
  shoreNormalDeg: number;
}

export interface MopSeries {
  site: MopSite;
  /** Hourly nowcast, most recent last. */
  nowcast: MopRecord[];
  /** 3-hourly model run spanning a few days back and about a week ahead. */
  forecast: MopRecord[];
  source: { nowcastUrl: string; forecastUrl: string };
}

const RECORD_VARS = ["waveTime", "waveFlagPrimary", "waveHs", "waveTp", "waveDp", "waveDm", "waveSxy"] as const;
const SITE_VARS = ["metaLatitude", "metaLongitude", "metaWaterDepth", "metaShoreNormal"] as const;

/** Parse an OPeNDAP .ascii response into named numeric arrays and scalars. */
export function parseOpendapAscii(text: string): Record<string, number[]> {
  const sep = text.indexOf("---");
  if (sep < 0) throw new Error("OPeNDAP ascii: missing data separator");
  const body = text.slice(sep).split("\n").slice(1);
  const out: Record<string, number[]> = {};
  for (let i = 0; i < body.length; i++) {
    const line = body[i].trim();
    if (!line) continue;
    const arr = line.match(/^(\w+)\[\d+\]$/);
    if (arr) {
      const values = (body[i + 1] ?? "").split(",").map((s) => Number(s.trim()));
      out[arr[1]] = values;
      i += 1;
      continue;
    }
    const scalar = line.match(/^(\w+),\s*(.+)$/);
    if (scalar) {
      const n = Number(scalar[2]);
      out[scalar[1]] = [Number.isFinite(n) ? n : NaN];
    }
  }
  return out;
}

export function toRecords(vars: Record<string, number[]>): MopRecord[] {
  for (const v of RECORD_VARS) {
    if (!vars[v]) throw new Error(`MOP: missing variable ${v}`);
  }
  const n = vars.waveTime.length;
  const out: MopRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      time: new Date(vars.waveTime[i] * 1000).toISOString().replace(".000Z", "Z"),
      hs: vars.waveHs[i],
      tp: vars.waveTp[i],
      dp: vars.waveDp[i],
      dm: vars.waveDm[i],
      sxy: vars.waveSxy[i],
      good: vars.waveFlagPrimary[i] === GOOD_FLAG,
    });
  }
  return out;
}

export function toSite(vars: Record<string, number[]>, id: string, name: string): MopSite {
  for (const v of SITE_VARS) {
    if (!vars[v] || !Number.isFinite(vars[v][0])) throw new Error(`MOP: missing ${v}`);
  }
  return {
    id,
    name,
    lat: vars.metaLatitude[0],
    lon: vars.metaLongitude[0],
    depthM: vars.metaWaterDepth[0],
    shoreNormalDeg: vars.metaShoreNormal[0],
  };
}

function range(from: number, to: number): string {
  return `[${from}:1:${to}]`;
}

export function buildNowcastUrl(siteId: string, length: number): string {
  const to = length - 1;
  const from = Math.max(0, length - NOWCAST_TAIL_HOURS);
  const vars = RECORD_VARS.map((v) => `${v}${range(from, to)}`).concat(SITE_VARS).join(",");
  return `${THREDDS_BASE}/${siteId}_nowcast.nc.ascii?${vars}`;
}

export function buildForecastUrl(siteId: string): string {
  const vars = [...RECORD_VARS, ...SITE_VARS].join(",");
  return `${THREDDS_BASE}/${siteId}_forecast.nc.ascii?${vars}`;
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(url, { signal, next: { revalidate: 1800 } });
  if (!res.ok) throw new Error(`MOP THREDDS responded ${res.status} for ${url}`);
  return res.text();
}

async function nowcastLength(siteId: string, signal?: AbortSignal): Promise<number> {
  const dds = await fetchText(`${THREDDS_BASE}/${siteId}_nowcast.nc.dds`, signal);
  const m = dds.match(/waveTime\[waveTime = (\d+)\]/);
  if (!m) throw new Error("MOP: could not read nowcast length");
  return Number(m[1]);
}

export async function fetchMopSeries(siteId: string = MOP_SITE.id, signal?: AbortSignal): Promise<MopSeries> {
  const length = await nowcastLength(siteId, signal);
  const nowcastUrl = buildNowcastUrl(siteId, length);
  const forecastUrl = buildForecastUrl(siteId);
  const [nowText, fcText] = await Promise.all([fetchText(nowcastUrl, signal), fetchText(forecastUrl, signal)]);
  const nowVars = parseOpendapAscii(nowText);
  const fcVars = parseOpendapAscii(fcText);
  return {
    site: toSite(nowVars, siteId, MOP_SITE.name),
    nowcast: toRecords(nowVars),
    forecast: toRecords(fcVars),
    source: { nowcastUrl, forecastUrl },
  };
}
