import type { AlongshoreDirection } from "@/lib/model/longshore";
import type { OutlookPoint } from "@/lib/model/outlook";
import { exposureAt, type ExposureKind } from "@/lib/model/exposure";

/** Forecast points are three-hourly; the last run ends one step after its last point. */
const STEP_MS = 3 * 3600 * 1000;
/**
 * Near the quiet threshold the direction flickers for a step or two. Runs
 * shorter than this fold into their neighbour so a summary reads as the
 * trend, not the noise. The bar chart still shows every point.
 */
export const MIN_RUN_HOURS = 6;
const HOUR_MS = 3600 * 1000;

export interface Run<K> {
  value: K;
  start: string;
  end: string;
}

function runsOf<K>(points: readonly OutlookPoint[], key: (p: OutlookPoint) => K): Run<K>[] {
  const runs: Run<K>[] = [];
  for (const p of points) {
    const value = key(p);
    const last = runs[runs.length - 1];
    if (last && last.value === value) continue;
    if (last) last.end = p.time;
    runs.push({ value, start: p.time, end: p.time });
  }
  const last = runs[runs.length - 1];
  if (last) last.end = new Date(new Date(points[points.length - 1].time).getTime() + STEP_MS).toISOString();
  return runs;
}

function duration(r: Run<unknown>): number {
  return new Date(r.end).getTime() - new Date(r.start).getTime();
}

/** Fold every run shorter than the minimum into a neighbour, then re-merge equal neighbours. */
export function smoothRuns<K>(runs: readonly Run<K>[], minHours: number = MIN_RUN_HOURS): Run<K>[] {
  const out = runs.map((r) => ({ ...r }));
  const minMs = minHours * HOUR_MS;
  for (;;) {
    if (out.length < 2) return out;
    let shortest = -1;
    for (let i = 0; i < out.length; i++) {
      if (duration(out[i]) < minMs && (shortest < 0 || duration(out[i]) < duration(out[shortest]))) shortest = i;
    }
    if (shortest < 0) return out;
    const prev = out[shortest - 1];
    const next = out[shortest + 1];
    // Absorb into the longer neighbour; the run keeps that neighbour's value.
    if (prev && (!next || duration(prev) >= duration(next))) prev.end = out[shortest].end;
    else next.start = out[shortest].start;
    out.splice(shortest, 1);
    for (let i = out.length - 1; i > 0; i--) {
      if (out[i].value === out[i - 1].value) {
        out[i - 1].end = out[i].end;
        out.splice(i, 1);
      }
    }
  }
}

/** Stretches of the forecast with the same transport direction, smoothed. */
export function directionRuns(points: readonly OutlookPoint[], minHours: number = MIN_RUN_HOURS): Run<AlongshoreDirection>[] {
  return smoothRuns(runsOf(points, (p) => p.estimate.direction), minHours);
}

/** How a beach's exposure changes across the forecast window, smoothed. */
export function exposureRuns(
  alongKm: number | null,
  points: readonly OutlookPoint[],
  minHours: number = MIN_RUN_HOURS,
): Run<ExposureKind>[] {
  return smoothRuns(runsOf(points, (p) => exposureAt(alongKm, p.estimate).kind), minHours);
}
