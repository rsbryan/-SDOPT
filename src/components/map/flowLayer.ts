import type { Map as MlMap } from "maplibre-gl";
import { SPEED_RAMP } from "@/components/status";
import { MAP_BOUNDS } from "@/lib/config";
import { DEG } from "@/lib/geo/angles";
import { pointOffshore } from "@/lib/geo/coast";
import { SHORE_SOURCES, type Transport } from "@/lib/model/exposure";
import { isOpenOcean } from "@/lib/model/field";
import { ParticleSystem, sampleableQuads } from "@/lib/particles";
import { PlumeSystem } from "@/lib/plume";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/** Ignore long gaps, so a backgrounded tab does not teleport every particle. */
const MAX_FRAME_SECONDS = 0.05;
const KM_PER_DEG_LAT = 110.574;
const M_PER_KM = 1000;

/**
 * The currents are sped up until water at the reference speed crosses this
 * many pixels a second, at any zoom. Zooming in therefore shows finer
 * structure at the same calm pace instead of a blur.
 */
const REFERENCE_SPEED_MS = 0.2;
const REFERENCE_PX_PER_SECOND = 34;
/** One particle per this many square pixels of map. */
const PX2_PER_PARTICLE = 260;
const MIN_CURRENT_COUNT = 600;
const MAX_CURRENT_COUNT = 4500;
/**
 * Particles per square km of field with data. A sparse radar-only field gets
 * few particles instead of every one of them packed into its few squares.
 */
const PARTICLES_PER_KM2 = 0.6;
const CURRENT_LIFE_SECONDS = 6;
const CURRENT_FADE_SECONDS = 1.1;
const TRAIL_POINTS = 18;
const TRAIL_SECONDS = 1.3;
/** Opacity is quantised so each level and colour is stroked as one path. */
const ALPHA_LEVELS = 3;
/**
 * A trail is drawn three times over ever shorter stretches behind the head, so
 * it brightens and thickens toward the front without a gradient per particle.
 */
const TRAIL_PASSES = [
  { fraction: 1, alpha: 0.2, width: 1 },
  { fraction: 0.5, alpha: 0.34, width: 1.25 },
  { fraction: 0.18, alpha: 0.6, width: 1.7 },
] as const;
const CULL_MARGIN_PX = 40;

/** Simulated ocean time per second of animation for the plume: its 12 hour drift plays out in about 7 seconds. */
const PLUME_SIM_SECONDS_PER_SECOND = 6000;
const PLUME_PER_SOURCE = 90;
const PLUME_RGB = "214, 152, 84";
/**
 * Each parcel is drawn as a streak covering the water it crossed in this much
 * simulated time, so a still surfzone collapses to specks.
 */
const PLUME_TAIL_SECONDS = 0.45 * PLUME_SIM_SECONDS_PER_SECOND;
const PLUME_PASSES = [
  { fraction: 1, alpha: 0.3, width: 1.4 },
  { fraction: 0.45, alpha: 0.6, width: 1.9 },
] as const;

/** Steps run before the single still frame shown when motion is reduced. */
const STILL_FRAME_STEPS = TRAIL_POINTS * 2;

const STILL: Transport = { direction: "none", speedMs: 0 };

export interface FlowInput {
  grid: CurrentGrid | null;
  transport: Transport | null;
}

function mercatorY(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2));
}

/**
 * Screen x is linear in longitude and screen y in Mercator y while the map is
 * unrotated and unpitched, which CurrentsMap enforces. Fitting that line to two
 * projected corners replaces tens of thousands of map.project calls a frame.
 */
function fitProjection(map: MlMap) {
  const [sw, ne] = MAP_BOUNDS;
  const a = map.project(sw);
  const b = map.project(ne);
  const ax = (b.x - a.x) / (ne[0] - sw[0]);
  const ay = (b.y - a.y) / (mercatorY(ne[1]) - mercatorY(sw[1]));
  return {
    x: (lon: number) => a.x + (lon - sw[0]) * ax,
    y: (lat: number) => a.y + (mercatorY(lat) - mercatorY(sw[1])) * ay,
    pxPerKm: Math.abs((b.y - a.y) / ((ne[1] - sw[1]) * KM_PER_DEG_LAT)),
  };
}

type Projection = ReturnType<typeof fitProjection>;

function createCurrents(grid: CurrentGrid | null, width: number, height: number): ParticleSystem | null {
  if (!grid) return null;
  const forScreen = Math.max(MIN_CURRENT_COUNT, Math.min(MAX_CURRENT_COUNT, (width * height) / PX2_PER_PARTICLE));
  const forField = sampleableQuads(grid) * grid.resolutionKm ** 2 * PARTICLES_PER_KM2;
  const count = Math.round(Math.min(forScreen, forField));
  if (count === 0) return null;
  return new ParticleSystem(grid, {
    count,
    maxAgeSeconds: CURRENT_LIFE_SECONDS,
    fadeSeconds: CURRENT_FADE_SECONDS,
    trailLength: TRAIL_POINTS,
    trailIntervalSeconds: TRAIL_SECONDS / TRAIL_POINTS,
    isWater: isOpenOcean,
  });
}

function speedBand(speedMs: number): number {
  let band = 0;
  while (band < SPEED_RAMP.length - 1 && speedMs >= SPEED_RAMP[band + 1].fromMs) band++;
  return band;
}

/** Draws the currents as fading trails coloured by speed. Screen coordinates are scratch space reused every frame. */
class CurrentsRenderer {
  private readonly stride = TRAIL_POINTS + 1;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly points: Uint8Array;
  /** Colour band and opacity level packed into one bucket id; zero means not drawn. */
  private readonly bucket: Uint8Array;

  constructor(private readonly system: ParticleSystem) {
    this.xs = new Float32Array(system.count * this.stride);
    this.ys = new Float32Array(system.count * this.stride);
    this.points = new Uint8Array(system.count);
    this.bucket = new Uint8Array(system.count);
  }

  private project(p: Projection, width: number, height: number): void {
    const s = this.system;
    const L = s.trailLength;
    for (let i = 0; i < s.count; i++) {
      const base = i * this.stride;
      const x = p.x(s.lon[i]);
      const y = p.y(s.lat[i]);
      const offscreen = x < -CULL_MARGIN_PX || y < -CULL_MARGIN_PX || x > width + CULL_MARGIN_PX || y > height + CULL_MARGIN_PX;
      const n = s.trailCount[i];
      const level = Math.ceil(s.alpha[i] * ALPHA_LEVELS);
      if (offscreen || n === 0 || level === 0) {
        this.bucket[i] = 0;
        continue;
      }
      this.bucket[i] = speedBand(s.speed[i]) * ALPHA_LEVELS + level;
      this.points[i] = n + 1;
      this.xs[base] = x;
      this.ys[base] = y;
      for (let j = 0; j < n; j++) {
        const slot = i * L + ((s.trailHead - 1 - j + L) % L);
        this.xs[base + j + 1] = p.x(s.trailLon[slot]);
        this.ys[base + j + 1] = p.y(s.trailLat[slot]);
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, p: Projection, width: number, height: number): void {
    this.project(p, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const pass of TRAIL_PASSES) {
      const reach = Math.max(2, Math.ceil(this.stride * pass.fraction));
      ctx.lineWidth = pass.width;
      for (let band = 0; band < SPEED_RAMP.length; band++) {
        for (let level = 1; level <= ALPHA_LEVELS; level++) {
          const bucket = band * ALPHA_LEVELS + level;
          ctx.strokeStyle = `rgba(${SPEED_RAMP[band].rgb}, ${(pass.alpha * level) / ALPHA_LEVELS})`;
          ctx.beginPath();
          for (let i = 0; i < this.system.count; i++) {
            if (this.bucket[i] !== bucket) continue;
            const base = i * this.stride;
            const n = Math.min(this.points[i], reach);
            ctx.moveTo(this.xs[base], this.ys[base]);
            for (let j = 1; j < n; j++) ctx.lineTo(this.xs[base + j], this.ys[base + j]);
          }
          ctx.stroke();
        }
      }
    }
  }
}

function drawPlume(ctx: CanvasRenderingContext2D, plume: PlumeSystem, p: Projection): void {
  ctx.lineCap = "round";
  for (const pass of PLUME_PASSES) {
    ctx.lineWidth = pass.width;
    for (let level = 1; level <= ALPHA_LEVELS; level++) {
      ctx.strokeStyle = `rgba(${PLUME_RGB}, ${(pass.alpha * level) / ALPHA_LEVELS})`;
      ctx.beginPath();
      for (let i = 0; i < plume.count; i++) {
        if (Math.ceil(plume.alpha[i] * ALPHA_LEVELS) !== level) continue;
        const tailKm = plume.velocityKmPerSecond(i) * PLUME_TAIL_SECONDS * pass.fraction;
        const [headLon, headLat] = pointOffshore(plume.alongKm[i], plume.offshoreKm[i]);
        const [tailLon, tailLat] = pointOffshore(plume.alongKm[i] - tailKm, plume.offshoreKm[i]);
        ctx.moveTo(p.x(headLon), p.y(headLat));
        ctx.lineTo(p.x(tailLon), p.y(tailLat));
      }
      ctx.stroke();
    }
  }
}

/**
 * Animates the currents and the plume drift on a canvas laid over the map.
 * Every frame is redrawn from geographic positions, so panning and zooming
 * carry the trails along instead of wiping them. Returns a stop function.
 */
export function startFlowLayer(map: MlMap, canvas: HTMLCanvasElement, input: FlowInput): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const container = map.getContainer();
  const currents = createCurrents(input.grid, container.clientWidth, container.clientHeight);
  const renderer = currents ? new CurrentsRenderer(currents) : null;
  const plume = new PlumeSystem(SHORE_SOURCES, input.transport ?? STILL, { perSource: PLUME_PER_SOURCE });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let frame = 0;
  let width = 0;
  let height = 0;
  let lastTimestamp = 0;

  /** How much faster than life the currents run at this zoom. */
  const timeScale = (p: Projection) => (REFERENCE_PX_PER_SECOND * M_PER_KM) / (REFERENCE_SPEED_MS * p.pxPerKm);

  const render = () => {
    const p = fitProjection(map);
    ctx.clearRect(0, 0, width, height);
    renderer?.draw(ctx, p, width, height);
    drawPlume(ctx, plume, p);
  };

  const spawnInView = () => {
    const b = map.getBounds();
    currents?.setSpawnBounds({ minLon: b.getWest(), maxLon: b.getEast(), minLat: b.getSouth(), maxLat: b.getNorth() });
  };

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  };

  const tick = (timestamp: number) => {
    // Step by elapsed time, not per frame, so the flow runs at the same speed
    // on a 60 Hz and a 120 Hz display.
    const elapsed = lastTimestamp ? (timestamp - lastTimestamp) / 1000 : 0;
    lastTimestamp = timestamp;
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    currents?.step(dt, timeScale(fitProjection(map)));
    plume.step(dt * PLUME_SIM_SECONDS_PER_SECOND);
    render();
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    cancelAnimationFrame(frame);
    map.off("move", render);
    lastTimestamp = 0;
    if (reduceMotion.matches) {
      // One still frame with full trails, kept in place as the map moves.
      const scale = timeScale(fitProjection(map));
      for (let i = 0; i < STILL_FRAME_STEPS; i++) currents?.step(TRAIL_SECONDS / TRAIL_POINTS, scale);
      map.on("move", render);
      render();
    } else {
      frame = requestAnimationFrame(tick);
    }
  };

  resize();
  spawnInView();
  map.on("resize", resize);
  map.on("moveend", spawnInView);
  reduceMotion.addEventListener("change", start);
  start();

  return () => {
    cancelAnimationFrame(frame);
    map.off("resize", resize);
    map.off("moveend", spawnInView);
    map.off("move", render);
    reduceMotion.removeEventListener("change", start);
    ctx.clearRect(0, 0, width, height);
  };
}
