import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseJustdar, type WaveSpectrum } from "@/lib/sources/cdip";
import { approachAngleDeg, estimateLongshore } from "@/lib/model/longshore";

const raw = readFileSync(path.join(__dirname, "../__fixtures__/cdip191_sp.txt"), "utf8");

function monoSpectrum(hs: number, tp: number, fromDeg: number): WaveSpectrum {
  const m0 = (hs / 4) ** 2;
  return {
    stationId: "t", stationName: "t", time: "2026-01-01T00:00:00Z",
    hs, tp, dp: fromDeg, ta: tp, depthM: null,
    bands: [{ freq: 1 / tp, bandwidth: 0.01, energy: m0 / 0.01, meanDir: fromDeg, a1: 0, b1: 0, a2: 0, b2: 0 }],
    source: { url: "t" },
  };
}

describe("approachAngleDeg", () => {
  it("is positive for waves from the south side of a WSW-facing beach", () => {
    expect(approachAngleDeg(190, 250)).toBeCloseTo(60);
    expect(approachAngleDeg(290, 250)).toBeCloseTo(-40);
    expect(approachAngleDeg(250, 250)).toBeCloseTo(0);
  });
});

describe("estimateLongshore", () => {
  it("drives northward flow for south swell", () => {
    const e = estimateLongshore(monoSpectrum(1.5, 14, 190), 250);
    expect(e.direction).toBe("north");
    expect(e.speedMs).toBeGreaterThan(0.1);
    expect(e.alphaBreakingDeg).toBeLessThan(e.alphaEquivalentDeg);
    expect(e.breakerHeightM).toBeGreaterThan(1.5);
  });

  it("drives southward flow for NW swell", () => {
    const e = estimateLongshore(monoSpectrum(1.5, 10, 295), 250);
    expect(e.direction).toBe("south");
    expect(e.speedMs).toBeLessThan(-0.1);
  });

  it("is quiet for shore-normal waves and empty for offshore-directed energy", () => {
    expect(estimateLongshore(monoSpectrum(1.5, 12, 250), 250).direction).toBe("none");
    const offshore = estimateLongshore(monoSpectrum(1.5, 12, 70), 250);
    expect(offshore.direction).toBe("none");
    expect(offshore.onshoreEnergyFraction).toBe(0);
  });

  it("scales speed with wave height", () => {
    const small = estimateLongshore(monoSpectrum(0.8, 14, 190), 250);
    const big = estimateLongshore(monoSpectrum(2.0, 14, 190), 250);
    expect(big.speedMs).toBeGreaterThan(small.speedMs * 1.3);
  });

  it("handles a real bimodal spectrum from Point Loma South", () => {
    const e = estimateLongshore(parseJustdar(raw, "191", "t"), 250);
    expect(e.onshoreEnergyFraction).toBeGreaterThan(0.5);
    expect(Number.isFinite(e.speedMs)).toBe(true);
    expect(Math.abs(e.speedMs)).toBeLessThan(2);
  });
});
