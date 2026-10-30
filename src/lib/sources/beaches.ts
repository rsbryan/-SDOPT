/**
 * San Diego County Department of Environmental Health beach water quality
 * status, read from the OutSystems app behind sdbeachinfo.com.
 *
 * The app is a public SPA: no login, no session cookie. Each screen data
 * call needs the anonymous CSRF token that ships in the runtime bundle, the
 * current module version token, and a per-endpoint apiVersion that changes
 * whenever the county republishes. Both versions are resolved live so the
 * scraper survives republishes.
 */

const BASE = "https://cosdapps.sandiegocounty.gov/sdbeachinfo";
const MODULE = "CoSD_Beach_Water_CW";
/** Anonymous CSRF token embedded in the public OutSystems runtime. Not a secret. */
const ANON_CSRF_TOKEN =
  process.env.SDBEACHINFO_CSRF_TOKEN ?? "T6C+9iB49TLra4jEsMeSckDMNhQ=";
const MAX_RECORDS = 1000;
const REVALIDATE_SECONDS = 1800;
const NEVER_LIFTED_PREFIX = "1900-";

export type BeachStatusLevel = "open" | "advisory" | "warning" | "closed";

const PRIORITY_TO_STATUS: Record<number, BeachStatusLevel> = {
  1: "open",
  2: "advisory",
  3: "warning",
  4: "closed",
};

export interface BeachEvent {
  type: string;
  reason: string;
  issued: string;
}

export interface BeachStation {
  id: string;
  /** County station code such as "IB-030". Null when the id map lacks it. */
  stationId: string | null;
  beach: string;
  name: string;
  city: string;
  region: string;
  lat: number;
  lon: number;
  status: BeachStatusLevel;
  description: string;
  activeEvents: BeachEvent[];
}

export interface BeachStatus {
  /** County's own "last updated" stamp, if reported. */
  updatedAt: string | null;
  stations: BeachStation[];
  source: { url: string };
}

interface Endpoint {
  block: string;
  action: string;
  viewName: string;
}

const STATIONS_ENDPOINT: Endpoint = {
  block: "HomeBlockNew",
  action: "ScreenDataSetGetSiteById",
  viewName: "MainFlow.Home",
};
const EVENTS_ENDPOINT: Endpoint = {
  block: "SamplePostingReportBlock",
  action: "ScreenDataSetGetSites",
  viewName: "MainFlow.SamplePostingReport",
};
const STATION_IDS_ENDPOINT: Endpoint = {
  block: "SampleBlock",
  action: "ScreenDataSetGetSites",
  viewName: "MainFlow.SamplesReport",
};
const LAST_UPDATE_ENDPOINT: Endpoint = {
  block: "HomeBlockNew",
  action: "DataActionGetLastDateTime",
  viewName: "MainFlow.Home",
};

interface RawSite {
  Id: string;
  BeachName: string;
  LocationName: string;
  City: string;
  Region: string;
  Latitude: string;
  Longitude: string;
  Description: string;
  PriorityMax: number;
}

interface RawEvent {
  BeachName: string;
  StationID: string;
  EventType: string;
  Reason: string;
  IssueDateTime: string;
  LiftedDateTime: string;
}

interface RawStationId {
  Id: string;
  /** "Location Name (STATION-ID)" */
  Attribute1: string;
}

interface ScreenResponse<T> {
  versionInfo?: { hasApiVersionChanged?: boolean; hasModuleVersionChanged?: boolean };
  data: T;
}

type ListResponse<T> = ScreenResponse<{ List: { List: T[] } } | { List: T[] }>;

function extractList<T>(json: ListResponse<T>, label: string): T[] {
  if (json.versionInfo?.hasApiVersionChanged) {
    throw new Error(`sdbeachinfo ${label}: apiVersion is stale`);
  }
  const data = json.data as { List: { List: T[] } | T[] };
  const list = Array.isArray(data.List) ? data.List : data.List?.List;
  if (!Array.isArray(list)) throw new Error(`sdbeachinfo ${label}: no list in response`);
  return list;
}

export function parseStationIdMap(json: ListResponse<RawStationId>): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of extractList(json, "station ids")) {
    const m = row.Attribute1.match(/\(([A-Z]{2}-\d{3})\)\s*$/);
    if (m) out.set(row.Id, m[1]);
  }
  return out;
}

export function parseActiveEvents(json: ListResponse<RawEvent>): Map<string, BeachEvent[]> {
  const out = new Map<string, BeachEvent[]>();
  const seen = new Set<string>();
  for (const row of extractList(json, "events")) {
    if (!row.LiftedDateTime.startsWith(NEVER_LIFTED_PREFIX)) continue;
    const key = `${row.StationID}|${row.EventType}|${row.IssueDateTime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = out.get(row.StationID) ?? [];
    list.push({ type: row.EventType, reason: row.Reason, issued: row.IssueDateTime });
    out.set(row.StationID, list);
  }
  return out;
}

export function parseStations(
  json: ListResponse<RawSite>,
  stationIds: Map<string, string>,
  activeEvents: Map<string, BeachEvent[]>,
): BeachStation[] {
  return extractList(json, "stations").map((s) => {
    const status = PRIORITY_TO_STATUS[s.PriorityMax];
    if (!status) throw new Error(`sdbeachinfo: unknown PriorityMax ${s.PriorityMax}`);
    const lat = Number(s.Latitude);
    const lon = Number(s.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`sdbeachinfo: bad coordinates for station ${s.Id}`);
    }
    const stationId = stationIds.get(s.Id) ?? null;
    return {
      id: s.Id,
      stationId,
      beach: s.BeachName,
      name: s.LocationName,
      city: s.City,
      region: s.Region,
      lat,
      lon,
      status,
      description: s.Description,
      activeEvents: stationId ? (activeEvents.get(stationId) ?? []) : [],
    };
  });
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(url, { signal, next: { revalidate: REVALIDATE_SECONDS } });
  if (!res.ok) throw new Error(`sdbeachinfo GET ${url} responded ${res.status}`);
  return res.text();
}

async function resolveModuleVersion(signal?: AbortSignal): Promise<string> {
  const text = await fetchText(`${BASE}/moduleservices/moduleversioninfo`, signal);
  const m = text.match(/"versionToken":"([^"]+)"/);
  if (!m) throw new Error("sdbeachinfo: could not resolve module version");
  return m[1];
}

async function resolveApiVersion(ep: Endpoint, signal?: AbortSignal): Promise<string> {
  const text = await fetchText(`${BASE}/scripts/${MODULE}.MainFlow.${ep.block}.mvc.js`, signal);
  const re = new RegExp(`${ep.block}/${ep.action}", "([^"]+)"`);
  const m = text.match(re);
  if (!m) throw new Error(`sdbeachinfo: could not resolve apiVersion for ${ep.action}`);
  return m[1];
}

async function callScreen<T>(
  ep: Endpoint,
  moduleVersion: string,
  withInputs: boolean,
  signal?: AbortSignal,
): Promise<T> {
  const apiVersion = await resolveApiVersion(ep, signal);
  const body: Record<string, unknown> = {
    versionInfo: { moduleVersion, apiVersion },
    viewName: ep.viewName,
    screenData: { variables: {} },
  };
  if (withInputs) body.inputParameters = { StartIndex: 0, MaxRecords: MAX_RECORDS };
  const res = await fetch(`${BASE}/screenservices/${MODULE}/MainFlow/${ep.block}/${ep.action}`, {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-CSRFToken": ANON_CSRF_TOKEN,
    },
    body: JSON.stringify(body),
    next: { revalidate: REVALIDATE_SECONDS },
  });
  if (!res.ok) throw new Error(`sdbeachinfo ${ep.action} responded ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchBeachStatus(signal?: AbortSignal): Promise<BeachStatus> {
  const moduleVersion = await resolveModuleVersion(signal);
  const [sites, events, ids, last] = await Promise.all([
    callScreen<ListResponse<RawSite>>(STATIONS_ENDPOINT, moduleVersion, true, signal),
    callScreen<ListResponse<RawEvent>>(EVENTS_ENDPOINT, moduleVersion, true, signal),
    callScreen<ListResponse<RawStationId>>(STATION_IDS_ENDPOINT, moduleVersion, true, signal),
    callScreen<ScreenResponse<{ LastUpdate?: string }>>(LAST_UPDATE_ENDPOINT, moduleVersion, false, signal),
  ]);
  const stations = parseStations(sites, parseStationIdMap(ids), parseActiveEvents(events));
  return {
    updatedAt: last.data?.LastUpdate ?? null,
    stations,
    source: { url: "https://www.sdbeachinfo.com/" },
  };
}
