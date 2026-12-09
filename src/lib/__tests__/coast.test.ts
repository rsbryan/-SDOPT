import { describe, expect, it } from "vitest";
import { COAST_LENGTH_KM, coastBetween, pointAlongCoast, pointOffshore, projectOntoCoast } from "@/lib/geo/coast";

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
    expect(sLon).toBeCloseTo(-117.1075, 6);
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

describe("pointOffshore", () => {
  it("sits the asked distance from the coast, on the ocean side", () => {
    for (const alongKm of [0, 5, 12.3, 20, COAST_LENGTH_KM]) {
      const [lon, lat] = pointOffshore(alongKm, 0.5);
      const [coastLon] = pointAlongCoast(alongKm);
      expect(lon).toBeLessThan(coastLon);
      expect(projectOntoCoast(lon, lat).offsetKm).toBeGreaterThan(0.4);
      expect(projectOntoCoast(lon, lat).offsetKm).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it("is the coast itself at zero distance", () => {
    expect(pointOffshore(10, 0)).toEqual(pointAlongCoast(10));
  });
});
