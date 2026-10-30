import { cellPosition } from "@/lib/model/exposure";
import type { BeachStation, BeachStatusLevel } from "@/lib/sources/beaches";

/** The fields the client needs about a station, flattened for serialization. */
export interface PanelStation {
  id: string;
  name: string;
  beach: string;
  status: BeachStatusLevel;
  lat: number;
  lon: number;
  /** Distance along the cell coast, km, or null outside the cell. */
  alongKm: number | null;
  /** Start of the active event, if the county publishes one. */
  since: string | null;
}

/** Stations in the cell from south to north, then the rest of the county south to north. */
export function toPanelStations(stations: readonly BeachStation[]): PanelStation[] {
  return stations
    .map((s) => ({
      id: s.id,
      name: s.name,
      beach: s.beach,
      status: s.status,
      lat: s.lat,
      lon: s.lon,
      alongKm: cellPosition(s),
      since: s.activeEvents[0]?.issued ?? null,
    }))
    .sort((a, b) => {
      if ((a.alongKm === null) !== (b.alongKm === null)) return a.alongKm === null ? 1 : -1;
      return a.alongKm !== null && b.alongKm !== null ? a.alongKm - b.alongKm : a.lat - b.lat;
    });
}

const DAY_MS = 24 * 3600 * 1000;

/** Whole days between an event start and now, never negative. */
export function daysSince(sinceIso: string, nowIso: string): number {
  return Math.max(0, Math.floor((new Date(nowIso).getTime() - new Date(sinceIso).getTime()) / DAY_MS));
}
