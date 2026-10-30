import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseOpendapAscii, toRecords, toSite, type MopSeries } from "@/lib/sources/mop";
import { buildOutlook } from "@/lib/model/outlook";

const fx = (f: string) => readFileSync(path.join(__dirname, "../__fixtures__", f), "utf8");
const now = parseOpendapAscii(fx("mop_d0050_nowcast_tail.txt"));
const fc = parseOpendapAscii(fx("mop_d0050_forecast.txt"));
const series: MopSeries = {
  site: toSite(now, "D0050", "IB"),
  nowcast: toRecords(now),
  forecast: toRecords(fc),
  source: { nowcastUrl: "t", forecastUrl: "t" },
};

describe("buildOutlook", () => {
  it("picks the latest nowcast hour at or before now", () => {
    const o = buildOutlook(series, "2026-09-08T22:30:00Z");
    expect(o.now.time).toBe("2026-09-08T23:00:00Z");
    expect(o.now.estimate.direction).toBe("north");
  });

  it("keeps five days of forecast from now", () => {
    const o = buildOutlook(series, "2026-09-08T22:30:00Z");
    expect(o.points.length).toBeGreaterThan(30);
    expect(o.points.length).toBeLessThanOrEqual(42);
    expect(new Date(o.points[0].time).getTime()).toBeGreaterThanOrEqual(new Date("2026-09-08T19:30:00Z").getTime());
  });

  it("throws when the nowcast is entirely in the future", () => {
    expect(() => buildOutlook(series, "2026-09-01T00:00:00Z")).toThrow(/usable/);
  });
});

describe("outlook failure isolation", () => {
  it("reports a bad model run as an error rather than returning a broken outlook", () => {
    const allBad: MopSeries = { ...series, nowcast: series.nowcast.map((r) => ({ ...r, good: false })) };
    expect(() => buildOutlook(allBad, "2026-09-08T22:30:00Z")).toThrow(/usable/);
  });

  it("drops forecast hours flagged bad by the model", () => {
    const flagged: MopSeries = {
      ...series,
      forecast: series.forecast.map((r, i) => (i % 2 === 0 ? { ...r, good: false } : r)),
    };
    const o = buildOutlook(flagged, "2026-09-08T22:30:00Z");
    const all = buildOutlook(series, "2026-09-08T22:30:00Z");
    expect(o.points.length).toBeLessThan(all.points.length);
    expect(o.points.length).toBeGreaterThan(0);
  });
});
