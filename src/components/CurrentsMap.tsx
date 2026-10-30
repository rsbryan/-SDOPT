"use client";

import {
  Map as MlMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { MAP_BOUNDS, POLLUTION_SOURCES } from "@/lib/config";
import { ParticleSystem } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import type { BeachStation } from "@/lib/sources/beaches";
import { SOURCE_COLOR, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { formatLocalDate } from "@/lib/format";
import { coastBetween } from "@/lib/geo/coast";
import { SHORE_SOURCES, driftKm, type Transport } from "@/lib/model/exposure";
import { useSelection } from "@/components/Selection";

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
const DRIFT_SOURCE = "drift";
/** Seaward offset of the drift line, px, so it runs beside the beach dots rather than under them. */
const DRIFT_OFFSET_PX = 9;
/** Half-length of the drift drawn either side of a source when transport is slack, km. */
const SLACK_DRIFT_KM = 0.8;
const SELECT_ZOOM = 11.6;
const SELECT_EASE_MS = 900;

/**
 * The stock dark basemap paints land and water within 15 RGB points of each
 * other, which hides the coastline. These overrides restore the land/water
 * contrast that a coastal map depends on.
 */
const BASEMAP_BACKGROUND = "#17242f";
const BASEMAP_FILL_OVERRIDES: [layer: string, color: string][] = [
  ["water", "#050d17"],
  ["landuse_residential", "#1c2a37"],
  ["landcover_wood", "#192833"],
];
/** Roads compete with the currents for attention; they are context only. */
const ROAD_LAYER = /road|highway|bridge|tunnel|transportation/;
const ROAD_OPACITY = 0.4;
/**
 * The dark style paints runways near-black, and North Island and the Imperial
 * Beach landing field sit right on this coast, where they read as stray marks.
 */
const AEROWAY_LAYER = /aeroway/;
const AEROWAY_COLOR = "#22303d";

interface Props {
  grid: CurrentGrid | null;
  stations: BeachStation[];
  transport: Transport | null;
}

/**
 * One line per source, ordered from the source outward so the gradient fades
 * with distance. Offsets put it on the ocean side: west is left of a
 * northbound line and right of a southbound one.
 */
function driftToGeoJson(transport: Transport | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const line = (coords: [number, number][], northbound: boolean) =>
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { offset: northbound ? -DRIFT_OFFSET_PX : DRIFT_OFFSET_PX },
    });
  for (const src of SHORE_SOURCES) {
    if (!transport || transport.direction === "none") {
      line(coastBetween(src.alongKm, src.alongKm + SLACK_DRIFT_KM), true);
      line(coastBetween(src.alongKm - SLACK_DRIFT_KM, src.alongKm).reverse(), false);
      continue;
    }
    const reach = driftKm(transport.speedMs);
    if (transport.direction === "north") line(coastBetween(src.alongKm, src.alongKm + reach), true);
    else line(coastBetween(src.alongKm - reach, src.alongKm).reverse(), false);
  }
  return { type: "FeatureCollection", features };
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
  const light = 40 + 45 * t;
  return `hsl(173 52% ${light}%)`;
}

function tuneBasemap(map: MlMap): void {
  if (map.getLayer("background")) {
    map.setPaintProperty("background", "background-color", BASEMAP_BACKGROUND);
  }
  for (const [layer, color] of BASEMAP_FILL_OVERRIDES) {
    if (map.getLayer(layer)) map.setPaintProperty(layer, "fill-color", color);
  }
  for (const layer of map.getStyle().layers ?? []) {
    if (AEROWAY_LAYER.test(layer.id)) {
      if (layer.type === "line") map.setPaintProperty(layer.id, "line-color", AEROWAY_COLOR);
      if (layer.type === "fill") map.setPaintProperty(layer.id, "fill-color", AEROWAY_COLOR);
      continue;
    }
    if (layer.type === "line" && ROAD_LAYER.test(layer.id)) map.setPaintProperty(layer.id, "line-opacity", ROAD_OPACITY);
  }
}

function addDriftLayers(map: MlMap, transport: Transport | null): void {
  map.addSource(DRIFT_SOURCE, { type: "geojson", data: driftToGeoJson(transport), lineMetrics: true });
  const fade = (alpha: number): ExpressionSpecification => [
    "interpolate",
    ["linear"],
    ["line-progress"],
    0,
    `rgba(184, 134, 78, ${alpha})`,
    0.7,
    `rgba(184, 134, 78, ${alpha * 0.4})`,
    1,
    "rgba(184, 134, 78, 0)",
  ];
  map.addLayer(
    {
      id: "drift-glow",
      type: "line",
      source: DRIFT_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": 16, "line-blur": 10, "line-offset": ["get", "offset"], "line-gradient": fade(0.45) },
    },
    "sources-halo",
  );
  map.addLayer(
    {
      id: "drift-core",
      type: "line",
      source: DRIFT_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": 4, "line-offset": ["get", "offset"], "line-gradient": fade(0.95) },
    },
    "sources-halo",
  );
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

function addStaticLayers(map: MlMap, stations: BeachStation[], onSelect: (id: string) => void): void {
  map.addSource(SOURCES_SOURCE, { type: "geojson", data: sourcesToGeoJson() });
  map.addLayer({
    id: "sources-halo",
    type: "circle",
    source: SOURCES_SOURCE,
    paint: { "circle-radius": 13, "circle-color": SOURCE_COLOR, "circle-opacity": 0.22 },
  });
  map.addLayer({
    id: "sources-dot",
    type: "circle",
    source: SOURCES_SOURCE,
    paint: { "circle-radius": 5, "circle-color": SOURCE_COLOR, "circle-stroke-color": "#07111c", "circle-stroke-width": 1.5 },
  });
  map.addSource(STATIONS_SOURCE, { type: "geojson", data: stationsToGeoJson(stations) });
  map.addLayer({
    id: "stations-dot",
    type: "circle",
    source: STATIONS_SOURCE,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 13, 8],
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#07111c",
      "circle-stroke-width": 1.5,
    },
  });
  map.addLayer({
    id: "stations-selected",
    type: "circle",
    source: STATIONS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 8, 13, 13],
      "circle-color": "rgba(0, 0, 0, 0)",
      "circle-stroke-color": "#e6edf3",
      "circle-stroke-width": 1.75,
    },
  });

  map.on("click", "stations-dot", (e) => {
    const f = e.features?.[0];
    if (!f || f.geometry.type !== "Point") return;
    const p = f.properties as Record<string, string | null>;
    if (p.id) onSelect(p.id);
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

export default function CurrentsMap({ grid, stations, transport }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const loadedRef = useRef(false);
  const stationsRef = useRef(stations);
  const transportRef = useRef(transport);
  const { selectedId, source, select } = useSelection();
  const selectRef = useRef(select);
  const selectedRef = useRef(selectedId);
  useEffect(() => {
    selectRef.current = select;
    selectedRef.current = selectedId;
  });

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    setWorkerUrl(WORKER_URL);
    const map = new MlMap({
      container: containerRef.current,
      style: STYLE_URL,
      bounds: MAP_BOUNDS,
      fitBoundsOptions: { padding: 12 },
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
      addStaticLayers(map, stationsRef.current, (id) => selectRef.current(id, "map"));
      addDriftLayers(map, transportRef.current);
      addLabelMarkers(map);
      map.setFilter("stations-selected", ["==", ["get", "id"], selectedRef.current ?? ""]);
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
    transportRef.current = transport;
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    (map.getSource(DRIFT_SOURCE) as GeoJSONSource | undefined)?.setData(driftToGeoJson(transport));
  }, [transport]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.setFilter("stations-selected", ["==", ["get", "id"], selectedId ?? ""]);
    if (source !== "sidebar" || !selectedId) return;
    const s = stationsRef.current.find((st) => st.id === selectedId);
    if (s) map.easeTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), SELECT_ZOOM), duration: SELECT_EASE_MS });
  }, [selectedId, source]);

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
