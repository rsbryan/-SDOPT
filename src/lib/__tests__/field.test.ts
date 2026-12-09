import { describe, expect, it } from "vitest";
import { composeField, fillCoast, isOpenOcean, openCoastLon } from "@/lib/model/field";
import { sampleField } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import { buildOceanModelUrl, latticeCentres, parseOceanModel } from "@/lib/sources/oceanModel";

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

const MODEL_LATS = [32.375, 32.4583, 32.5417, 32.625];
const MODEL_LONS = [-117.375, -117.2917, -117.2083, -117.125];

describe("latticeCentres", () => {
  it("returns the model's half-step cell centres inside the bounds", () => {
    const c = latticeCentres(32.1, 32.3);
    expect(c.map((x) => x.toFixed(4))).toEqual(["32.1250", "32.2083", "32.2917"]);
    expect(latticeCentres(-117.2, -117.0).map((x) => x.toFixed(4))).toEqual(["-117.1250", "-117.0417"]);
  });
});

describe("parseOceanModel", () => {
  const lats = [32.125, 32.2083];
  const lons = [-117.125, -117.0417];
  const point = (lat: number, lon: number, speed: number | null, toward: number | null) => ({
    latitude: lat,
    longitude: lon,
    current: { time: "2026-12-09T21:45", ocean_current_velocity: speed, ocean_current_direction: toward },
  });

  it("turns speed and heading into east and north components in m/s", () => {
    const g = parseOceanModel(
      [point(32.125, -117.125, 3.6, 90), point(32.125, -117.0417, 1.8, 180), point(32.2083, -117.125, 3.6, 0), point(32.2083, -117.0417, null, null)],
      lats,
      lons,
      "test",
    );
    expect(g.u[0]).toBeCloseTo(1);
    expect(g.v[0]).toBeCloseTo(0);
    expect(g.u[1]).toBeCloseTo(0);
    expect(g.v[1]).toBeCloseTo(-0.5);
    expect(g.v[2]).toBeCloseTo(1);
    expect(g.u[3]).toBeNull();
    expect(g.time).toBe("2026-12-09T21:45:00Z");
  });

  it("treats a point the API moved to another cell as land", () => {
    const g = parseOceanModel(
      [point(32.125, -117.125, 1, 0), point(32.125, -117.2, 1, 0), point(32.2083, -117.125, 1, 0), point(32.2083, -117.0417, 1, 0)],
      lats,
      lons,
      "test",
    );
    expect(g.u[1]).toBeNull();
  });

  it("rejects a response of the wrong size or with no sea", () => {
    expect(() => parseOceanModel([point(32.125, -117.125, 1, 0)], lats, lons, "test")).toThrow(/does not match/);
    const land = [0, 1, 2, 3].map(() => point(32.125, -117.125, null, null));
    expect(() => parseOceanModel(land, lats, lons, "test")).toThrow(/no sea cells/);
  });

  it("asks for every lattice point, row by row", () => {
    const url = buildOceanModelUrl(lats, lons);
    expect(url).toContain("latitude=32.1250,32.1250,32.2083,32.2083");
    expect(url).toContain("longitude=-117.1250,-117.0417,-117.1250,-117.0417");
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

describe("open coast", () => {
  it("follows the cell coastline and stays west of the bays", () => {
    expect(openCoastLon(32.5343)).toBeCloseTo(-117.1243, 3);
    // San Diego Bay and Mission Bay are east of the line.
    expect(isOpenOcean(-117.16, 32.69)).toBe(false);
    expect(isOpenOcean(-117.23, 32.77)).toBe(false);
    expect(isOpenOcean(-117.3, 32.69)).toBe(true);
    // Just off Imperial Beach pier is ocean; the town is not.
    expect(isOpenOcean(-117.14, 32.579)).toBe(true);
    expect(isOpenOcean(-117.12, 32.579)).toBe(false);
  });
});

describe("composeField", () => {
  const model = grid(MODEL_LATS, MODEL_LONS, (_, lon) => (lon > -117.15 ? null : [0.1, 0]));

  it("resamples the model onto a finer grid and carries it to the coast", () => {
    const f = composeField(model, null);
    expect(f.lons.length).toBeGreaterThan(MODEL_LONS.length * 3);
    expect(f.resolutionKm).toBe(2);
    const offshore = sampleField(f, -117.3, 32.5)!;
    expect(offshore.u).toBeCloseTo(0.1);
    // East of the model's last sea column, filled from its neighbours.
    expect(sampleField(f, -117.14, 32.5)!.u).toBeCloseTo(0.1);
  });

  it("uses the radar where it reports and the model elsewhere", () => {
    const radarLats = Array.from({ length: 12 }, (_, i) => 32.42 + i * 0.01);
    const radarLons = Array.from({ length: 12 }, (_, i) => -117.36 + i * 0.01);
    const radar = grid(radarLats, radarLons, () => [0.5, 0.3]);
    const f = composeField(model, radar);
    const inside = sampleField(f, -117.305, 32.475)!;
    expect(inside.u).toBeCloseTo(0.5, 1);
    expect(inside.v).toBeCloseTo(0.3, 1);
    const outside = sampleField(f, -117.2, 32.6)!;
    expect(outside.u).toBeCloseTo(0.1);
    expect(outside.v).toBeCloseTo(0);
    expect(f.source.dataset).toContain("+");
  });

  it("eases between radar and model at the edge of a radar patch", () => {
    const radarLats = Array.from({ length: 12 }, (_, i) => 32.42 + i * 0.01);
    const radarLons = Array.from({ length: 12 }, (_, i) => -117.36 + i * 0.01);
    const f = composeField(model, grid(radarLats, radarLons, () => [0.5, 0]));
    const nx = f.lons.length;
    const speeds = new Set<number>();
    for (let ix = 0; ix < nx; ix++) {
      const u = f.u[Math.round(f.lats.length / 2) * nx + ix];
      if (u !== null) speeds.add(u);
    }
    expect([...speeds].some((u) => u > 0.15 && u < 0.45)).toBe(true);
  });
});
