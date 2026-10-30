import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseActiveEvents, parseStationIdMap, parseStations } from "@/lib/sources/beaches";

const load = (f: string) => JSON.parse(readFileSync(path.join(__dirname, "../__fixtures__", f), "utf8"));
const sites = load("county_sites.json");
const events = load("county_events.json");
const ids = load("county_station_ids.json");

describe("county beach status parsing", () => {
  it("maps internal ids to station codes", () => {
    const m = parseStationIdMap(ids);
    expect(m.size).toBeGreaterThan(80);
    expect(m.get("112")).toBe("IB-030");
  });

  it("keeps only events that have not been lifted", () => {
    const active = parseActiveEvents(events);
    const all = events.data.List.List.length;
    const activeCount = [...active.values()].reduce((n, l) => n + l.length, 0);
    expect(activeCount).toBeLessThan(all);
    expect(activeCount).toBeGreaterThan(0);
    for (const list of active.values()) for (const e of list) expect(e.issued).not.toMatch(/^1900/);
  });

  it("joins stations, status and active events", () => {
    const stations = parseStations(sites, parseStationIdMap(ids), parseActiveEvents(events));
    expect(stations.length).toBe(90);
    const tj = stations.find((s) => s.stationId === "IB-030")!;
    expect(tj.name).toMatch(/Tijuana/i);
    expect(tj.status).toBe("closed");
    expect(tj.lat).toBeCloseTo(32.555, 2);
    const coronado = stations.find((s) => s.stationId === "EH-050")!;
    expect(coronado.status).toBe("closed");
    expect(coronado.activeEvents[0].type).toBe("Closure");
    const open = stations.filter((s) => s.status === "open");
    expect(open.length).toBeGreaterThan(50);
  });

  it("rejects stale api versions loudly", () => {
    expect(() =>
      parseStations({ versionInfo: { hasApiVersionChanged: true }, data: { List: { List: [] } } }, new Map(), new Map()),
    ).toThrow(/stale/);
  });
});
