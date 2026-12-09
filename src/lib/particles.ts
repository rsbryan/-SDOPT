import type { CurrentGrid } from "@/lib/sources/hfradar";
import { DEG } from "@/lib/geo/angles";

const METERS_PER_DEG_LAT = 111_320;
/** Tries at finding water for a new particle before leaving it to the next step. */
const SPAWN_ATTEMPTS = 24;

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
 * Index of the south-west corner of every grid square with data at all four
 * corners. Only these can carry a particle.
 */
function sampleableQuadCorners(grid: CurrentGrid): number[] {
  const nx = grid.lons.length;
  const ny = grid.lats.length;
  const has = (k: number) => Number.isFinite(grid.u[k]) && Number.isFinite(grid.v[k]);
  const corners: number[] = [];
  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const k = iy * nx + ix;
      if (has(k) && has(k + 1) && has(k + nx) && has(k + nx + 1)) corners.push(k);
    }
  }
  return corners;
}

/** Number of grid squares that can carry a particle: the usable area of the field. */
export function sampleableQuads(grid: CurrentGrid): number {
  return sampleableQuadCorners(grid).length;
}

export interface SpawnBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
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
  /** Where particles may be. A field can hold values past the shoreline; this keeps particles off the land. */
  isWater?: (lon: number, lat: number) => boolean;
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
  private readonly quads: number[];
  private spawnQuads: number[];
  private readonly maxAgeSeconds: number;
  private readonly fadeSeconds: number;
  private readonly trailIntervalSeconds: number;
  private sinceTrailSeconds = 0;
  private readonly random: () => number;
  private readonly isWater: ((lon: number, lat: number) => boolean) | null;

  constructor(private readonly grid: CurrentGrid, opts: ParticleSystemOptions) {
    this.count = opts.count;
    this.maxAgeSeconds = opts.maxAgeSeconds;
    this.fadeSeconds = Math.min(opts.fadeSeconds ?? 0, opts.maxAgeSeconds / 2);
    this.trailLength = opts.trailLength ?? 0;
    this.trailIntervalSeconds = opts.trailIntervalSeconds ?? 0;
    this.random = opts.random ?? Math.random;
    this.isWater = opts.isWater ?? null;
    this.lon = new Float64Array(opts.count);
    this.lat = new Float64Array(opts.count);
    this.speed = new Float64Array(opts.count);
    this.alpha = new Float32Array(opts.count);
    this.trailLon = new Float64Array(opts.count * this.trailLength);
    this.trailLat = new Float64Array(opts.count * this.trailLength);
    this.trailCount = new Uint16Array(opts.count);
    this.age = new Float64Array(opts.count);
    this.quads = sampleableQuadCorners(grid);
    if (this.quads.length === 0) throw new Error("Current grid has no valid cells");
    this.spawnQuads = this.quads;
    for (let i = 0; i < opts.count; i++) this.respawn(i, true);
  }

  private respawn(i: number, randomAge: boolean): void {
    const { lats, lons } = this.grid;
    for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
      const k = this.spawnQuads[Math.floor(this.random() * this.spawnQuads.length)];
      const iy = Math.floor(k / lons.length);
      const ix = k % lons.length;
      this.lon[i] = lons[ix] + this.random() * (lons[ix + 1] - lons[ix]);
      this.lat[i] = lats[iy] + this.random() * (lats[iy + 1] - lats[iy]);
      if (!this.isWater || this.isWater(this.lon[i], this.lat[i])) break;
    }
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

  /**
   * Respawn only inside these bounds from now on, so the particles stay where
   * the viewer is looking however far they zoom in. Bounds that miss the field
   * entirely leave spawning over the whole of it.
   */
  setSpawnBounds(b: SpawnBounds): void {
    const { lats, lons } = this.grid;
    const inside = this.quads.filter((k) => {
      const iy = Math.floor(k / lons.length);
      const ix = k % lons.length;
      return lons[ix + 1] >= b.minLon && lons[ix] <= b.maxLon && lats[iy + 1] >= b.minLat && lats[iy] <= b.maxLat;
    });
    this.spawnQuads = inside.length > 0 ? inside : this.quads;
  }

  /**
   * Advance every particle by dtSeconds. Ages, fades and trails run on that
   * clock; the water moves timeScale times faster, which is how an animation
   * shows hours of drift in seconds.
   */
  step(dtSeconds: number, timeScale = 1): void {
    this.sinceTrailSeconds += dtSeconds;
    const record = this.trailLength > 0 && this.sinceTrailSeconds >= this.trailIntervalSeconds;
    if (record) this.sinceTrailSeconds = 0;
    const fadeOutStart = this.maxAgeSeconds - this.fadeSeconds;
    for (let i = 0; i < this.count; i++) {
      if (this.age[i] >= this.maxAgeSeconds) {
        this.respawn(i, false);
        continue;
      }
      const afloat = !this.isWater || this.isWater(this.lon[i], this.lat[i]);
      const vel = afloat ? sampleField(this.grid, this.lon[i], this.lat[i]) : null;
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
        // Ran ashore or off the edge of the coverage. Hold still and fade out
        // rather than vanish, which reads as flicker along the boundary.
        this.age[i] = Math.max(this.age[i], fadeOutStart);
      } else {
        const mPerDegLon = METERS_PER_DEG_LAT * Math.cos(this.lat[i] * DEG);
        this.lon[i] += (vel.u * dtSeconds * timeScale) / mPerDegLon;
        this.lat[i] += (vel.v * dtSeconds * timeScale) / METERS_PER_DEG_LAT;
        this.speed[i] = Math.hypot(vel.u, vel.v);
      }
      this.age[i] += dtSeconds;
      this.alpha[i] = this.fade(this.age[i]);
    }
    if (record) this.trailHead = (this.trailHead + 1) % this.trailLength;
  }
}
