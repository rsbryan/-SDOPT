import { COAST_LENGTH_KM } from "@/lib/geo/coast";
import { DRIFT_HOURS, type Transport } from "@/lib/model/exposure";

const SECONDS_PER_HOUR = 3600;
const M_PER_KM = 1000;
/** A parcel lives for the drift horizon, so the cloud ends where the drift band does. */
export const PLUME_LIFETIME_SECONDS = DRIFT_HOURS * SECONDS_PER_HOUR;
/**
 * Alongshore spread a parcel picks up over its lifetime, km (one standard
 * deviation). It keeps a slack surfzone visibly pooled around the source and
 * stops a moving one from marching in ranks.
 */
const ALONG_SPREAD_KM = 0.8;
/** Parcels enter the water in a band this wide beside the shore, km. */
const OFFSHORE_MIN_KM = 0.12;
const OFFSHORE_MAX_KM = 0.75;
/** Each parcel moves at its own fraction of the modelled speed, so the front is ragged. */
const SPEED_FACTOR_MIN = 0.55;
const SPEED_FACTOR_MAX = 1;
/** Fraction of the lifetime spent fading in. */
const FADE_IN_FRACTION = 0.06;
/** Standard deviation of a uniform draw on [-0.5, 0.5], used to scale one to unit variance. */
const UNIFORM_SD = Math.sqrt(1 / 12);

export interface PlumeOptions {
  perSource: number;
  random?: () => number;
}

/**
 * Parcels of water released at each shoreline source and carried along the
 * beach at the modelled transport speed. It animates the same heuristic as the
 * drift band, the distance surfzone water covers in the drift horizon, and is
 * not a dispersion model: there is no concentration, mixing or decay in it.
 */
export class PlumeSystem {
  readonly count: number;
  /** Distance along the coast from its southern end, km. */
  readonly alongKm: Float64Array;
  /** Distance seaward of the shoreline, km. */
  readonly offshoreKm: Float64Array;
  /** Opacity, 0 to 1: full just after release, gone at the drift horizon. */
  readonly alpha: Float32Array;
  private readonly age: Float64Array;
  private readonly speedFactor: Float64Array;
  private readonly sourceKm: Float64Array;
  private readonly random: () => number;

  constructor(
    sources: readonly { alongKm: number }[],
    private readonly transport: Transport,
    opts: PlumeOptions,
  ) {
    this.count = sources.length * opts.perSource;
    this.random = opts.random ?? Math.random;
    this.alongKm = new Float64Array(this.count);
    this.offshoreKm = new Float64Array(this.count);
    this.alpha = new Float32Array(this.count);
    this.age = new Float64Array(this.count);
    this.speedFactor = new Float64Array(this.count);
    this.sourceKm = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.sourceKm[i] = sources[Math.floor(i / opts.perSource)].alongKm;
      this.release(i);
      // Start mid-flight, at the place a parcel of that age would have reached.
      const age = this.random() * PLUME_LIFETIME_SECONDS;
      this.advance(i, age);
    }
  }

  private release(i: number): void {
    this.alongKm[i] = this.sourceKm[i];
    // Squaring the draw crowds parcels toward the beach, where the surfzone is.
    const r = this.random();
    this.offshoreKm[i] = OFFSHORE_MIN_KM + r * r * (OFFSHORE_MAX_KM - OFFSHORE_MIN_KM);
    this.speedFactor[i] = SPEED_FACTOR_MIN + this.random() * (SPEED_FACTOR_MAX - SPEED_FACTOR_MIN);
    this.age[i] = 0;
    this.alpha[i] = 0;
  }

  private advance(i: number, dtSeconds: number): void {
    const driftKm = (this.transport.speedMs * this.speedFactor[i] * dtSeconds) / M_PER_KM;
    const kick = ((this.random() - 0.5) / UNIFORM_SD) * ALONG_SPREAD_KM * Math.sqrt(dtSeconds / PLUME_LIFETIME_SECONDS);
    this.alongKm[i] += driftKm + kick;
    this.age[i] += dtSeconds;
    const life = this.age[i] / PLUME_LIFETIME_SECONDS;
    this.alpha[i] = Math.max(0, Math.min(1, life / FADE_IN_FRACTION) * (1 - life));
  }

  /** Advance every parcel by dtSeconds of simulated time. */
  step(dtSeconds: number): void {
    for (let i = 0; i < this.count; i++) {
      this.advance(i, dtSeconds);
      const offCoast = this.alongKm[i] < 0 || this.alongKm[i] > COAST_LENGTH_KM;
      if (this.age[i] >= PLUME_LIFETIME_SECONDS || offCoast) this.release(i);
    }
  }
}
