import { describe, expect, it } from "vitest";
import { isLand, isOpenOcean } from "@/lib/geo/land";
import { nearestShore, steerAlongShore } from "@/lib/geo/shore";
import { composeField, fillCoast } from "@/lib/model/field";
import { resolveViewTime, transportAt } from "@/lib/model/viewTime";
import type { OutlookPoint } from "@/lib/model/outlook";
import { sampleField } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import { buildOceanModelUrl, latticeCentres, nearestHour, oceanModelAt, parseOceanModel, type OceanModelSeries } from "@/lib/sources/oceanModel";

function grid(lats: number[], lons: number[], fill: (lat: number, lon: number) => [number, number] | null): CurrentGrid {
  const u: (number | null)[] = [];
  const v: (number | null)[] = [];
  for (const lat of lats) {
    for (const lon of lons) {
      const value = fill(lat, lon);
      u.push(value ? value[0] : null);
      v.push(value ? value[1] : null);
    }
  }
  return { time: "2026-01-01T00:00:00Z", lats, lons, u, v, resolutionKm: 8, source: { dataset: "t", url: "t" } };
}

const HOUR = 3600 * 1000;

describe("latticeCentres", () => {
  it("returns the model's half-step cell centres inside the bounds", () => {
    expect(latticeCentres(32.1, 32.3).map((x) => x.toFixed(4))).toEqual(["32.1250", "32.2083", "32.2917"]);
    expect(latticeCentres(-117.2, -117.0).map((x) => x.toFixed(4))).toEqual(["-117.1250", "-117.0417"]);
  });

  it("can keep every other centre, still on the model lattice", () => {
    expect(latticeCentres(32.1, 32.5, 2).map((x) => x.toFixed(4))).toEqual(["32.1250", "32.2917", "32.4583"]);
  });
});

describe("parseOceanModel", () => {
  const lats = [32.125, 32.2083];
  const lons = [-117.125, -117.0417];
  const time = ["2026-12-09T21:00", "2026-12-09T22:00"];
  const point = (lat: number, lon: number, speed: (number | null)[], toward: (number | null)[]) => ({
    latitude: lat,
    longitude: lon,
    hourly: { time, ocean_current_velocity: speed, ocean_current_direction: toward },
  });

  it("turns speed and heading into east and north components in m/s, hour by hour", () => {
    const { times, lattice } = parseOceanModel(
      [
        point(32.125, -117.125, [3.6, 1.8], [90, 180]),
        point(32.125, -117.0417, [1.8, 1.8], [180, 180]),
        point(32.2083, -117.125, [3.6, 3.6], [0, 0]),
        point(32.2083, -117.0417, [null, null], [null, null]),
      ],
      lats,
      lons,
    );
    expect(times).toEqual(["2026-12-09T21:00:00Z", "2026-12-09T22:00:00Z"]);
    expect(lattice.u[0][0]).toBeCloseTo(1);
    expect(lattice.v[0][0]).toBeCloseTo(0);
    expect(lattice.v[1][0]).toBeCloseTo(-0.5);
    expect(lattice.v[0][1]).toBeCloseTo(-0.5);
    expect(lattice.v[0][2]).toBeCloseTo(1);
    expect(lattice.u[0][3]).toBeNull();
  });

  it("treats a point the API moved to another cell as land", () => {
    const { lattice } = parseOceanModel(
      [point(32.125, -117.125, [1, 1], [0, 0]), point(32.125, -117.2, [1, 1], [0, 0]), point(32.2083, -117.125, [1, 1], [0, 0]), point(32.2083, -117.0417, [1, 1], [0, 0])],
      lats,
      lons,
    );
    expect(lattice.u[0][1]).toBeNull();
  });

  it("rejects a response of the wrong size or with no sea", () => {
    expect(() => parseOceanModel([point(32.125, -117.125, [1, 1], [0, 0])], lats, lons)).toThrow(/does not match/);
    const land = [0, 1, 2, 3].map(() => point(32.125, -117.125, [null, null], [null, null]));
    expect(() => parseOceanModel(land, lats, lons)).toThrow(/no sea cells/);
  });

  it("asks for every lattice point, row by row", () => {
    const url = buildOceanModelUrl(lats, lons, Date.parse("2026-12-09T22:10:00Z"));
    expect(url).toContain("latitude=32.1250,32.1250,32.2083,32.2083");
    expect(url).toContain("longitude=-117.1250,-117.0417,-117.1250,-117.0417");
  });

  it("keeps the same URL within a window step and moves it at the next", () => {
    const a = buildOceanModelUrl(lats, lons, Date.parse("2026-12-09T21:05:00Z"));
    const b = buildOceanModelUrl(lats, lons, Date.parse("2026-12-09T23:55:00Z"));
    const c = buildOceanModelUrl(lats, lons, Date.parse("2026-12-10T00:05:00Z"));
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(a).toContain("start_hour=2026-12-07T21:00");
    expect(a).toContain("end_hour=2026-12-13T21:00");
  });
});

describe("oceanModelAt", () => {
  const lattice = (value: number) => ({ lats: [0, 1], lons: [0, 1], u: [[value, value, value, value], [9, 9, 9, 9]], v: [[0, 0, 0, 0], [0, 0, 0, 0]] });
  const series: OceanModelSeries = {
    times: ["2026-12-09T21:00:00Z", "2026-12-09T22:00:00Z"],
    detail: lattice(1),
    wide: lattice(2),
    source: { url: "t" },
  };

  it("picks the held hour nearest a time", () => {
    expect(nearestHour(series, Date.parse("2026-12-09T21:20:00Z"))).toBe(0);
    expect(nearestHour(series, Date.parse("2026-12-09T21:40:00Z"))).toBe(1);
    expect(nearestHour(series, Date.parse("2027-01-01T00:00:00Z"))).toBe(1);
    const at = oceanModelAt(series, Date.parse("2026-12-09T21:10:00Z"));
    expect(at.detail.u[0]).toBe(1);
    expect(at.wide.u[0]).toBe(2);
    expect(at.wide.time).toBe("2026-12-09T21:00:00Z");
  });
});

describe("fillCoast", () => {
  it("fills land that touches the sea, one ring at a time", () => {
    const g = grid([0, 1, 2], [0, 1, 2, 3], (_, lon) => (lon === 0 ? [0.2, -0.1] : null));
    const one = fillCoast(g, 1);
    expect(one.u[1]).toBeCloseTo(0.2);
    expect(one.u[2]).toBeNull();
    const two = fillCoast(g, 2);
    expect(two.v[2]).toBeCloseTo(-0.1);
    expect(two.u[3]).toBeNull();
    expect(g.u[1]).toBeNull();
  });
});

describe("land mask", () => {
  it("puts the towns on land and the water off them in the ocean", () => {
    // Imperial Beach pier: ocean just west, town just east.
    expect(isOpenOcean(-117.14, 32.579)).toBe(true);
    expect(isLand(-117.12, 32.579)).toBe(true);
    expect(isLand(-116.5, 31.9)).toBe(true);
    expect(isLand(-118.2, 34.0)).toBe(true);
    expect(isOpenOcean(-118.0, 32.5)).toBe(true);
    expect(isOpenOcean(-117.3, 31.8)).toBe(true);
  });

  it("treats San Diego Bay and Mission Bay as land", () => {
    expect(isOpenOcean(-117.16, 32.69)).toBe(false);
    expect(isOpenOcean(-117.23, 32.77)).toBe(false);
    expect(isOpenOcean(-117.3, 32.69)).toBe(true);
  });

  it("knows the islands", () => {
    // Santa Catalina and San Clemente, and the channel between Catalina and the mainland.
    expect(isLand(-118.42, 33.38)).toBe(true);
    expect(isLand(-118.5, 32.9)).toBe(true);
    expect(isOpenOcean(-118.1, 33.4)).toBe(true);
  });
});

describe("composeField", () => {
  const detail = grid([32.375, 32.4583, 32.5417, 32.625], [-117.375, -117.2917, -117.2083, -117.125], (_, lon) => (lon > -117.15 ? null : [0.1, 0]));
  const wide = grid([32.125, 32.2917, 32.4583, 32.625, 32.7917], [-117.875, -117.7083, -117.5417, -117.375, -117.2083, -117.0417], () => [0, 0.3]);
  const model = { detail, wide };

  it("covers the wide extent and prefers the detailed model where it has it", () => {
    const f = composeField(model, null);
    expect(f.lons[0]).toBeCloseTo(-117.875);
    expect(f.lats[f.lats.length - 1]).toBeGreaterThan(32.76);
    expect(f.resolutionKm).toBe(3);
    expect(sampleField(f, -117.3, 32.5)!.u).toBeCloseTo(0.1);
    expect(sampleField(f, -117.7, 32.2)!.v).toBeCloseTo(0.3);
    // East of the detail's last sea column the field is filled from its
    // neighbours, and this close to the beach its onshore flow is steered away.
    const atBeach = sampleField(f, -117.14, 32.5)!;
    expect(atBeach.u).toBeGreaterThanOrEqual(0);
    expect(atBeach.u).toBeLessThan(0.05);
  });

  const radarLats = Array.from({ length: 20 }, (_, i) => 32.4 + i * 0.01);
  const radarLons = Array.from({ length: 20 }, (_, i) => -117.36 + i * 0.01);

  it("uses the radar where it reports and the model elsewhere", () => {
    const f = composeField(model, grid(radarLats, radarLons, () => [0.5, 0.3]));
    const k = f.lats.findIndex((lat) => lat > 32.49) * f.lons.length + f.lons.findIndex((lon) => lon > -117.27);
    expect(f.u[k]).toBeCloseTo(0.5, 1);
    expect(f.v[k]).toBeCloseTo(0.3, 1);
    const outside = sampleField(f, -117.7, 32.2)!;
    expect(outside.u).toBeCloseTo(0);
    expect(outside.v).toBeCloseTo(0.3);
    expect(f.source.dataset).toContain("+");
  });

  it("eases between radar and model at the edge of a radar patch", () => {
    const f = composeField(model, grid(radarLats, radarLons, () => [0.5, 0]));
    const row = f.lats.findIndex((lat) => lat > 32.49) * f.lons.length;
    const speeds = f.lons.map((_, ix) => f.u[row + ix]).filter((u): u is number => u !== null);
    expect(speeds.some((u) => u > 0.15 && u < 0.45)).toBe(true);
  });
});

describe("view time", () => {
  const now = Date.parse("2026-12-09T22:10:00Z");
  const window = { firstMs: now - 48 * HOUR, lastMs: now + 96 * HOUR };

  it("is live without a parameter, with a bad one, or outside the window", () => {
    expect(resolveViewTime(undefined, now, window)).toEqual({ timeMs: now, live: true });
    expect(resolveViewTime("yesterday", now, window)).toEqual({ timeMs: now, live: true });
    expect(resolveViewTime(["2026-12-10T00:00Z"], now, window).live).toBe(true);
    expect(resolveViewTime("2026-11-01T00:00:00Z", now, window).live).toBe(true);
    expect(resolveViewTime("2026-12-10T12:00:00Z", now, null).live).toBe(true);
  });

  it("shows another hour when asked, and the present when asked for this hour", () => {
    expect(resolveViewTime("2026-12-10T12:00:00Z", now, window)).toEqual({ timeMs: Date.parse("2026-12-10T12:00:00Z"), live: false });
    expect(resolveViewTime("2026-12-09T22:00:00Z", now, window)).toEqual({ timeMs: now, live: true });
  });

  it("finds the transport nearest an hour, within reach", () => {
    const point = (time: string, speedMs: number): OutlookPoint => ({
      time,
      estimate: { direction: speedMs > 0 ? "north" : "south", speedMs, breakerHeightM: 1, sinCosBreaking: 0 },
      hs: 1,
      tp: 10,
      dp: 270,
    });
    const points = [point("2026-12-10T00:00:00Z", 0.2), point("2026-12-10T03:00:00Z", -0.3)];
    expect(transportAt(points, Date.parse("2026-12-10T02:00:00Z"))).toEqual({ direction: "south", speedMs: -0.3 });
    expect(transportAt(points, Date.parse("2026-12-10T12:00:00Z"))).toBeNull();
    expect(transportAt([], now)).toBeNull();
  });
});

describe("steering the flow along the shore", () => {
  // Open water a few km off the north-east face of Catalina.
  const offCatalina = nearestShore(-118.38, 33.45);

  it("finds the island and which way the sea lies", () => {
    expect(offCatalina.onLand).toBe(false);
    expect(offCatalina.distanceKm).toBeLessThan(8);
    expect(offCatalina.seawardY).toBeGreaterThan(0);
  });

  it("turns a current heading into the island to run along it, at about the same speed", () => {
    const into = { u: -0.2 * offCatalina.seawardX, v: -0.2 * offCatalina.seawardY };
    const skew = { u: into.u - 0.1 * offCatalina.seawardY, v: into.v + 0.1 * offCatalina.seawardX };
    const steered = steerAlongShore(skew.u, skew.v, offCatalina);
    const towardLandBefore = -(skew.u * offCatalina.seawardX + skew.v * offCatalina.seawardY);
    const towardLandAfter = -(steered.u * offCatalina.seawardX + steered.v * offCatalina.seawardY);
    expect(towardLandAfter).toBeLessThan(towardLandBefore);
    expect(Math.hypot(steered.u, steered.v)).toBeGreaterThan(0.1);
  });

  it("leaves a current heading out to sea, and one far from any shore, alone", () => {
    expect(steerAlongShore(0.2 * offCatalina.seawardX, 0.2 * offCatalina.seawardY, offCatalina)).toEqual({
      u: 0.2 * offCatalina.seawardX,
      v: 0.2 * offCatalina.seawardY,
    });
    const midChannel = nearestShore(-118.9, 32.3);
    expect(midChannel.distanceKm).toBeGreaterThan(12);
    expect(steerAlongShore(0.1, -0.2, midChannel)).toEqual({ u: 0.1, v: -0.2 });
  });

  it("lets no flow cross the shore from a point on land", () => {
    const onCatalina = nearestShore(-118.42, 33.39);
    expect(onCatalina.onLand).toBe(true);
    const steered = steerAlongShore(-0.2 * onCatalina.seawardX, -0.2 * onCatalina.seawardY, onCatalina);
    expect(Math.hypot(steered.u, steered.v)).toBeCloseTo(0, 6);
  });
});
