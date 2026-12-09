import type { BeachStatusLevel } from "@/lib/sources/beaches";
import type { ExposureKind } from "@/lib/model/exposure";

/** Hex values mirror the status tokens in globals.css; MapLibre paint needs literals. */
export const STATUS_COLORS: Record<BeachStatusLevel, string> = {
  open: "#46c08e",
  advisory: "#e6cb5c",
  warning: "#f08a3e",
  closed: "#f0565b",
};

export const STATUS_LABELS: Record<BeachStatusLevel, string> = {
  open: "Open",
  advisory: "Advisory",
  warning: "Warning",
  closed: "Closed",
};

/** Marker colour for a pollution source and its drift, shared by the map, strip and legend. */
export const SOURCE_COLOR = "#b8864e";
export const SEAGLASS = "#7ed8cf";

/**
 * Colour of a current by speed, slowest first. Cool hues only: the warm end of
 * the spectrum already means county status and the plume on this map.
 */
export const SPEED_RAMP: readonly { fromMs: number; rgb: string }[] = [
  { fromMs: 0, rgb: "129, 150, 255" },
  { fromMs: 0.06, rgb: "56, 189, 248" },
  { fromMs: 0.12, rgb: "45, 212, 191" },
  { fromMs: 0.18, rgb: "163, 230, 53" },
  { fromMs: 0.26, rgb: "250, 240, 137" },
  { fromMs: 0.36, rgb: "255, 255, 255" },
];

export const EXPOSURE_COLORS: Record<ExposureKind, string> = {
  atSource: "#b8864e",
  downstream: "#b8864e",
  slack: "#3a4f63",
  clear: "#2f6f6a",
  outside: "#1a2c40",
};
