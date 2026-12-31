import { describe, expect, it } from "vitest";
import {
  ORES,
  SECTORS,
  sectorForLevel,
  levelForMiningXp,
  miningShot,
  collectOre,
  contractReward,
} from "../src/mining-game.ts";

describe("Stellar Prospector rules", () => {
  it("unlocks the outer sectors through mining experience", () => {
    expect([0, 100, 400, 1600].map(levelForMiningXp)).toEqual([1, 2, 3, 5]);
    expect([1, 2, 3, 4, 5].map(sectorForLevel)).toEqual([0, 0, 1, 1, 2]);
    expect(SECTORS).toHaveLength(3);
    expect(ORES.some((ore) => ore.sector === 2 && ore.name === "Ancient artifact")).toBe(true);
  });
  it("scales laser damage with charge, upgrades and hardness", () => {
    expect(miningShot(0, 0, 1)).toBe(0);
    expect(miningShot(2, 0, 1)).toBe(miningShot(1, 0, 1));
    expect(miningShot(1, 1, 1)).toBeGreaterThan(miningShot(1, 0, 1));
    expect(miningShot(1, 0, 2)).toBeLessThan(miningShot(1, 0, 1));
  });
  it("limits collection to cargo space and rewards completed contracts only", () => {
    expect(collectOre(3, 10, 12)).toBe(2);
    expect(collectOre(3, 12, 12)).toBe(0);
    expect(collectOre(3, 15, 12)).toBe(0);
    expect(contractReward(14, 15)).toBe(0);
    expect(contractReward(15, 15)).toBe(675);
  });
});
