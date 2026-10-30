import type { BeachStatusLevel } from "@/lib/sources/beaches";

export const STATUS_COLORS: Record<BeachStatusLevel, string> = {
  open: "#22c55e",
  advisory: "#eab308",
  warning: "#f97316",
  closed: "#ef4444",
};

export const STATUS_LABELS: Record<BeachStatusLevel, string> = {
  open: "Open",
  advisory: "Advisory",
  warning: "Warning",
  closed: "Closed",
};

/** Marker colour for a pollution source, shared by the map and the legend. */
export const SOURCE_COLOR = "#d8b4fe";
