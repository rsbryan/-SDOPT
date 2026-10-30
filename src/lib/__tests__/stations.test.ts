import { describe, expect, it } from "vitest";
import { daysSince, toPanelStations } from "@/lib/stations";
import type { BeachStation } from "@/lib/sources/beaches";

function station(id: string, lat: number, lon: number, beach: string, issued?: string): BeachStation {
  return {
    id,
    stationId: id,
    beach,
    name: id,
    city: "",
    region: "South",
    lat,
    lon,
    status: issued ? "closed" : "open",
    description: "",
    activeEvents: issued ? [{ type: "Closure", reason: "Sewage", issued }] : [],
  };
}

describe("toPanelStations", () => {
  it("lists cell stations south to north before the rest of the county", () => {
    const out = toPanelStations([
      station("OB", 32.7467, -117.2549, "Ocean Beach"),
      station("CORONADO", 32.6818, -117.1853, "Coronado City Beaches"),
      station("PIER", 32.5787, -117.1332, "Imperial Beach Municipal Beach", "2026-10-06T08:00:00Z"),
      station("BAY", 32.6363, -117.1411, "San Diego Bay"),
    ]);
    expect(out.map((s) => s.id)).toEqual(["PIER", "CORONADO", "BAY", "OB"]);
    expect(out[0].since).toBe("2026-10-06T08:00:00Z");
    expect(out[2].alongKm).toBeNull();
  });
});

describe("daysSince", () => {
  it("counts whole days and never goes negative", () => {
    expect(daysSince("2026-10-06T08:00:00Z", "2026-10-30T20:00:00Z")).toBe(24);
    expect(daysSince("2026-10-31T08:00:00Z", "2026-10-30T20:00:00Z")).toBe(0);
  });
});
