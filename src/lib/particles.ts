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

/**
 * Number of grid squares with data at all four corners. Only these can carry a
 * particle, so the count is the usable area of an hour's radar coverage.
 */
export function sampleableQuads(grid: CurrentGrid): number {
  const nx = grid.lons.length;
  const ny = grid.lats.length;
  const has = (k: number) => Number.isFinite(grid.u[k]) && Number.isFinite(grid.v[k]);
  let quads = 0;
  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const k = iy * nx + ix;
      if (has(k) && has(k + 1) && has(k + nx) && has(k + nx + 1)) quads++;
    }
  }
  return quads;
}

export interface ParticleSystemOptions {
  count: number;
  /**
   * Lifetime in simulated seconds before a particle is respawned elsewhere.
   *
   * The field is a single hourly snapshot, so a particle that lives too long
   * traces a whole streamline of a frozen flow and the cloud collects in
   * convergence zones, leaving voids that look like missing data. One that
   * lives too briefly never draws a readable trail. Respawning every few
   * seconds of animation keeps coverage even and the motion legible.
   */
  maxAgeSeconds: number;
  /** Simulated seconds over which a particle fades in after spawning and out before it dies. */
  fadeSeconds?: number;
  /** Past positions kept per particle for drawing a trail. Zero keeps none. */
  trailLength?: number;
  /** Simulated seconds between recorded trail positions. */
  trailIntervalSeconds?: number;
  random?: () => number;
}

/**
 * Advects massless particles through a static current grid. Positions are in
 * degrees; velocities in m/s are converted with a local metres-per-degree.
 *
 * Trails are ring buffers that share one write index, because every particle
 * records on the same cadence. `trailCount[i]` says how many of particle i's
 * slots are valid; the newest is at `trailHead - 1`, older ones before it.
 */
export class ParticleSystem {
  readonly count: number;
  readonly lon: Float64Array;
  readonly lat: Float64Array;
  readonly speed: Float64Array;
  /** Opacity from the fade in and out, 0 to 1. */
  readonly alpha: Float32Array;
  readonly trailLength: number;
  readonly trailLon: Float64Array;
  readonly trailLat: Float64Array;
  readonly trailCount: Uint16Array;
  trailHead = 0;
  private readonly age: Float64Array;
  private readonly validCells: number[];
  private readonly maxAgeSeconds: number;
  private readonly fadeSeconds: number;
  private readonly trailIntervalSeconds: number;
  private sinceTrailSeconds = 0;
  private readonly random: () => number;

  constructor(private readonly grid: CurrentGrid, opts: ParticleSystemOptions) {
    this.count = opts.count;
    this.maxAgeSeconds = opts.maxAgeSeconds;
    this.fadeSeconds = Math.min(opts.fadeSeconds ?? 0, opts.maxAgeSeconds / 2);
    this.trailLength = opts.trailLength ?? 0;
    this.trailIntervalSeconds = opts.trailIntervalSeconds ?? 0;
    this.random = opts.random ?? Math.random;
    this.lon = new Float64Array(opts.count);
    this.lat = new Float64Array(opts.count);
    this.speed = new Float64Array(opts.count);
    this.alpha = new Float32Array(opts.count);
    this.trailLon = new Float64Array(opts.count * this.trailLength);
    this.trailLat = new Float64Array(opts.count * this.trailLength);
    this.trailCount = new Uint16Array(opts.count);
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
    this.speed[i] = 0;
    this.alpha[i] = 0;
    this.trailCount[i] = 0;
    // Stagger initial ages so the whole cloud does not respawn in lockstep.
    this.age[i] = randomAge ? this.random() * this.maxAgeSeconds : 0;
  }

  private fade(age: number): number {
    if (this.fadeSeconds === 0) return 1;
    return Math.max(0, Math.min(1, age / this.fadeSeconds, (this.maxAgeSeconds - age) / this.fadeSeconds));
  }

  /** Advance every particle by dtSeconds of simulated time. */
  step(dtSeconds: number): void {
    this.sinceTrailSeconds += dtSeconds;
    const record = this.trailLength > 0 && this.sinceTrailSeconds >= this.trailIntervalSeconds;
    if (record) this.sinceTrailSeconds = 0;
    const fadeOutStart = this.maxAgeSeconds - this.fadeSeconds;
    for (let i = 0; i < this.count; i++) {
      if (this.age[i] >= this.maxAgeSeconds) {
        this.respawn(i, false);
        continue;
      }
      const vel = sampleField(this.grid, this.lon[i], this.lat[i]);
      if (vel === null && this.speed[i] === 0) {
        // It never moved, so nothing is drawn and nothing needs fading out.
        this.respawn(i, false);
        continue;
      }
      if (record) {
        const slot = i * this.trailLength + this.trailHead;
        this.trailLon[slot] = this.lon[i];
        this.trailLat[slot] = this.lat[i];
        if (this.trailCount[i] < this.trailLength) this.trailCount[i]++;
      }
      if (vel === null) {
        // Ran off the edge of the radar coverage. Hold still and fade out
        // rather than vanish, which reads as flicker along the boundary.
        this.age[i] = Math.max(this.age[i], fadeOutStart);
      } else {
        const mPerDegLon = METERS_PER_DEG_LAT * Math.cos(this.lat[i] * DEG);
        this.lon[i] += (vel.u * dtSeconds) / mPerDegLon;
        this.lat[i] += (vel.v * dtSeconds) / METERS_PER_DEG_LAT;
        this.speed[i] = Math.hypot(vel.u, vel.v);
      }
      this.age[i] += dtSeconds;
      this.alpha[i] = this.fade(this.age[i]);
    }
    if (record) this.trailHead = (this.trailHead + 1) % this.trailLength;
  }
}
