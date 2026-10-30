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

export const EXPOSURE_COLORS: Record<ExposureKind, string> = {
  atSource: "#b8864e",
  downstream: "#b8864e",
  slack: "#3a4f63",
  clear: "#2f6f6a",
  outside: "#1a2c40",
};
