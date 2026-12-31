import { describe, expect, it } from "vitest";
import {
  createDescentPattern,
  DEFENSE_TOWERS,
  getDefenseUnitKind,
  getDefenseUpgradeCost,
  getDefenseWaveSize,
  getSlopeUpgradeCost,
  getVaultAiPick,
  getVaultHazard,
  getVaultPickScore,
  PRISM_LEVELS,
  PRISM_MODES,
  SLOPE_UPGRADES,
} from "../src/arcade-minigames.ts";

describe("arcade minigame progression", () => {
  it("runs the Mystery Vault with six outcomes and a growing safe-pick score", () => {
    expect(getVaultHazard(() => 0)).toBe(0);
    expect(getVaultHazard(() => 0.999)).toBe(5);
    expect(getVaultAiPick([1, 3, 5], () => 0.999)).toBe(5);
    expect(getVaultPickScore(1)).toBe(100);
    expect(getVaultPickScore(4)).toBe(175);
    expect(() => getVaultHazard(() => 1)).toThrow();
    expect(() => getVaultAiPick([], () => 0)).toThrow();
    expect(() => getVaultPickScore(0)).toThrow();
  });

  it("starts Neon Descent with a safe lane and keeps each generated pattern passable", () => {
    const firstPattern = createDescentPattern(0);
    expect(firstPattern).toEqual([
      { lane: -110, kind: "barrier" },
      { lane: 0, kind: "crystal" },
    ]);

    for (let index = 0; index < 30; index += 1) {
      const pattern = createDescentPattern(index);
      const barrier = pattern.find((object) => object.kind !== "crystal");
      const crystal = pattern.find((object) => object.kind === "crystal");
      expect(barrier).toBeDefined();
      expect(crystal).toBeDefined();
      expect(barrier?.lane).not.toBe(crystal?.lane);
    }
  });

  it("offers four distinct permanent descent upgrades with rising crystal costs", () => {
    expect(SLOPE_UPGRADES.map(({ id }) => id)).toEqual(["grip", "magnet", "aegis", "flux"]);
    expect(getSlopeUpgradeCost("grip", 0)).toBe(8);
    expect(getSlopeUpgradeCost("grip", 1)).toBe(16);
    expect(getSlopeUpgradeCost("aegis", 2)).toBe(42);
  });

  it("provides campaign progression and multiple Prism Pulse modes", () => {
    expect(PRISM_LEVELS).toHaveLength(6);
    expect(new Set(PRISM_LEVELS.map(({ name }) => name)).size).toBe(PRISM_LEVELS.length);
    expect(PRISM_LEVELS.map(({ distance }) => distance)).toEqual(
      [...PRISM_LEVELS.map(({ distance }) => distance)].sort((a, b) => a - b),
    );
    expect(PRISM_MODES.map(({ id }) => id)).toEqual(["campaign", "endless", "time-trial"]);
  });

  it("scales Nexus Defense into uncapped waves with a varied alien roster", () => {
    expect(getDefenseWaveSize(1)).toBe(12);
    expect(getDefenseWaveSize(10)).toBe(30);
    expect(getDefenseWaveSize(100)).toBe(30);
    expect(getDefenseUnitKind(4, 3)).toBe("brute");
    expect(getDefenseUnitKind(4, 5)).toBe("wraith");
    expect(getDefenseUnitKind(4, 1)).toBe("skitter");
    expect(getDefenseUnitKind(4, 0)).toBe("drone");
    expect(getDefenseUnitKind(5, 11, true)).toBe("boss");
  });

  it("offers five distinct tower roles with capped, increasingly costly upgrades", () => {
    expect(DEFENSE_TOWERS.map(({ kind }) => kind)).toEqual([
      "pulse",
      "frost",
      "cannon",
      "tesla",
      "beacon",
    ]);
    expect(DEFENSE_TOWERS.find(({ kind }) => kind === "tesla")?.upgradeEffect).toContain(
      "chain targets",
    );
    expect(DEFENSE_TOWERS.find(({ kind }) => kind === "beacon")?.damage).toBe(0);
    expect(getDefenseUpgradeCost(1)).toBe(45);
    expect(getDefenseUpgradeCost(4)).toBe(180);
    expect(() => getDefenseUpgradeCost(5)).toThrow();
  });
});
