import type { Conditions } from "@/lib/conditions";
import type { Transport } from "@/lib/model/exposure";

export interface CurrentTransport extends Transport {
  /** Nearshore MOP model when available, else the deep-water buoy estimate. */
  basis: "nearshore" | "buoy";
  time: string;
}

/** The transport estimate the page leads with, preferring the nearshore model. */
export function currentTransport(c: Conditions): CurrentTransport | null {
  if (c.outlook.ok) {
    const { now } = c.outlook.data;
    return { direction: now.estimate.direction, speedMs: now.estimate.speedMs, basis: "nearshore", time: now.time };
  }
  if (c.waves.ok) {
    const { spectrum, longshore } = c.waves.data;
    return { direction: longshore.direction, speedMs: longshore.speedMs, basis: "buoy", time: spectrum.time };
  }
  return null;
}
