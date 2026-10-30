import { describe, expect, it } from "vitest";
import { parseWindForecast, parseWindSpeed } from "@/lib/sources/wind";
import { buildTidesUrl, parseTides } from "@/lib/sources/tides";
import { compassLabel, wrap180 } from "@/lib/geo/angles";

describe("wind", () => {
  it("parses NWS speed strings to m/s", () => {
    expect(parseWindSpeed("10 mph")).toBeCloseTo(4.47, 1);
    expect(parseWindSpeed("5 to 10 mph")).toBeCloseTo(4.47, 1);
    expect(() => parseWindSpeed("calm")).toThrow();
  });
  it("maps periods to hours", () => {
    const f = parseWindForecast(
      { properties: { periods: [{ startTime: "2026-09-09T00:00:00-07:00", windSpeed: "8 mph", windDirection: "WNW", shortForecast: "Clear" }] } },
      "t",
    );
    expect(f.hours[0].fromDeg).toBe(292.5);
    expect(f.hours[0].speedMs).toBeCloseTo(3.58, 1);
  });
  it("treats a blank direction as calm", () => {
    const f = parseWindForecast(
      { properties: { periods: [{ startTime: "2026-09-09T00:00:00-07:00", windSpeed: "0 mph", windDirection: "", shortForecast: "Clear" }] } },
      "t",
    );
    expect(f.hours[0].fromDeg).toBeNull();
  });
});

describe("tides", () => {
  it("normalises NOAA timestamps to UTC ISO", () => {
    const t = parseTides({ predictions: [{ t: "2026-09-09 02:58", v: "2.072", type: "H" }] }, "t");
    expect(t.events[0]).toEqual({ time: "2026-09-09T02:58:00Z", heightM: 2.072, type: "H" });
  });
  it("starts the window 12h before now", () => {
    const url = buildTidesUrl(new Date("2026-09-09T06:00:00Z"));
    expect(url).toContain("begin_date=20260908");
    expect(url).toContain("range=72");
  });
  it("surfaces NOAA errors", () => {
    expect(() => parseTides({ error: { message: "nope" } }, "t")).toThrow(/nope/);
  });
});

describe("angles", () => {
  it("wraps and labels", () => {
    expect(wrap180(190)).toBe(-170);
    expect(wrap180(-190)).toBe(170);
    expect(compassLabel(188)).toBe("S");
    expect(compassLabel(295)).toBe("WNW");
  });
});
