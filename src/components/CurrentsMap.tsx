"use client";

import { Map as MlMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { MAP_CENTER, MAP_ZOOM, POLLUTION_SOURCES } from "@/lib/config";
import { ParticleSystem } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import type { BeachStation } from "@/lib/sources/beaches";
import { SOURCE_COLOR, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { formatLocalDate } from "@/lib/format";

const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
/**
 * MapLibre resolves its worker from `import.meta.url` and silently falls back
 * to an unusable worker when the bundler does not expose an http(s) URL there,
 * leaving every tile stuck in the "loading" state. scripts/copy-maplibre-worker.mjs
 * publishes the worker to this same-origin path.
 */
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
const PARTICLE_COUNT = 3200;
/**
 * Simulated ocean time per second of animation. At this zoom a pixel is roughly
 * 50 m, so this advances a typical 0.3 m/s current about one pixel per frame:
 * fast enough to read as flow, slow enough that a trail stays a short comet
 * rather than a streak across the shelf.
 */
const SIM_SECONDS_PER_REAL_SECOND = 16000;
/** Ignore long gaps, so a backgrounded tab does not teleport every particle. */
const MAX_FRAME_SECONDS = 0.05;
const PARTICLE_MAX_AGE_SECONDS = 4 * 3600;
const TRAIL_FADE_ALPHA = 0.84;
const SPEED_FULL_BRIGHT_MS = 0.4;
const STATIONS_SOURCE = "stations";
const SOURCES_SOURCE = "pollution-sources";

/**
 * The stock dark basemap paints land and water within 15 RGB points of each
 * other, which hides the coastline. These overrides restore the land/water
 * contrast that a coastal map depends on.
 */
const BASEMAP_BACKGROUND = "#233240";
const BASEMAP_FILL_OVERRIDES: [layer: string, color: string][] = [
  ["water", "#060f1c"],
  ["landuse_residential", "#2a3a49"],
  ["landcover_wood", "#243441"],
];

interface Props {
  grid: CurrentGrid | null;
  stations: BeachStation[];
}

function stationsToGeoJson(stations: BeachStation[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: stations.map((s) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: {
        id: s.id,
        name: s.name,
        beach: s.beach,
        status: s.status,
        color: STATUS_COLORS[s.status],
        issued: s.activeEvents[0]?.issued ?? null,
        eventType: s.activeEvents[0]?.type ?? null,
      },
    })),
  };
}

function sourcesToGeoJson(): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: POLLUTION_SOURCES.map((s) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: { name: s.name, description: s.description },
    })),
  };
}

function popupNode(title: string, lines: string[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "sdopt-popup";
  const h = document.createElement("strong");
  h.textContent = title;
  root.appendChild(h);
  for (const line of lines) {
    const p = document.createElement("div");
    p.textContent = line;
    root.appendChild(p);
  }
  return root;
}

function speedColor(speedMs: number): string {
  const t = Math.min(1, speedMs / SPEED_FULL_BRIGHT_MS);
  const light = 45 + 50 * t;
  return `hsl(190 90% ${light}%)`;
}

function tuneBasemap(map: MlMap): void {
  if (map.getLayer("background")) {
    map.setPaintProperty("background", "background-color", BASEMAP_BACKGROUND);
  }
  for (const [layer, color] of BASEMAP_FILL_OVERRIDES) {
    if (map.getLayer(layer)) map.setPaintProperty(layer, "fill-color", color);
  }
}

/**
 * Source names are drawn as DOM markers rather than a symbol layer so they are
 * never dropped by basemap label collision, which would hide the one thing the
 * map exists to point at.
 */
function addLabelMarkers(map: MlMap): void {
  for (const s of POLLUTION_SOURCES) {
    const el = document.createElement("div");
    el.className = "map-source-label";
    el.textContent = s.name;
    new Marker({ element: el, anchor: "top", offset: [0, 10] }).setLngLat([s.lon, s.lat]).addTo(map);
  }
}

function addStaticLayers(map: MlMap, stations: BeachStation[]): void {
  map.addSource(SOURCES_SOURCE, { type: "geojson", data: sourcesToGeoJson() });
  map.addLayer({
    id: "sources-halo",
    type: "circle",
    source: SOURCES_SOURCE,
    paint: { "circle-radius": 14, "circle-color": SOURCE_COLOR, "circle-opacity": 0.25 },
  });
  map.addLayer({
    id: "sources-dot",
    type: "circle",
    source: SOURCES_SOURCE,
    paint: { "circle-radius": 5, "circle-color": SOURCE_COLOR, "circle-stroke-color": "#3b0764", "circle-stroke-width": 1.5 },
  });
  map.addSource(STATIONS_SOURCE, { type: "geojson", data: stationsToGeoJson(stations) });
  map.addLayer({
    id: "stations-dot",
    type: "circle",
    source: STATIONS_SOURCE,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 13, 8],
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#0b0f14",
      "circle-stroke-width": 1.5,
    },
  });

  map.on("click", "stations-dot", (e) => {
    const f = e.features?.[0];
    if (!f || f.geometry.type !== "Point") return;
    const p = f.properties as Record<string, string | null>;
    const status = p.status as BeachStation["status"];
    const lines = [p.beach ?? "", STATUS_LABELS[status]];
    if (p.issued && p.eventType) lines.push(`${p.eventType} since ${formatLocalDate(p.issued)}`);
    new Popup({ closeButton: false })
      .setLngLat(f.geometry.coordinates as [number, number])
      .setDOMContent(popupNode(p.name ?? "", lines))
      .addTo(map);
  });
  map.on("click", "sources-dot", (e) => {
    const f = e.features?.[0];
    if (!f || f.geometry.type !== "Point") return;
    const p = f.properties as Record<string, string>;
    new Popup({ closeButton: false })
      .setLngLat(f.geometry.coordinates as [number, number])
      .setDOMContent(popupNode(p.name, [p.description]))
      .addTo(map);
  });
  for (const layer of ["stations-dot", "sources-dot"]) {
    map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
  }
}

export default function CurrentsMap({ grid, stations }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const loadedRef = useRef(false);
  const stationsRef = useRef(stations);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    setWorkerUrl(WORKER_URL);
    const map = new MlMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: MAP_CENTER,
      zoom: MAP_ZOOM,
      attributionControl: { compact: true },
    });
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.on("error", (e) => {
      console.error("[sdopt] basemap error", e.error ?? e);
    });
    // "style.load" fires as soon as the stylesheet is parsed. "load" also waits
    // on every source's first tiles and can stay pending on a slow basemap.
    map.on("style.load", () => {
      tuneBasemap(map);
      addStaticLayers(map, stationsRef.current);
      addLabelMarkers(map);
      loadedRef.current = true;
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  useEffect(() => {
    stationsRef.current = stations;
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource(STATIONS_SOURCE) as GeoJSONSource | undefined;
    src?.setData(stationsToGeoJson(stations));
  }, [stations]);

  useEffect(() => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas || !grid) return;
    if (!grid.u.some((u, k) => Number.isFinite(u) && Number.isFinite(grid.v[k]))) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const system = new ParticleSystem(grid, {
      count: PARTICLE_COUNT,
      maxAgeSeconds: PARTICLE_MAX_AGE_SECONDS,
    });
    let frame = 0;
    let width = 0;
    let height = 0;
    let lastTimestamp = 0;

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
    };
    const clear = () => ctx.clearRect(0, 0, width, height);
    // Panning invalidates every trail, and the frame clock must restart so the
    // pause does not advance the field in one jump.
    const onMove = () => {
      clear();
      lastTimestamp = 0;
    };

    const draw = (timestamp: number) => {
      // Step by elapsed time, not per frame, so the flow runs at the same speed
      // on a 60 Hz and a 120 Hz display.
      const elapsed = lastTimestamp ? (timestamp - lastTimestamp) / 1000 : 0;
      lastTimestamp = timestamp;

      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = `rgba(0, 0, 0, ${TRAIL_FADE_ALPHA})`;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      system.step(Math.min(elapsed, MAX_FRAME_SECONDS) * SIM_SECONDS_PER_REAL_SECOND);
      ctx.lineWidth = 1.2;
      for (let i = 0; i < system.count; i++) {
        if (system.speed[i] === 0) continue;
        const a = map.project([system.prevLon[i], system.prevLat[i]]);
        const b = map.project([system.lon[i], system.lat[i]]);
        ctx.strokeStyle = speedColor(system.speed[i]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      frame = requestAnimationFrame(draw);
    };

    resize();
    map.on("resize", resize);
    map.on("move", onMove);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      map.off("resize", resize);
      map.off("move", onMove);
      clear();
    };
  }, [grid]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" />
    </div>
  );
}
