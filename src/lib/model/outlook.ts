import type { MopRecord, MopSeries } from "@/lib/sources/mop";
import { transportFromSxy, type TransportEstimate } from "@/lib/model/transport";

const OUTLOOK_DAYS = 5;
const HOUR_MS = 3600 * 1000;

export interface OutlookPoint {
  time: string;
  estimate: TransportEstimate;
  hs: number;
  tp: number;
  dp: number;
}

export interface TransportOutlook {
  /** Latest good nowcast hour. */
  now: OutlookPoint;
  /** 3-hourly forecast points from now through the outlook window. */
  points: OutlookPoint[];
  siteName: string;
  shoreNormalDeg: number;
}

function toPoint(r: MopRecord): OutlookPoint {
  return { time: r.time, estimate: transportFromSxy(r.hs, r.sxy), hs: r.hs, tp: r.tp, dp: r.dp };
}

export function buildOutlook(series: MopSeries, nowIso: string): TransportOutlook {
  const nowMs = new Date(nowIso).getTime();
  const good = series.nowcast.filter((r) => r.good && new Date(r.time).getTime() <= nowMs + HOUR_MS);
  const latest = good[good.length - 1];
  if (!latest) throw new Error("MOP nowcast has no usable hours");
  const endMs = nowMs + OUTLOOK_DAYS * 24 * HOUR_MS;
  const points = series.forecast
    .filter((r) => r.good)
    .filter((r) => {
      const t = new Date(r.time).getTime();
      return t >= nowMs - 3 * HOUR_MS && t <= endMs;
    })
    .map(toPoint);
  return {
    now: toPoint(latest),
    points,
    siteName: series.site.name,
    shoreNormalDeg: series.site.shoreNormalDeg,
  };
}
