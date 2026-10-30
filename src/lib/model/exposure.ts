import { POLLUTION_SOURCES } from "@/lib/config";
import { projectOntoCoast } from "@/lib/geo/coast";
import type { AlongshoreDirection } from "@/lib/model/longshore";
import type { BeachStation } from "@/lib/sources/beaches";

/**
 * Where a beach sits relative to the shoreline sewage sources, given the
 * direction the surfzone is moving. This is geometry on top of the transport
 * heuristic, not a water quality prediction: it says which way water at the
 * sources is travelling and how far it gets, never whether a beach is clean.
 */

/** Horizon for drift distances shown on the map and the coast strip. */
export const DRIFT_HOURS = 12;
const MS_TO_KMH = 3.6;
/** A station further than this from the open-coast line is not on it. */
const MAX_COAST_OFFSET_KM = 1.2;
/** Shoreline sources only; the South Bay outfall discharges miles offshore. */
const MAX_SOURCE_OFFSET_KM = 1;
/** Closer than this to a source, a station is at the source in any transport. */
const AT_SOURCE_KM = 0.3;
/** Bay-side stations share coordinates with the ocean shore but not its water. */
const BAY_BEACH = /san diego bay/i;

export interface ShoreSource {
  id: string;
  name: string;
  alongKm: number;
}

export const SHORE_SOURCES: readonly ShoreSource[] = POLLUTION_SOURCES.map((s) => ({
  id: s.id,
  name: s.name,
  ...projectOntoCoast(s.lon, s.lat),
}))
  .filter((s) => s.offsetKm <= MAX_SOURCE_OFFSET_KM)
  .map(({ id, name, alongKm }) => ({ id, name, alongKm }))
  .sort((a, b) => a.alongKm - b.alongKm);

export interface Transport {
  direction: AlongshoreDirection;
  /** Signed speed, m/s, positive northward. */
  speedMs: number;
}

/** Distance surfzone water travels along the beach over the horizon, km. */
export function driftKm(speedMs: number, hours: number = DRIFT_HOURS): number {
  return Math.abs(speedMs) * MS_TO_KMH * hours;
}

/** Distance along the cell coast, or null for a station outside the cell. */
export function cellPosition(station: Pick<BeachStation, "lat" | "lon" | "beach">): number | null {
  if (BAY_BEACH.test(station.beach)) return null;
  const p = projectOntoCoast(station.lon, station.lat);
  return p.offsetKm <= MAX_COAST_OFFSET_KM ? p.alongKm : null;
}

export type Exposure =
  | { kind: "outside" }
  | { kind: "atSource"; source: ShoreSource }
  | { kind: "slack"; nearest: ShoreSource; distanceKm: number }
  | { kind: "downstream"; source: ShoreSource; distanceKm: number; reachKm: number }
  | { kind: "clear"; direction: "north" | "south" };

export type ExposureKind = Exposure["kind"];

function nearestSource(alongKm: number): ShoreSource {
  return SHORE_SOURCES.reduce((best, s) =>
    Math.abs(s.alongKm - alongKm) < Math.abs(best.alongKm - alongKm) ? s : best,
  );
}

export function exposureAt(alongKm: number | null, transport: Transport): Exposure {
  if (alongKm === null) return { kind: "outside" };
  const nearest = nearestSource(alongKm);
  const nearestKm = Math.abs(nearest.alongKm - alongKm);
  if (nearestKm < AT_SOURCE_KM) return { kind: "atSource", source: nearest };
  if (transport.direction === "none") return { kind: "slack", nearest, distanceKm: nearestKm };

  const north = transport.direction === "north";
  const upstream = SHORE_SOURCES.filter((s) => (north ? s.alongKm < alongKm : s.alongKm > alongKm));
  if (upstream.length === 0) return { kind: "clear", direction: transport.direction };
  const source = north ? upstream[upstream.length - 1] : upstream[0];
  return {
    kind: "downstream",
    source,
    distanceKm: Math.abs(alongKm - source.alongKm),
    reachKm: driftKm(transport.speedMs),
  };
}

export interface ExposureCopy {
  title: string;
  detail: string;
}

function km(value: number): string {
  return value < 10 ? value.toFixed(1) : value.toFixed(0);
}

function sourceLabel(source: ShoreSource): string {
  return source.id === "tj-river" ? "the Tijuana River mouth" : `the ${source.name.replace(/\s*\(.*\)$/, "")} plant`;
}

export function describeExposure(e: Exposure, transport: Transport): ExposureCopy {
  const speed = `${km(Math.abs(transport.speedMs) * MS_TO_KMH)} km/h`;
  switch (e.kind) {
    case "outside":
      return {
        title: "Outside the plume's reach",
        detail:
          "This beach is outside the Silver Strand littoral cell, the stretch of coast the Tijuana River and Punta Bandera plumes travel along. Closures here usually come from local runoff.",
      };
    case "atSource":
      return {
        title: "At the source",
        detail: `This station sits at ${sourceLabel(e.source)}. It gets the discharge first, whichever way the surfzone is moving.`,
      };
    case "slack":
      return {
        title: "Surfzone nearly still",
        detail: `Transport is only about ${speed}, so plumes stay close to where they enter the water. This beach is ${km(e.distanceKm)} km from ${sourceLabel(e.nearest)}.`,
      };
    case "downstream":
      return e.distanceKm <= e.reachKm
        ? {
            title: "In the drift path",
            detail: `Surfzone water is moving ${transport.direction} at ${speed}. Water leaving ${sourceLabel(e.source)} travels about ${km(e.reachKm)} km in ${DRIFT_HOURS} hours, and this beach is ${km(e.distanceKm)} km away.`,
          }
        : {
            title: `Downstream, beyond ${DRIFT_HOURS} hours`,
            detail: `Surfzone water is moving ${transport.direction} toward this beach from ${sourceLabel(e.source)}, ${km(e.distanceKm)} km away. At ${speed} that is more than ${DRIFT_HOURS} hours of travel.`,
          };
    case "clear":
      return {
        title: "Upstream of the sources",
        detail: `Surfzone water is moving ${e.direction}, away from this beach and toward ${e.direction === "south" ? "Playas de Tijuana" : "Coronado"}.`,
      };
  }
}

const BEACH_SUFFIX = /\s+(Municipal Beach|City Beaches|State Beach|State Park|National Wildlife Refuge)$/;

/** "Imperial Beach Municipal Beach" reads as "Imperial Beach" in a sentence. */
export function shortBeach(beach: string): string {
  return beach.replace(BEACH_SUFFIX, "");
}

/** One plain answer for the whole cell: which way, how fast, how far. */
export function cellSummary(
  transport: Transport,
  stations: readonly { beach: string; alongKm: number }[],
): ExposureCopy {
  const speed = `${km(Math.abs(transport.speedMs) * MS_TO_KMH)} km/h`;
  const river = SHORE_SOURCES.find((s) => s.id === "tj-river");
  if (transport.direction === "none" || !river) {
    return {
      title: "The surfzone is nearly still",
      detail:
        "With waves arriving almost straight onshore, plumes stay near the Tijuana River mouth and Punta Bandera, and the beaches beside them take the load.",
    };
  }
  const reach = driftKm(transport.speedMs);
  if (transport.direction === "south") {
    return {
      title: `Drifting south at ${speed}`,
      detail: `Water leaving the Tijuana River mouth travels about ${km(reach)} km south in ${DRIFT_HOURS} hours, toward Playas de Tijuana and away from Imperial Beach.`,
    };
  }
  const reached = stations
    .filter((s) => s.alongKm > river.alongKm && s.alongKm - river.alongKm <= reach)
    .sort((a, b) => b.alongKm - a.alongKm)[0];
  return {
    title: `Drifting north at ${speed}`,
    detail: reached
      ? `Water leaving the Tijuana River mouth travels about ${km(reach)} km north in ${DRIFT_HOURS} hours, as far as ${shortBeach(reached.beach)}.`
      : `Water leaving the Tijuana River mouth travels about ${km(reach)} km north in ${DRIFT_HOURS} hours, short of the next sampled beach.`,
  };
}
