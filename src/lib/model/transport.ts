import type { AlongshoreDirection } from "@/lib/model/longshore";

/**
 * Longshore current estimate from a nearshore (10 m) radiation stress.
 *
 * S_xy / (rho g) is conserved from the 10 m site to the breakpoint on a
 * straight beach, so at breaking sin(ab) cos(ab) = S_xy / E_b where
 * E_b = H_rms,b^2 / 8. Speed then follows Komar & Inman (1970):
 * V = 1.17 sqrt(g H_rms,b) sin(ab) cos(ab). Still a heuristic: no beach
 * profile, wind, tide, or bar, but sheltering and refraction are already
 * inside the MOP S_xy.
 */
const G = 9.81;
const KOMAR_INMAN_COEFF = 1.17;
/** Rough shoaling from 10 m to breaking for 8 to 15 s swell. */
const SHOALING_FACTOR = 1.1;
const MAX_SIN_COS = 0.5;
const QUIET_THRESHOLD_MS = 0.05;

export interface TransportEstimate {
  direction: AlongshoreDirection;
  /** Signed speed, m/s. Positive is northward on this west-facing coast. */
  speedMs: number;
  breakerHeightM: number;
  sinCosBreaking: number;
}

export function transportFromSxy(hs: number, sxy: number): TransportEstimate {
  if (!(hs > 0)) {
    return { direction: "none", speedMs: 0, breakerHeightM: 0, sinCosBreaking: 0 };
  }
  const hRmsB = (SHOALING_FACTOR * hs) / Math.SQRT2;
  const eB = (hRmsB * hRmsB) / 8;
  const sinCos = Math.max(-MAX_SIN_COS, Math.min(MAX_SIN_COS, sxy / eB));
  const speed = KOMAR_INMAN_COEFF * Math.sqrt(G * hRmsB) * sinCos;
  let direction: AlongshoreDirection = "none";
  if (speed > QUIET_THRESHOLD_MS) direction = "north";
  else if (speed < -QUIET_THRESHOLD_MS) direction = "south";
  return { direction, speedMs: speed, breakerHeightM: hRmsB * Math.SQRT2, sinCosBreaking: sinCos };
}
