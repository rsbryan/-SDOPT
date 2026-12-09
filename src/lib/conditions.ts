import { fetchBeachStatus, type BeachStatus } from "@/lib/sources/beaches";
import { fetchWaveSpectrum, type WaveSpectrum } from "@/lib/sources/cdip";
import { fetchCurrentGrid, type CurrentGrid } from "@/lib/sources/hfradar";
import { fetchTides, type TidePredictions } from "@/lib/sources/tides";
import { fetchWindForecast, type WindForecast } from "@/lib/sources/wind";
import { fetchRiverFlow, type RiverFlow } from "@/lib/sources/river";
import { fetchOceanModel } from "@/lib/sources/oceanModel";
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
  oceanModel: Result<CurrentGrid>;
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
