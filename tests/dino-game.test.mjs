import { describe, expect, it } from "vitest";
import {
  BUILDING_TYPES,
  DINO_LEVELS,
  alertLevel,
  applyBuildingDamage,
  buildingValue,
  comboMultiplier,
  damageAfterArmor,
  dinoLevelForScore,
  generateCityLayout,
  ratingFor,
} from "../src/dino-game.ts";

describe("Rex Rampage rules", () => {
  it("generates deterministic city blocks with clear streets and mixed buildings", () => {
    const city = generateCityLayout(4721);
    expect(city).toEqual(generateCityLayout(4721));
    expect(city).not.toEqual(generateCityLayout(4722));
    expect(city.length).toBeGreaterThanOrEqual(60);
    expect(new Set(city.map((lot) => lot.type))).toEqual(new Set(BUILDING_TYPES));
    for (const lot of city) {
      expect(lot.width).toBeLessThan(24);
      expect(lot.depth).toBeLessThan(24);
      expect(Math.abs(lot.x % 24)).toBe(12);
      expect(Math.abs(lot.z % 24)).toBe(12);
    }
  });
  it("scores taller buildings and evolves at each threshold", () => {
    expect(buildingValue("tower", 30)).toBeGreaterThan(buildingValue("tower", 10));
    for (let i = 1; i < DINO_LEVELS.length; i += 1) {
      expect(dinoLevelForScore(DINO_LEVELS[i].score - 1)).toBe(i - 1);
      expect(dinoLevelForScore(DINO_LEVELS[i].score)).toBe(i);
    }
  });
  it("caps combo and alert, and expires combos", () => {
    expect(comboMultiplier(9, 2)).toBeGreaterThan(1);
    expect(comboMultiplier(100, 2)).toBe(5);
    expect(comboMultiplier(100, 7)).toBe(1);
    expect(alertLevel(0)).toBe(0);
    expect(alertLevel(0.6)).toBe(3);
    expect(alertLevel(2)).toBe(5);
  });
  it("clamps damage and reports a destruction transition only once", () => {
    expect(damageAfterArmor(100, 0.25)).toBe(75);
    expect(damageAfterArmor(-2, 0)).toBe(0);
    expect(damageAfterArmor(100, 2)).toBeCloseTo(10);
    expect(applyBuildingDamage(10, 4)).toEqual({ hp: 6, destroyed: false });
    expect(applyBuildingDamage(10, 20)).toEqual({ hp: 0, destroyed: true });
    expect(applyBuildingDamage(0, 20)).toEqual({ hp: 0, destroyed: false });
  });
  it("rewards score, speed and remaining health in the final rating", () => {
    expect(ratingFor(0, 500, 0)).toBe("C");
    expect(ratingFor(65000, 500, 0)).toBe("S");
    expect(ratingFor(40000, 100, 100)).toBe("A");
  });
});
