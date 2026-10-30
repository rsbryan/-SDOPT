import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildCurrentsUrl, fetchCurrentGrid, parseErddapGrid } from "@/lib/sources/hfradar";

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
    expect(decodeURIComponent(url)).toContain("water_u[last-3:last][(32.4):(33.05)]");
  });
});

describe("hour selection", () => {
  const laterHour = (frac: number) => {
    const json = structuredClone(fixture);
    const t0 = json.table.rows[0][0] as string;
    const t1 = new Date(new Date(t0).getTime() + 3600_000).toISOString().replace(".000Z", "Z");
    const observedRows = json.table.rows.filter((r: (number | string | null)[]) => r[3] !== null);
    const keep = Math.ceil(observedRows.length * frac);
    const later = json.table.rows.map((r: (number | string | null)[]) => {
      const copy = [...r];
      copy[0] = t1;
      return copy;
    });
    let kept = 0;
    for (const r of later) {
      if (r[3] === null) continue;
      if (kept++ >= keep) {
        r[3] = null;
        r[4] = null;
      }
    }
    json.table.rows.push(...later);
    return { json, t0, t1 };
  };

  it("skips a newest hour that is still mostly empty", () => {
    const { json, t0 } = laterHour(0.2);
    expect(parseErddapGrid(json, "test").time).toBe(t0);
  });

  it("uses the newest hour once it is reasonably complete", () => {
    const { json, t1 } = laterHour(0.8);
    const g = parseErddapGrid(json, "test");
    expect(g.time).toBe(t1);
    expect(g.lats.length).toBe(4);
  });
});

describe("fetchCurrentGrid", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls back to the 2 km grid when the 1 km dataset is missing", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        return url.includes("ucsdHfrW1") ? new Response("Not Found", { status: 404 }) : Response.json(fixture);
      }),
    );
    const g = await fetchCurrentGrid();
    expect(g.resolutionKm).toBe(2);
    expect(g.source.dataset).toBe("ucsdHfrW2");
    expect(calls).toHaveLength(2);
  });

  it("reports both failures when neither grid loads", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })));
    await expect(fetchCurrentGrid()).rejects.toThrow(/ucsdHfrW1 responded 404; ERDDAP ucsdHfrW2 responded 404/);
  });

  it("uses the 1 km grid when it is available", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
    expect((await fetchCurrentGrid()).resolutionKm).toBe(1);
  });
});
