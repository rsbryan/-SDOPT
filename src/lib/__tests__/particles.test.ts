import { describe, expect, it } from "vitest";
import { ParticleSystem, sampleField, sampleableQuads } from "@/lib/particles";
import type { CurrentGrid } from "@/lib/sources/hfradar";

function uniformGrid(u: number, v: number): CurrentGrid {
  const lats = [32.5, 32.51, 32.52];
  const lons = [-117.3, -117.29, -117.28];
  const n = lats.length * lons.length;
  return { time: "t", lats, lons, u: new Array(n).fill(u), v: new Array(n).fill(v), resolutionKm: 1, source: { dataset: "t", url: "t" } };
}

describe("sampleField", () => {
  it("interpolates inside and returns null outside", () => {
    const g = uniformGrid(0.2, -0.1);
    expect(sampleField(g, -117.295, 32.505)).toEqual({ u: 0.2, v: -0.1 });
    expect(sampleField(g, -117.4, 32.505)).toBeNull();
    expect(sampleField(g, -117.295, 32.6)).toBeNull();
  });

  it("returns null when a surrounding cell is missing", () => {
    const g = uniformGrid(0.2, 0);
    g.u[4] = NaN;
    expect(sampleField(g, -117.295, 32.505)).toBeNull();
    expect(sampleField(g, -117.285, 32.515)).toBeNull();
    expect(sampleField(g, -117.2905, 32.5005)).toBeNull();
  });

  it("preserves missing-data boundaries after JSON serialization", () => {
    const g = uniformGrid(0.2, 0);
    g.u[4] = NaN;
    g.v[4] = NaN;
    const received = JSON.parse(JSON.stringify(g));
    expect(sampleField(received, -117.295, 32.505)).toBeNull();
  });

  it("blends linearly between cells", () => {
    const g = uniformGrid(0, 0);
    g.u[0] = 1;
    const mid = sampleField(g, -117.295, 32.5)!;
    expect(mid.u).toBeCloseTo(0.5);
  });
});

describe("sampleableQuads", () => {
  it("counts only squares with data at every corner", () => {
    const g = uniformGrid(0.1, 0);
    expect(sampleableQuads(g)).toBe(4);
    g.u[0] = null;
    expect(sampleableQuads(g)).toBe(3);
    g.v[4] = NaN;
    expect(sampleableQuads(g)).toBe(0);
  });
});

describe("ParticleSystem", () => {
  it("moves particles east by the right distance in a uniform field", () => {
    const g = uniformGrid(0.1, 0);
    let seed = 0.3;
    const random = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const ps = new ParticleSystem(g, { count: 10, maxAgeSeconds: 1e6, random });
    const before = Array.from(ps.lon);
    ps.step(1000);
    for (let i = 0; i < ps.count; i++) {
      const moved = (ps.lon[i] - before[i]) * 111320 * Math.cos((ps.lat[i] * Math.PI) / 180);
      if (ps.speed[i] > 0) expect(moved).toBeCloseTo(100, 0);
    }
  });

  it("only spawns inside squares with data at every corner", () => {
    const g = uniformGrid(0.1, 0);
    // Knock out the north-east corner, leaving only the south-west square whole.
    for (const k of [2, 5, 6, 7, 8]) { g.u[k] = NaN; g.v[k] = NaN; }
    const ps = new ParticleSystem(g, { count: 50, maxAgeSeconds: 3600 });
    for (let i = 0; i < ps.count; i++) {
      expect(ps.lon[i]).toBeGreaterThanOrEqual(g.lons[0]);
      expect(ps.lon[i]).toBeLessThanOrEqual(g.lons[1]);
      expect(ps.lat[i]).toBeGreaterThanOrEqual(g.lats[0]);
      expect(ps.lat[i]).toBeLessThanOrEqual(g.lats[1]);
    }
  });

  it("respawns inside the spawn bounds once they are set", () => {
    const g = uniformGrid(0, 0);
    const ps = new ParticleSystem(g, { count: 40, maxAgeSeconds: 10 });
    ps.setSpawnBounds({ minLon: g.lons[1] + 0.001, maxLon: g.lons[2], minLat: g.lats[1] + 0.001, maxLat: g.lats[2] });
    ps.step(20);
    ps.step(1);
    for (let i = 0; i < ps.count; i++) {
      expect(ps.lon[i]).toBeGreaterThanOrEqual(g.lons[1]);
      expect(ps.lat[i]).toBeGreaterThanOrEqual(g.lats[1]);
    }
  });

  it("keeps particles off the land when told where the water is", () => {
    const g = uniformGrid(1, 0);
    const shore = g.lons[1];
    const ps = new ParticleSystem(g, { count: 30, maxAgeSeconds: 1e6, fadeSeconds: 100, isWater: (lon) => lon < shore });
    for (let i = 0; i < ps.count; i++) expect(ps.lon[i]).toBeLessThan(shore);
    // 1 m/s east for long enough to cross the whole grid, were the shore not there.
    for (let step = 0; step < 300; step++) ps.step(10);
    const stepKm = 0.01;
    for (let i = 0; i < ps.count; i++) expect(ps.lon[i]).toBeLessThan(shore + stepKm / 90);
  });

  it("moves the water faster under a time scale without ageing it faster", () => {
    const mk = () => new ParticleSystem(uniformGrid(0.0001, 0), { count: 1, maxAgeSeconds: 1e6, random: () => 0.5 });
    const plain = mk();
    const start = plain.lon[0];
    plain.step(100);
    const scaled = mk();
    scaled.step(10, 10);
    expect(scaled.lon[0] - start).toBeCloseTo(plain.lon[0] - start, 12);
  });

  it("throws on an empty grid", () => {
    const g = uniformGrid(NaN, NaN);
    expect(() => new ParticleSystem(g, { count: 1, maxAgeSeconds: 3600 })).toThrow(/no valid/);
  });

  it("treats null cells received from the API as missing", () => {
    const g = uniformGrid(0.1, 0);
    for (const k of [2, 5, 6, 7, 8]) { g.u[k] = null; g.v[k] = null; }
    const ps = new ParticleSystem(g, { count: 20, maxAgeSeconds: 3600 });
    for (let i = 0; i < ps.count; i++) {
      expect(ps.lon[i]).toBeLessThanOrEqual(g.lons[1]);
      expect(ps.lat[i]).toBeLessThanOrEqual(g.lats[1]);
    }
  });
});

describe("ParticleSystem lifetime", () => {
  it("ages in simulated seconds, not in steps", () => {
    const g = uniformGrid(0.0001, 0);
    let seed = 0.7;
    const random = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const ps = new ParticleSystem(g, { count: 1, maxAgeSeconds: 100, random });
    const start = ps.lon[0];
    // Two steps totalling 60 s stay within the lifetime, so the particle moves.
    ps.step(30);
    ps.step(30);
    expect(ps.lon[0]).not.toBe(start);
    const beforeExpiry = ps.lon[0];
    // One more step crosses 100 s and forces a respawn, which resets speed.
    ps.step(60);
    ps.step(1);
    expect(ps.speed[0] === 0 || ps.lon[0] !== beforeExpiry).toBe(true);
  });

  it("advances a fixed distance for a given elapsed time regardless of step count", () => {
    const g = uniformGrid(0.25, 0);
    // A constant draw pins the spawn cell and puts the initial age at half the
    // lifetime, so neither system respawns during the comparison.
    const mk = () => new ParticleSystem(g, { count: 1, maxAgeSeconds: 1e6, random: () => 0.5 });
    const coarse = mk();
    const start = coarse.lon[0];
    coarse.step(120);
    const fine = mk();
    expect(fine.lon[0]).toBe(start);
    for (let i = 0; i < 4; i++) fine.step(30);
    expect(fine.lon[0]).toBeCloseTo(coarse.lon[0], 12);
    expect(coarse.lon[0]).toBeGreaterThan(start);
  });
});

describe("ParticleSystem trails and fades", () => {
  const opts = { count: 1, maxAgeSeconds: 1000, fadeSeconds: 100, trailLength: 3, trailIntervalSeconds: 10, random: () => 0.5 };

  it("records past positions newest first and caps the trail length", () => {
    const ps = new ParticleSystem(uniformGrid(0.0001, 0), opts);
    const visited: number[] = [];
    for (let i = 0; i < 5; i++) {
      visited.push(ps.lon[0]);
      ps.step(10);
    }
    expect(ps.trailCount[0]).toBe(3);
    const newest = (ps.trailHead - 1 + ps.trailLength) % ps.trailLength;
    const oldest = ps.trailHead % ps.trailLength;
    expect(ps.trailLon[newest]).toBe(visited[4]);
    expect(ps.trailLon[oldest]).toBe(visited[2]);
    expect(ps.lon[0]).toBeGreaterThan(visited[4]);
  });

  it("only records once the trail interval has elapsed", () => {
    const ps = new ParticleSystem(uniformGrid(0.0001, 0), opts);
    ps.step(4);
    ps.step(4);
    expect(ps.trailCount[0]).toBe(0);
    ps.step(4);
    expect(ps.trailCount[0]).toBe(1);
  });

  it("fades in from spawn and out before the lifetime ends", () => {
    // A constant 0.5 draw starts the particle at half its lifetime: fully opaque.
    const ps = new ParticleSystem(uniformGrid(0.0001, 0), opts);
    ps.step(1);
    expect(ps.alpha[0]).toBe(1);
    ps.step(449);
    expect(ps.alpha[0]).toBeCloseTo(0.5);
    ps.step(60);
    // Past its lifetime: the next step respawns it at age zero, invisible.
    ps.step(1);
    expect(ps.alpha[0]).toBe(0);
    expect(ps.trailCount[0]).toBe(0);
    ps.step(50);
    expect(ps.alpha[0]).toBeCloseTo(0.5);
  });

  it("holds a particle that leaves the coverage and fades it out instead of dropping it", () => {
    // 1 m/s east crosses the 2 km wide grid well inside the lifetime.
    const ps = new ParticleSystem(uniformGrid(1, 0), { ...opts, maxAgeSeconds: 1e6, fadeSeconds: 1000 });
    for (let i = 0; i < 400 && sampleField(uniformGrid(1, 0), ps.lon[0], ps.lat[0]); i++) ps.step(10);
    const edge = ps.lon[0];
    ps.step(10);
    expect(ps.lon[0]).toBe(edge);
    expect(ps.alpha[0]).toBeGreaterThan(0.9);
    ps.step(500);
    expect(ps.lon[0]).toBe(edge);
    expect(ps.alpha[0]).toBeLessThan(0.55);
  });
});
