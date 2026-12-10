import { fetchBeachStatus, type BeachStatus } from "@/lib/sources/beaches";
import { fetchWaveSpectrum, type WaveSpectrum } from "@/lib/sources/cdip";
import { fetchCurrentGrid, type CurrentGrid } from "@/lib/sources/hfradar";
import { fetchTides, type TidePredictions } from "@/lib/sources/tides";
import { fetchWindForecast, type WindForecast } from "@/lib/sources/wind";
import { fetchRiverFlow, type RiverFlow } from "@/lib/sources/river";
import { fetchOceanModel, type OceanModelSeries } from "@/lib/sources/oceanModel";
import { fetchMopSeries } from "@/lib/sources/mop";
import { buildOutlook, type TransportOutlook } from "@/lib/model/outlook";
import { estimateLongshore, type LongshoreEstimate } from "@/lib/model/longshore";
import { withFeedTimeout } from "@/lib/timeout";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface WaveReport {
  spectrum: WaveSpectrum;
  longshore: LongshoreEstimate;
}

export interface Conditions {
  fetchedAt: string;
  /** HF radar: measured, fine and patchy. */
  currents: Result<CurrentGrid>;
  /** Ocean model: coarse and unmeasured, but gap-free. */
  oceanModel: Result<OceanModelSeries>;
  waves: Result<WaveReport>;
  tides: Result<TidePredictions>;
  wind: Result<WindForecast>;
  beaches: Result<BeachStatus>;
  river: Result<RiverFlow>;
  outlook: Result<TransportOutlook>;
}

function toResult<T>(settled: PromiseSettledResult<T>): Result<T> {
  if (settled.status === "fulfilled") return { ok: true, data: settled.value };
  const reason = settled.reason;
  const error = reason instanceof Error ? reason.message : String(reason);
  return { ok: false, error };
}

/**
 * The outlook is derived here rather than in the page so that a malformed or
 * stale model run degrades to a single failed card, like every other feed,
 * instead of taking down the page and with it the county beach status.
 */
async function fetchOutlook(signal: AbortSignal): Promise<TransportOutlook> {
  const series = await fetchMopSeries(undefined, signal);
  return buildOutlook(series, new Date().toISOString());
}

async function fetchWaveReport(signal: AbortSignal): Promise<WaveReport> {
  const spectrum = await fetchWaveSpectrum(undefined, signal);
  return { spectrum, longshore: estimateLongshore(spectrum) };
}

/** Fetch every upstream feed. A failing feed yields an error result, not a throw. */
export async function getConditions(): Promise<Conditions> {
  const [currents, oceanModel, waves, tides, wind, beaches, river, outlook] = await Promise.allSettled([
    withFeedTimeout("Surface currents", fetchCurrentGrid),
    withFeedTimeout("Ocean model", fetchOceanModel),
    withFeedTimeout("Offshore waves", fetchWaveReport),
    withFeedTimeout("Tides", fetchTides),
    withFeedTimeout("Wind", fetchWindForecast),
    withFeedTimeout("County beach status", fetchBeachStatus),
    withFeedTimeout("River flow", fetchRiverFlow),
    withFeedTimeout("Nearshore waves", fetchOutlook),
  ]);
  return {
    fetchedAt: new Date().toISOString(),
    currents: toResult(currents),
    oceanModel: toResult(oceanModel),
    waves: toResult(waves),
    tides: toResult(tides),
    wind: toResult(wind),
    beaches: toResult(beaches),
    river: toResult(river),
    outlook: toResult(outlook),
  };
}

/** How long one server instance reuses a set of conditions in which every feed answered. */
const REUSE_MS = 5 * 60 * 1000;
/** A set with a failed feed is kept only this long, so an outage is retried rather than pinned. */
const FAILED_REUSE_MS = 15 * 1000;

function feedsOf(c: Conditions): Result<unknown>[] {
  return [c.currents, c.oceanModel, c.waves, c.tides, c.wind, c.beaches, c.river, c.outlook];
}

/** How long a fetched set may be reused: briefly if any feed failed. */
export function reuseMsFor(conditions: Conditions): number {
  return feedsOf(conditions).every((feed) => feed.ok) ? REUSE_MS : FAILED_REUSE_MS;
}

let recent: { at: number; reuseMs: number; conditions: Promise<Conditions> } | null = null;

/**
 * The conditions for a page render. Scrubbing the time bar renders the page
 * again for every hour, and refetching eight feeds each time would make that
 * crawl, so a set is reused for a few minutes. Past that it is fetched afresh
 * and awaited: a visitor never gets an older set while a new one loads behind.
 */
export function getRecentConditions(): Promise<Conditions> {
  if (recent && Date.now() - recent.at < recent.reuseMs) return recent.conditions;
  const entry = { at: Date.now(), reuseMs: REUSE_MS, conditions: getConditions() };
  recent = entry;
  entry.conditions.then((conditions) => {
    entry.reuseMs = reuseMsFor(conditions);
  });
  return entry.conditions;
}
