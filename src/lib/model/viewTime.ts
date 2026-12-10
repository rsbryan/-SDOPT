import type { Transport } from "@/lib/model/exposure";
import type { OutlookPoint } from "@/lib/model/outlook";

const HOUR_MS = 3600 * 1000;
/** A wave model point further than this from the viewed hour does not describe it. */
const MAX_TRANSPORT_GAP_MS = 3 * HOUR_MS;

export interface ViewTime {
  /** The moment the map and headline describe, ms since the epoch. */
  timeMs: number;
  /** True when that moment is the present and live measurements apply. */
  live: boolean;
}

/**
 * Resolve the `t` query parameter against the hours the ocean model holds. A
 * missing or unreadable value, or one outside the window, means now: a shared
 * link to an hour that has since aged out should still show something true.
 */
export function resolveViewTime(
  param: string | string[] | undefined,
  nowMs: number,
  window: { firstMs: number; lastMs: number } | null,
): ViewTime {
  const requested = typeof param === "string" ? Date.parse(param) : NaN;
  if (!window || !Number.isFinite(requested) || requested < window.firstMs || requested > window.lastMs) {
    return { timeMs: nowMs, live: true };
  }
  const hour = Math.round(requested / HOUR_MS) * HOUR_MS;
  // The hour containing now is the present, whichever way it was asked for.
  return Math.abs(hour - nowMs) <= HOUR_MS / 2 ? { timeMs: nowMs, live: true } : { timeMs: hour, live: false };
}

/** The modelled surfzone transport nearest a time, or null when none is close enough. */
export function transportAt(points: readonly OutlookPoint[], timeMs: number): Transport | null {
  let best: OutlookPoint | null = null;
  let bestGap = Infinity;
  for (const p of points) {
    const gap = Math.abs(Date.parse(p.time) - timeMs);
    if (gap < bestGap) {
      best = p;
      bestGap = gap;
    }
  }
  if (!best || bestGap > MAX_TRANSPORT_GAP_MS) return null;
  return { direction: best.estimate.direction, speedMs: best.estimate.speedMs };
}
