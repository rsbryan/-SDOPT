import { SHORE_NORMAL_DEG } from "@/lib/config";
import { DEG, wrap180 } from "@/lib/geo/angles";
import type { WaveSpectrum } from "@/lib/sources/cdip";

/**
 * Heuristic longshore transport estimate (rung 1 of the model ladder).
 *
 * Physics: the alongshore radiation stress S_xy = sum over bands of
 * rho g E df n sin(a) cos(a) is conserved from deep water to breaking on a
 * straight coast (Longuet-Higgins 1970), so its deep-water value is the
 * forcing for the surfzone longshore current. Velocity is then estimated
 * with the Komar & Inman (1970) empirical relation V = 1.17 sqrt(g Hb)
 * sin(ab) cos(ab), using a Komar & Gaughan (1972) breaker height and
 * Snell's-law refraction of an energy-equivalent deep-water angle.
 *
 * This is NOT a surfzone model: no beach profile, wind, tide, or bar.
 * Label it as a heuristic in any UI.
 */

const G = 9.81;
const DEEP_WATER_N = 0.5;
const BREAKER_INDEX = 0.78;
const KOMAR_INMAN_COEFF = 1.17;
const KOMAR_GAUGHAN_COEFF = 0.39;

export type AlongshoreDirection = "north" | "south" | "none";

export interface LongshoreEstimate {
  direction: AlongshoreDirection;
  /** Estimated mid-surfzone longshore speed, m/s (signed: + north, - south). */
  speedMs: number;
  /** Deep-water S_xy proxy, m^2 (signed: + drives northward flow). */
  sxyNorth: number;
  /** Fraction of onshore-directed wave energy, 0..1. */
  onshoreEnergyFraction: number;
  /** Energy-equivalent deep-water angle from shore normal, degrees (+ from the south side). */
  alphaEquivalentDeg: number;
  /** Refracted breaking angle, degrees. */
  alphaBreakingDeg: number;
  /** Estimated breaker height, m. */
  breakerHeightM: number;
  shoreNormalDeg: number;
}

const NORTH_THRESHOLD_MS = 0.05;

/**
 * Angle of wave approach relative to shore normal, in degrees.
 * Positive means the waves come from the "south side" of the normal
 * (for a WSW-facing beach) and push water northward.
 */
export function approachAngleDeg(fromDirDeg: number, shoreNormalDeg: number): number {
  return -wrap180(fromDirDeg - shoreNormalDeg);
}

export function estimateLongshore(
  spectrum: WaveSpectrum,
  shoreNormalDeg: number = SHORE_NORMAL_DEG,
): LongshoreEstimate {
  let m0Onshore = 0;
  let m0Total = 0;
  let sxy = 0;

  for (const b of spectrum.bands) {
    const eDf = b.energy * b.bandwidth;
    m0Total += eDf;
    const alpha = approachAngleDeg(b.meanDir, shoreNormalDeg);
    if (Math.abs(alpha) >= 90) continue;
    m0Onshore += eDf;
    const a = alpha * DEG;
    sxy += eDf * DEEP_WATER_N * Math.sin(a) * Math.cos(a);
  }

  if (m0Onshore <= 0) {
    return {
      direction: "none",
      speedMs: 0,
      sxyNorth: 0,
      onshoreEnergyFraction: 0,
      alphaEquivalentDeg: 0,
      alphaBreakingDeg: 0,
      breakerHeightM: 0,
      shoreNormalDeg,
    };
  }

  // sin(a) cos(a) = 0.5 sin(2a); the energy-weighted mean of that defines an
  // equivalent single approach angle.
  const meanSinCos = sxy / (DEEP_WATER_N * m0Onshore);
  const alphaEq = 0.5 * Math.asin(Math.max(-1, Math.min(1, 2 * meanSinCos)));

  const hsOnshore = 4 * Math.sqrt(m0Onshore);
  const hrms0 = hsOnshore / Math.SQRT2;
  const tp = spectrum.tp;
  const hb =
    KOMAR_GAUGHAN_COEFF * Math.pow(G, 1 / 5) * Math.pow(tp * hrms0 * hrms0, 2 / 5);
  const depthB = hb / BREAKER_INDEX;
  const cB = Math.sqrt(G * depthB);
  const c0 = (G * tp) / (2 * Math.PI);
  const sinAb = Math.max(-1, Math.min(1, Math.sin(alphaEq) * (cB / c0)));
  const alphaB = Math.asin(sinAb);

  const speed = KOMAR_INMAN_COEFF * Math.sqrt(G * hb) * Math.sin(alphaB) * Math.cos(alphaB);

  let direction: AlongshoreDirection = "none";
  if (speed > NORTH_THRESHOLD_MS) direction = "north";
  else if (speed < -NORTH_THRESHOLD_MS) direction = "south";

  return {
    direction,
    speedMs: speed,
    sxyNorth: sxy,
    onshoreEnergyFraction: m0Onshore / m0Total,
    alphaEquivalentDeg: alphaEq / DEG,
    alphaBreakingDeg: alphaB / DEG,
    breakerHeightM: hb,
    shoreNormalDeg,
  };
}
