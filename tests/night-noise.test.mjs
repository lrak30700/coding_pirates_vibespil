import { describe, expect, it } from "vitest";
import { createFrameMonitor, createNoise, fbm, normalMapFromHeight } from "../src/night-noise.ts";

describe("Neon Coast Nights procedural noise", () => {
  it("is seeded, bounded and tiles at its period", () => {
    const noise = createNoise(7),
      same = createNoise(7),
      other = createNoise(8);
    let differs = false;
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37,
        y = i * 0.91;
      const value = fbm(noise, x, y, 4, 8);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      expect(fbm(same, x, y, 4, 8)).toBe(value);
      expect(fbm(noise, x + 8, y - 8, 4, 8)).toBeCloseTo(value, 10);
      differs ||= fbm(other, x, y, 4, 8) !== value;
    }
    expect(differs).toBe(true);
  });
  it("derives unit normals that lean away from rising height", () => {
    expect([...normalMapFromHeight(new Float32Array(4), 2, 3).slice(0, 4)]).toEqual([
      128, 128, 255, 255,
    ]);
    const ramp = Float32Array.from({ length: 16 }, (_, i) => i % 4);
    const texel = normalMapFromHeight(ramp, 4, 1).slice(4, 8);
    expect(texel[0]).toBeLessThan(128);
    expect(texel[1]).toBe(128);
    expect(() => normalMapFromHeight(ramp, 3, 1)).toThrow();
  });
});

describe("Neon Coast Nights automatic graphics fallback", () => {
  const run = (frame, seconds) => {
    const monitor = createFrameMonitor(1, 2);
    let reports = 0;
    for (let time = 0; time < seconds; time += frame) if (monitor(frame)) reports++;
    return reports;
  };
  it("reports sustained slow frames once and leaves fast machines alone", () => {
    expect(run(0.1, 12)).toBe(1);
    expect(run(1 / 60, 12)).toBe(0);
  });
});
