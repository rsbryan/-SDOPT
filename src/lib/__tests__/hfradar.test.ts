import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildCurrentsUrl, parseErddapGrid } from "@/lib/sources/hfradar";

const fixture = JSON.parse(
  readFileSync(path.join(__dirname, "../__fixtures__/hfradar_small.json"), "utf8"),
);

describe("parseErddapGrid", () => {
  it("builds a dense row-major grid with JSON-safe null gaps", () => {
    const g = parseErddapGrid(fixture, "test");
    expect(g.lats.length).toBe(4);
    expect(g.lons.length).toBe(5);
    expect(g.u.length).toBe(20);
    expect(g.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const valid = g.u.filter((x) => x !== null).length;
    expect(valid).toBeGreaterThan(0);
    expect(valid).toBeLessThan(20);
    for (let i = 0; i < g.u.length; i++) {
      expect(g.u[i] === null).toBe(g.v[i] === null);
    }
    expect(JSON.parse(JSON.stringify(g))).toEqual(g);
  });

  it("rejects a frame with no observations instead of crashing the map", () => {
    const empty = structuredClone(fixture);
    for (const row of empty.table.rows) {
      row[3] = null;
      row[4] = null;
    }
    expect(() => parseErddapGrid(empty, "test")).toThrow(/no current observations/);
  });

  it("places values at the right lat/lon index", () => {
    const g = parseErddapGrid(fixture, "test");
    const row = fixture.table.rows.find((r: (number | null)[]) => r[3] !== null);
    const k = g.lats.indexOf(row[1]) * g.lons.length + g.lons.indexOf(row[2]);
    expect(g.u[k]).toBe(row[3]);
    expect(g.v[k]).toBe(row[4]);
  });

  it("rejects responses without expected columns", () => {
    expect(() =>
      parseErddapGrid({ table: { columnNames: ["time"], rows: [["x"]] } }, "t"),
    ).toThrow(/columns/);
  });
});

describe("buildCurrentsUrl", () => {
  it("targets the 1km dataset with bbox constraints", () => {
    const url = buildCurrentsUrl();
    expect(url).toContain("ucsdHfrW1.json");
    expect(decodeURIComponent(url)).toContain("water_u[(last)][(32.4):(33.05)]");
  });
});
