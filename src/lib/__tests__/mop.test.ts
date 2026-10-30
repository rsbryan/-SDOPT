import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildNowcastUrl, parseOpendapAscii, toRecords, toSite } from "@/lib/sources/mop";
import { transportFromSxy } from "@/lib/model/transport";
import { wrap180 } from "@/lib/geo/angles";

const fx = (f: string) => readFileSync(path.join(__dirname, "../__fixtures__", f), "utf8");
const now = parseOpendapAscii(fx("mop_d0050_nowcast_tail.txt"));
const fc = parseOpendapAscii(fx("mop_d0050_forecast.txt"));

describe("MOP parsing", () => {
  it("reads arrays and scalars from the ascii response", () => {
    expect(now.waveTime.length).toBe(9);
    expect(now.metaShoreNormal[0]).toBeCloseTo(267.48, 1);
    expect(fc.waveSxy.length).toBe(80);
  });

  it("builds records with UTC times and quality flags", () => {
    const r = toRecords(now);
    expect(r[0].time).toBe("2026-09-08T15:00:00Z");
    expect(r[r.length - 1]).toMatchObject({ hs: expect.closeTo(0.88, 1), tp: 10, good: true });
  });

  it("builds the site from metadata", () => {
    const s = toSite(now, "D0050", "IB");
    expect(s.lat).toBeCloseTo(32.577, 2);
    expect(s.depthM).toBe(10);
  });

  it("positive Sxy corresponds to waves from the south side of the shore normal", () => {
    const r = toRecords(fc);
    const normal = fc.metaShoreNormal[0];
    let agree = 0;
    let total = 0;
    for (const x of r) {
      if (Math.abs(x.sxy) < 1e-4) continue;
      total += 1;
      const fromSouthSide = wrap180(x.dm - normal) < 0;
      if (fromSouthSide === x.sxy > 0) agree += 1;
    }
    expect(total).toBeGreaterThan(20);
    expect(agree / total).toBeGreaterThan(0.9);
  });

  it("requests the trailing 24 hours of the nowcast", () => {
    const url = buildNowcastUrl("D0050", 12624);
    expect(url).toContain("waveTime[12600:1:12623]");
    expect(url).toContain("metaShoreNormal");
  });
});

describe("transportFromSxy", () => {
  it("is quiet for zero stress and scales with Sxy", () => {
    expect(transportFromSxy(1, 0).direction).toBe("none");
    const a = transportFromSxy(1, 0.005);
    const b = transportFromSxy(1, 0.01);
    expect(a.direction).toBe("north");
    expect(b.speedMs).toBeCloseTo(2 * a.speedMs, 5);
    expect(transportFromSxy(1, -0.01).direction).toBe("south");
  });

  it("clamps physically impossible stress", () => {
    const e = transportFromSxy(0.5, 10);
    expect(e.sinCosBreaking).toBe(0.5);
    expect(e.speedMs).toBeLessThan(2);
  });

  it("handles a flat sea", () => {
    expect(transportFromSxy(0, 0.01).speedMs).toBe(0);
  });
});
