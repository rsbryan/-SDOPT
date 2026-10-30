import { describe, expect, it } from "vitest";
import type { OutlookPoint } from "@/lib/model/outlook";
import { cellPosition } from "@/lib/model/exposure";
import { directionRuns, exposureRuns, smoothRuns } from "@/lib/model/runs";

function point(time: string, speedMs: number): OutlookPoint {
  const direction = speedMs > 0.05 ? "north" : speedMs < -0.05 ? "south" : "none";
  return { time, hs: 1, tp: 12, dp: 250, estimate: { direction, speedMs, breakerHeightM: 1, sinCosBreaking: 0.1 } };
}

const points = [
  point("2026-10-30T00:00:00Z", 0.3),
  point("2026-10-30T03:00:00Z", 0.2),
  point("2026-10-30T06:00:00Z", 0.01),
  point("2026-10-30T09:00:00Z", -0.2),
  point("2026-10-30T12:00:00Z", -0.25),
];

describe("directionRuns", () => {
  it("merges consecutive points and ends the last run one step later", () => {
    expect(directionRuns(points, 0)).toEqual([
      { value: "north", start: "2026-10-30T00:00:00Z", end: "2026-10-30T06:00:00Z" },
      { value: "none", start: "2026-10-30T06:00:00Z", end: "2026-10-30T09:00:00Z" },
      { value: "south", start: "2026-10-30T09:00:00Z", end: "2026-10-30T15:00:00.000Z" },
    ]);
  });

  it("returns nothing for an empty forecast", () => {
    expect(directionRuns([])).toEqual([]);
  });
});

describe("exposureRuns", () => {
  it("follows a beach from downstream to clear as transport turns", () => {
    const pier = cellPosition({ lat: 32.5787, lon: -117.1332, beach: "Imperial Beach Municipal Beach" });
    expect(exposureRuns(pier, points, 0).map((r) => r.value)).toEqual(["downstream", "slack", "clear"]);
  });

  it("collapses to one run for a beach outside the cell", () => {
    expect(exposureRuns(null, points)).toHaveLength(1);
  });
});

describe("smoothRuns", () => {
  const run = (value: string, startH: number, endH: number) => ({
    value,
    start: new Date(Date.UTC(2026, 9, 30, startH)).toISOString(),
    end: new Date(Date.UTC(2026, 9, 30, endH)).toISOString(),
  });

  it("folds a short flicker into the longer neighbour and re-merges", () => {
    const out = smoothRuns([run("north", 0, 12), run("none", 12, 15), run("north", 15, 24)]);
    expect(out).toEqual([run("north", 0, 24)]);
  });

  it("keeps runs that meet the minimum", () => {
    const runs = [run("north", 0, 12), run("south", 12, 24)];
    expect(smoothRuns(runs)).toEqual(runs);
  });

  it("absorbs a short first run into the next one", () => {
    expect(smoothRuns([run("none", 0, 3), run("south", 3, 24)])).toEqual([run("south", 0, 24)]);
  });

  it("smooths the default forecast summary", () => {
    expect(directionRuns(points).map((r) => r.value)).toEqual(["north", "south"]);
  });
});
