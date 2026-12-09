import type { Map as MlMap } from "maplibre-gl";
import { MAP_BOUNDS } from "@/lib/config";
import { DEG } from "@/lib/geo/angles";
import { pointOffshore } from "@/lib/geo/coast";
import { SHORE_SOURCES, type Transport } from "@/lib/model/exposure";
import { ParticleSystem, sampleableQuads } from "@/lib/particles";
import { PlumeSystem } from "@/lib/plume";
import type { CurrentGrid } from "@/lib/sources/hfradar";

/**
 * Simulated ocean time per second of animation, shared by the radar currents
 * and the plume so their speeds can be compared by eye. A 0.3 m/s current
 * crosses about 35 px a second at the opening zoom, and a plume parcel lives
 * out its 12 hour drift in about 7 seconds.
 */
const SIM_SECONDS_PER_REAL_SECOND = 6000;
/** Ignore long gaps, so a backgrounded tab does not teleport every particle. */
const MAX_FRAME_SECONDS = 0.05;

const MAX_CURRENT_COUNT = 2400;
/**
 * Particles per grid square that has data. The radar often returns a small
 * fraction of its grid, and a fixed count would pack every particle into
 * those few squares as a scribble.
 */
const PARTICLES_PER_QUAD = 0.6;
const CURRENT_LIFE_SECONDS = 5.5 * SIM_SECONDS_PER_REAL_SECOND;
const CURRENT_FADE_SECONDS = 1 * SIM_SECONDS_PER_REAL_SECOND;
const TRAIL_POINTS = 18;
const TRAIL_SECONDS = 1.2 * SIM_SECONDS_PER_REAL_SECOND;
const SPEED_FULL_BRIGHT_MS = 0.4;
/** Slow water stays visible, just dimmer. */
const SLOW_WATER_ALPHA = 0.3;
const CURRENT_RGB = "126, 216, 207";
/** Opacity is quantised so each level is stroked as one path. */
const ALPHA_LEVELS = 4;
/**
 * A trail is drawn three times over ever shorter stretches behind the head, so
 * it brightens and thickens toward the front without a gradient per particle.
 */
const TRAIL_PASSES = [
  { fraction: 1, alpha: 0.14, width: 1 },
  { fraction: 0.5, alpha: 0.26, width: 1.2 },
  { fraction: 0.18, alpha: 0.5, width: 1.6 },
] as const;
const CULL_MARGIN_PX = 40;

const PLUME_PER_SOURCE = 170;
const PLUME_RGB = "214, 152, 84";
const PLUME_RADIUS_PX = 1.5;
const PLUME_RADIUS_STEP_PX = 0.5;
const PLUME_RADIUS_VARIANTS = 3;
const PLUME_CORE_ALPHA = 0.62;
const PLUME_GLOW_ALPHA = 0.1;
const PLUME_GLOW_SCALE = 3;
/** Parcels grow with zoom between these scales so the cloud stays a cloud up close. */
const PLUME_REFERENCE_PX_PER_KM = 22;
const PLUME_MIN_SCALE = 0.8;
const PLUME_MAX_SCALE = 2.6;
const KM_PER_DEG_LAT = 110.574;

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

function createCurrents(grid: CurrentGrid | null): ParticleSystem | null {
  if (!grid) return null;
  const count = Math.min(MAX_CURRENT_COUNT, Math.round(sampleableQuads(grid) * PARTICLES_PER_QUAD));
  if (count === 0) return null;
  return new ParticleSystem(grid, {
    count,
    maxAgeSeconds: CURRENT_LIFE_SECONDS,
    fadeSeconds: CURRENT_FADE_SECONDS,
    trailLength: TRAIL_POINTS,
    trailIntervalSeconds: TRAIL_SECONDS / TRAIL_POINTS,
  });
}

/** Draws the radar currents as fading trails. Screen coordinates are scratch space reused every frame. */
class CurrentsRenderer {
  private readonly stride = TRAIL_POINTS + 1;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly points: Uint8Array;
  private readonly level: Uint8Array;

  constructor(private readonly system: ParticleSystem) {
    this.xs = new Float32Array(system.count * this.stride);
    this.ys = new Float32Array(system.count * this.stride);
    this.points = new Uint8Array(system.count);
    this.level = new Uint8Array(system.count);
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
      if (offscreen || n === 0 || s.speed[i] === 0) {
        this.level[i] = 0;
        continue;
      }
      const brightness = SLOW_WATER_ALPHA + (1 - SLOW_WATER_ALPHA) * Math.min(1, s.speed[i] / SPEED_FULL_BRIGHT_MS);
      this.level[i] = Math.ceil(s.alpha[i] * brightness * ALPHA_LEVELS);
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
      for (let level = 1; level <= ALPHA_LEVELS; level++) {
        ctx.strokeStyle = `rgba(${CURRENT_RGB}, ${(pass.alpha * level) / ALPHA_LEVELS})`;
        ctx.beginPath();
        for (let i = 0; i < this.system.count; i++) {
          if (this.level[i] !== level) continue;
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

function drawPlume(ctx: CanvasRenderingContext2D, plume: PlumeSystem, p: Projection): void {
  const scale = Math.max(PLUME_MIN_SCALE, Math.min(PLUME_MAX_SCALE, p.pxPerKm / PLUME_REFERENCE_PX_PER_KM));
  // Additive blending lets parcels pile up into a bright core at the source.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < plume.count; i++) {
    const alpha = plume.alpha[i];
    if (alpha <= 0) continue;
    const [lon, lat] = pointOffshore(plume.alongKm[i], plume.offshoreKm[i]);
    const x = p.x(lon);
    const y = p.y(lat);
    const r = (PLUME_RADIUS_PX + (i % PLUME_RADIUS_VARIANTS) * PLUME_RADIUS_STEP_PX) * scale;
    ctx.fillStyle = `rgba(${PLUME_RGB}, ${alpha * PLUME_GLOW_ALPHA})`;
    ctx.beginPath();
    ctx.arc(x, y, r * PLUME_GLOW_SCALE, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(${PLUME_RGB}, ${alpha * PLUME_CORE_ALPHA})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
}

/**
 * Animates the radar currents and the plume drift on a canvas laid over the
 * map. Every frame is redrawn from geographic positions, so panning and zooming
 * carry the trails along instead of wiping them. Returns a stop function.
 */
export function startFlowLayer(map: MlMap, canvas: HTMLCanvasElement, input: FlowInput): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const currents = createCurrents(input.grid);
  const renderer = currents ? new CurrentsRenderer(currents) : null;
  const plume = new PlumeSystem(SHORE_SOURCES, input.transport ?? STILL, { perSource: PLUME_PER_SOURCE });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let frame = 0;
  let width = 0;
  let height = 0;
  let lastTimestamp = 0;

  const render = () => {
    const p = fitProjection(map);
    ctx.clearRect(0, 0, width, height);
    renderer?.draw(ctx, p, width, height);
    drawPlume(ctx, plume, p);
  };

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const rect = map.getContainer().getBoundingClientRect();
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
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS) * SIM_SECONDS_PER_REAL_SECOND;
    currents?.step(dt);
    plume.step(dt);
    render();
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    cancelAnimationFrame(frame);
    map.off("move", render);
    lastTimestamp = 0;
    if (reduceMotion.matches) {
      // One still frame with full trails, kept in place as the map moves.
      for (let i = 0; i < STILL_FRAME_STEPS; i++) currents?.step(TRAIL_SECONDS / TRAIL_POINTS);
      map.on("move", render);
      render();
    } else {
      frame = requestAnimationFrame(tick);
    }
  };

  resize();
  map.on("resize", resize);
  reduceMotion.addEventListener("change", start);
  start();

  return () => {
    cancelAnimationFrame(frame);
    map.off("resize", resize);
    map.off("move", render);
    reduceMotion.removeEventListener("change", start);
    ctx.clearRect(0, 0, width, height);
  };
}
