import { describe, expect, it } from "vitest";
import { COAST_LENGTH_KM, coastBetween, pointAlongCoast, projectOntoCoast } from "@/lib/geo/coast";

describe("cell coastline", () => {
  it("runs roughly 28 km from Punta Bandera to Coronado North Beach", () => {
    expect(COAST_LENGTH_KM).toBeGreaterThan(25);
    expect(COAST_LENGTH_KM).toBeLessThan(32);
  });

  it("orders stations south to north along the beach", () => {
    const border = projectOntoCoast(-117.1243, 32.5359).alongKm;
    const pier = projectOntoCoast(-117.1332, 32.5787).alongKm;
    const coronado = projectOntoCoast(-117.1853, 32.6818).alongKm;
    expect(border).toBeLessThan(pier);
    expect(pier).toBeLessThan(coronado);
    expect(pier - border).toBeGreaterThan(4);
    expect(pier - border).toBeLessThan(6);
  });

  it("puts shoreline stations on the line and the offshore outfall off it", () => {
    expect(projectOntoCoast(-117.1332, 32.5787).offsetKm).toBeLessThan(0.1);
    expect(projectOntoCoast(-117.19, 32.53).offsetKm).toBeGreaterThan(4);
  });

  it("round-trips a distance through a point", () => {
    const [lon, lat] = pointAlongCoast(12.3);
    expect(projectOntoCoast(lon, lat).alongKm).toBeCloseTo(12.3, 1);
  });

  it("clamps to the ends", () => {
    const [sLon, sLat] = pointAlongCoast(-5);
    const [nLon, nLat] = pointAlongCoast(COAST_LENGTH_KM + 5);
    expect(sLon).toBeCloseTo(-117.102, 6);
    expect(sLat).toBeCloseTo(32.446, 6);
    expect(nLon).toBeCloseTo(-117.1943, 6);
    expect(nLat).toBeCloseTo(32.6856, 6);
  });

  it("slices the coast between two distances in either order", () => {
    const a = coastBetween(10, 14);
    const b = coastBetween(14, 10);
    expect(a).toEqual(b);
    expect(projectOntoCoast(...a[0]).alongKm).toBeCloseTo(10, 1);
    expect(projectOntoCoast(...a[a.length - 1]).alongKm).toBeCloseTo(14, 1);
  });
});
