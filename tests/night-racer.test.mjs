import { describe, expect, it } from "vitest";
import {
  NIGHT_CARS,
  NIGHT_EVENTS,
  NIGHT_ROUTE,
  NIGHT_TIME_LIMIT,
  nightRoadRoute,
  nightRouteDistance,
  nightTurnPrompt,
  nightCarStats,
  nightEventUnlocked,
  nightRacePayout,
  nightUpgradeCost,
} from "../src/night-racer.ts";

describe("Neon Coast Nights rules", () => {
  it("awards lower payouts for lower positions and rejects invalid results", () => {
    expect(nightRacePayout(1000, 1)).toBe(1000);
    expect(nightRacePayout(1000, 2)).toBe(600);
    expect(nightRacePayout(1000, 3)).toBe(350);
    expect(() => nightRacePayout(1000, 0)).toThrow();
  });
  it("prices successive upgrades and improves the corresponding stats", () => {
    expect(nightUpgradeCost(0)).toBe(500);
    expect(nightUpgradeCost(4)).toBe(2500);
    expect(() => nightUpgradeCost(5)).toThrow();
    const stock = { engine: 0, turbo: 0, tyres: 0, brakes: 0, armour: 0 };
    const upgraded = nightCarStats(NIGHT_CARS[0], {
      engine: 1,
      turbo: 1,
      tyres: 1,
      brakes: 1,
      armour: 1,
    });
    const base = nightCarStats(NIGHT_CARS[0], stock);
    for (const key of ["speed", "acceleration", "handling", "braking", "nitro", "armour"])
      expect(upgraded[key]).toBeGreaterThan(base[key]);
  });
  it("unlocks events at their reputation thresholds", () => {
    const event = NIGHT_EVENTS[1];
    expect(nightEventUnlocked(event, event.reputation - 1)).toBe(false);
    expect(nightEventUnlocked(event, event.reputation)).toBe(true);
    expect(nightEventUnlocked(NIGHT_EVENTS[0], 0)).toBe(true);
  });
});

describe("night racing navigation", () => {
  it("routes between streets via grid intersections instead of cutting through blocks", () => {
    const path = nightRoadRoute({ x: 0, z: 12 }, { x: -120, z: -120 });
    expect(path[0]).toEqual({ x: 0, z: 12 });
    expect(path.at(-1)).toEqual({ x: -120, z: -120 });
    expect(nightRouteDistance(path)).toBe(252);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      expect(a.x === b.x || a.z === b.z).toBe(true);
      expect((a.x === b.x && a.x % 60 === 0) || (a.z === b.z && a.z % 60 === 0)).toBe(true);
    }
  });
  it("provides turn-by-turn guidance and handles the destination", () => {
    expect(
      nightTurnPrompt([
        { x: 0, z: 0 },
        { x: 0, z: -80 },
        { x: -60, z: -80 },
      ]),
    ).toBe("Turn left in 80 m");
    expect(
      nightTurnPrompt([
        { x: 0, z: 0 },
        { x: 0, z: -80 },
        { x: 60, z: -80 },
      ]),
    ).toBe("Turn right in 80 m");
    expect(nightTurnPrompt(nightRoadRoute({ x: 0, z: 0 }, { x: 0, z: 0 }))).toBe(
      "You have arrived",
    );
    const checkpoint = nightRoadRoute({ x: 0, z: 0 }, { x: 0, z: -60 });
    expect(nightTurnPrompt(checkpoint)).toBe("Continue straight");
    expect(nightTurnPrompt([...checkpoint, { x: -120, z: -60 }])).toBe("Turn left in 60 m");
  });
  it("sets long, connected citywide races with prizes and a generous time trial limit", () => {
    expect(NIGHT_ROUTE.length).toBeGreaterThanOrEqual(10);
    const loop = [...NIGHT_ROUTE, NIGHT_ROUTE[0]];
    for (let i = 1; i < loop.length; i++)
      expect(loop[i].x === loop[i - 1].x || loop[i].z === loop[i - 1].z).toBe(true);
    const length = nightRouteDistance(loop);
    expect(length).toBeGreaterThan(1500);
    for (const event of NIGHT_EVENTS) {
      expect(length * event.laps).toBeGreaterThan(9000);
      expect(event.prize).toBeGreaterThanOrEqual(10000);
    }
    expect(NIGHT_TIME_LIMIT).toBeGreaterThan(480);
  });
});
