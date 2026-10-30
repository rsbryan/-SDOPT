import { describe, expect, it } from "vitest";
import {
  SHORE_SOURCES,
  cellSummary,
  shortBeach,
  cellPosition,
  describeExposure,
  driftKm,
  exposureAt,
  type Transport,
} from "@/lib/model/exposure";

const pier = { lat: 32.5787, lon: -117.1332, beach: "Imperial Beach Municipal Beach" };
const borderField = { lat: 32.5359, lon: -117.1243, beach: "Border Field State Park" };
const estuaryMouth = { lat: 32.5551, lon: -117.1293, beach: "Tijuana Slough National Wildlife Refuge" };
const coronado = { lat: 32.6818, lon: -117.1853, beach: "Coronado City Beaches" };
const bayside = { lat: 32.6363, lon: -117.1411, beach: "San Diego Bay" };
const oceanBeach = { lat: 32.7467, lon: -117.2549, beach: "Ocean Beach" };

const north: Transport = { direction: "north", speedMs: 0.3 };
const south: Transport = { direction: "south", speedMs: -0.3 };
const still: Transport = { direction: "none", speedMs: 0.02 };

describe("shore sources", () => {
  it("keeps Punta Bandera and the river mouth, drops the offshore outfall", () => {
    expect(SHORE_SOURCES.map((s) => s.id)).toEqual(["punta-bandera", "tj-river"]);
  });
});

describe("cellPosition", () => {
  it("places open-coast stations in the cell", () => {
    expect(cellPosition(pier)).not.toBeNull();
    expect(cellPosition(coronado)).not.toBeNull();
  });

  it("leaves bay-side and northern stations out", () => {
    expect(cellPosition(bayside)).toBeNull();
    expect(cellPosition(oceanBeach)).toBeNull();
  });
});

describe("driftKm", () => {
  it("converts speed over the horizon to distance, ignoring sign", () => {
    expect(driftKm(0.3)).toBeCloseTo(12.96);
    expect(driftKm(-0.3)).toBeCloseTo(12.96);
    expect(driftKm(0.3, 1)).toBeCloseTo(1.08);
  });
});

describe("exposureAt", () => {
  it("puts Imperial Beach downstream of the river in northward transport", () => {
    const e = exposureAt(cellPosition(pier), north);
    expect(e.kind).toBe("downstream");
    if (e.kind !== "downstream") return;
    expect(e.source.id).toBe("tj-river");
    expect(e.distanceKm).toBeGreaterThan(2);
    expect(e.distanceKm).toBeLessThan(4);
    expect(e.distanceKm).toBeLessThan(e.reachKm);
  });

  it("clears Imperial Beach in southward transport", () => {
    expect(exposureAt(cellPosition(pier), south)).toEqual({ kind: "clear", direction: "south" });
  });

  it("puts Border Field downstream of Punta Bandera going north and of the river going south", () => {
    const n = exposureAt(cellPosition(borderField), north);
    const s = exposureAt(cellPosition(borderField), south);
    expect(n.kind === "downstream" && n.source.id).toBe("punta-bandera");
    expect(s.kind === "downstream" && s.source.id).toBe("tj-river");
  });

  it("treats the estuary mouth station as at the source", () => {
    expect(exposureAt(cellPosition(estuaryMouth), north).kind).toBe("atSource");
  });

  it("reports slack transport with the nearest source", () => {
    const e = exposureAt(cellPosition(pier), still);
    expect(e.kind === "slack" && e.nearest.id).toBe("tj-river");
  });

  it("marks stations outside the cell", () => {
    expect(exposureAt(null, north)).toEqual({ kind: "outside" });
  });

  it("distinguishes a beach inside the drift reach from one beyond it", () => {
    const slow: Transport = { direction: "north", speedMs: 0.06 };
    const e = exposureAt(cellPosition(coronado), slow);
    expect(e.kind).toBe("downstream");
    expect(describeExposure(e, slow).title).toMatch(/beyond/);
    expect(describeExposure(exposureAt(cellPosition(pier), north), north).title).toBe("In the drift path");
  });
});

describe("describeExposure", () => {
  it("never claims a beach is safe", () => {
    const cases: Transport[] = [north, south, still];
    for (const t of cases) {
      for (const s of [pier, borderField, estuaryMouth, coronado, oceanBeach]) {
        const copy = describeExposure(exposureAt(cellPosition(s), t), t);
        expect(`${copy.title} ${copy.detail}`).not.toMatch(/\bsafe\b|\bclean\b/i);
      }
    }
  });
});

describe("cellSummary", () => {
  const stations = [pier, borderField, coronado].map((s) => ({ beach: s.beach, alongKm: cellPosition(s)! }));

  it("names the furthest beach the river's drift reaches", () => {
    const copy = cellSummary({ direction: "north", speedMs: 0.1 }, stations);
    expect(copy.title).toBe("Drifting north at 0.4 km/h");
    expect(copy.detail).toContain("as far as Imperial Beach");
  });

  it("says when the drift falls short of every beach", () => {
    expect(cellSummary({ direction: "north", speedMs: 0.051 }, stations).detail).toContain("short of the next sampled beach");
  });

  it("points south drift away from Imperial Beach", () => {
    expect(cellSummary(south, stations).detail).toContain("away from Imperial Beach");
  });

  it("calls slack transport still", () => {
    expect(cellSummary(still, stations).title).toBe("The surfzone is nearly still");
  });

  it("shortens county beach names for prose", () => {
    expect(shortBeach("Imperial Beach Municipal Beach")).toBe("Imperial Beach");
    expect(shortBeach("Tijuana Slough National Wildlife Refuge")).toBe("Tijuana Slough");
    expect(shortBeach("Ocean Beach")).toBe("Ocean Beach");
  });
});
