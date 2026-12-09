import { describe, expect, it } from "vitest";
import { COAST_LENGTH_KM } from "@/lib/geo/coast";
import { DRIFT_HOURS, driftKm } from "@/lib/model/exposure";
import { PLUME_LIFETIME_SECONDS, PlumeSystem } from "@/lib/plume";

function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}

const MID_COAST = [{ alongKm: COAST_LENGTH_KM / 2 }];
const HOUR = 3600;

describe("PlumeSystem", () => {
  it("lives for the drift horizon", () => {
    expect(PLUME_LIFETIME_SECONDS).toBe(DRIFT_HOURS * HOUR);
  });

  it("carries parcels north of the source when transport is northward", () => {
    const plume = new PlumeSystem(MID_COAST, { direction: "north", speedMs: 0.3 }, { perSource: 400, random: seeded(0.4) });
    for (let i = 0; i < 30; i++) plume.step(HOUR / 4);
    const mean = plume.alongKm.reduce((a, b) => a + b, 0) / plume.count;
    expect(mean).toBeGreaterThan(MID_COAST[0].alongKm + 1);
  });

  it("carries parcels south of the source when transport is southward", () => {
    const plume = new PlumeSystem(MID_COAST, { direction: "south", speedMs: -0.3 }, { perSource: 400, random: seeded(0.4) });
    for (let i = 0; i < 30; i++) plume.step(HOUR / 4);
    const mean = plume.alongKm.reduce((a, b) => a + b, 0) / plume.count;
    expect(mean).toBeLessThan(MID_COAST[0].alongKm - 1);
  });

  it("never outruns the drift band by more than its spread", () => {
    const speedMs = 0.1;
    const plume = new PlumeSystem(MID_COAST, { direction: "north", speedMs }, { perSource: 400, random: seeded(0.9) });
    for (let i = 0; i < 200; i++) plume.step(HOUR / 4);
    const furthest = Math.max(...plume.alongKm) - MID_COAST[0].alongKm;
    // Three standard deviations of the 0.8 km alongshore spread.
    expect(furthest).toBeLessThan(driftKm(speedMs) + 2.4);
  });

  it("stays pooled around the source when the surfzone is still", () => {
    const plume = new PlumeSystem(MID_COAST, { direction: "none", speedMs: 0 }, { perSource: 400, random: seeded(0.2) });
    for (let i = 0; i < 100; i++) plume.step(HOUR / 4);
    for (let i = 0; i < plume.count; i++) {
      expect(Math.abs(plume.alongKm[i] - MID_COAST[0].alongKm)).toBeLessThan(3.2);
    }
  });

  it("keeps every parcel on the coast, in the water, with a valid opacity", () => {
    const sources = [{ alongKm: 0 }, { alongKm: COAST_LENGTH_KM }];
    const plume = new PlumeSystem(sources, { direction: "south", speedMs: -0.5 }, { perSource: 100, random: seeded(0.6) });
    for (let i = 0; i < 100; i++) {
      plume.step(HOUR / 4);
      for (let k = 0; k < plume.count; k++) {
        expect(plume.alongKm[k]).toBeGreaterThanOrEqual(0);
        expect(plume.alongKm[k]).toBeLessThanOrEqual(COAST_LENGTH_KM);
        expect(plume.offshoreKm[k]).toBeGreaterThan(0);
        expect(plume.alpha[k]).toBeGreaterThanOrEqual(0);
        expect(plume.alpha[k]).toBeLessThanOrEqual(1);
      }
    }
  });
});
