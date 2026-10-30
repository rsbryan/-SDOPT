import type { CurrentGrid } from "@/lib/sources/hfradar";
import { DEG } from "@/lib/geo/angles";

const METERS_PER_DEG_LAT = 111_320;

export interface Velocity {
  u: number;
  v: number;
}

/**
 * Bilinear sample of the current grid at a lon/lat. Returns null outside the
 * grid or where any of the four surrounding cells lacks data.
 */
export function sampleField(grid: CurrentGrid, lon: number, lat: number): Velocity | null {
  const { lats, lons, u, v } = grid;
  const nx = lons.length;
  const ny = lats.length;
  if (nx < 2 || ny < 2) return null;
  const dx = (lons[nx - 1] - lons[0]) / (nx - 1);
  const dy = (lats[ny - 1] - lats[0]) / (ny - 1);
  const fx = (lon - lons[0]) / dx;
  const fy = (lat - lats[0]) / dy;
  if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return null;
  const ix = Math.min(Math.floor(fx), nx - 2);
  const iy = Math.min(Math.floor(fy), ny - 2);
  const tx = fx - ix;
  const ty = fy - iy;
  const k00 = iy * nx + ix;
  const k10 = k00 + 1;
  const k01 = k00 + nx;
  const k11 = k01 + 1;
  const corners = [k00, k10, k01, k11];
  if (corners.some((k) => !Number.isFinite(u[k]) || !Number.isFinite(v[k]))) return null;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  return {
    u: u[k00]! * w00 + u[k10]! * w10 + u[k01]! * w01 + u[k11]! * w11,
    v: v[k00]! * w00 + v[k10]! * w10 + v[k01]! * w01 + v[k11]! * w11,
  };
}

export interface ParticleSystemOptions {
  count: number;
  /**
   * Lifetime in simulated seconds before a particle is respawned elsewhere.
   *
   * Kept short on purpose. The field is a single hourly snapshot, so a
   * long-lived particle traces out a whole streamline of a frozen flow and the
   * cloud collects in convergence zones, leaving voids that look like missing
   * data. Frequent respawning keeps the coverage even and shows local flow
   * direction rather than an entire trajectory.
   */
  maxAgeSeconds: number;
  random?: () => number;
}

/**
 * Advects massless particles through a static current grid. Positions are in
 * degrees; velocities in m/s are converted with a local metres-per-degree.
 */
export class ParticleSystem {
  readonly count: number;
  readonly lon: Float64Array;
  readonly lat: Float64Array;
  readonly prevLon: Float64Array;
  readonly prevLat: Float64Array;
  readonly speed: Float64Array;
  private readonly age: Float64Array;
  private readonly validCells: number[];
  private readonly maxAgeSeconds: number;
  private readonly random: () => number;

  constructor(private readonly grid: CurrentGrid, opts: ParticleSystemOptions) {
    this.count = opts.count;
    this.maxAgeSeconds = opts.maxAgeSeconds;
    this.random = opts.random ?? Math.random;
    this.lon = new Float64Array(opts.count);
    this.lat = new Float64Array(opts.count);
    this.prevLon = new Float64Array(opts.count);
    this.prevLat = new Float64Array(opts.count);
    this.speed = new Float64Array(opts.count);
    this.age = new Float64Array(opts.count);
    this.validCells = [];
    for (let k = 0; k < grid.u.length; k++) {
      if (Number.isFinite(grid.u[k]) && Number.isFinite(grid.v[k])) this.validCells.push(k);
    }
    if (this.validCells.length === 0) throw new Error("Current grid has no valid cells");
    for (let i = 0; i < opts.count; i++) this.respawn(i, true);
  }

  private respawn(i: number, randomAge: boolean): void {
    const { lats, lons } = this.grid;
    const k = this.validCells[Math.floor(this.random() * this.validCells.length)];
    const iy = Math.floor(k / lons.length);
    const ix = k % lons.length;
    const dx = lons.length > 1 ? lons[1] - lons[0] : 0;
    const dy = lats.length > 1 ? lats[1] - lats[0] : 0;
    this.lon[i] = lons[ix] + (this.random() - 0.5) * dx;
    this.lat[i] = lats[iy] + (this.random() - 0.5) * dy;
    this.prevLon[i] = this.lon[i];
    this.prevLat[i] = this.lat[i];
    this.speed[i] = 0;
    // Stagger initial ages so the whole cloud does not respawn in lockstep.
    this.age[i] = randomAge ? this.random() * this.maxAgeSeconds : 0;
  }

  /** Advance every particle by dtSeconds of simulated time. */
  step(dtSeconds: number): void {
    for (let i = 0; i < this.count; i++) {
      const vel = sampleField(this.grid, this.lon[i], this.lat[i]);
      if (vel === null || this.age[i] >= this.maxAgeSeconds) {
        this.respawn(i, false);
        continue;
      }
      this.prevLon[i] = this.lon[i];
      this.prevLat[i] = this.lat[i];
      const mPerDegLon = METERS_PER_DEG_LAT * Math.cos(this.lat[i] * DEG);
      this.lon[i] += (vel.u * dtSeconds) / mPerDegLon;
      this.lat[i] += (vel.v * dtSeconds) / METERS_PER_DEG_LAT;
      this.speed[i] = Math.hypot(vel.u, vel.v);
      this.age[i] += dtSeconds;
    }
  }
}
