import { describe, expect, it } from "vitest";
import {
  getCityCheckpoint,
  getMazeGhostMove,
  getSnakeFoodPosition,
  getSnakeFoodReward,
  getSportsResult,
  getSportsMedal,
  isCityBlocked,
  isMazeWall,
} from "../src/library-games.ts";
import {
  advanceSportsSimulation,
  getGolfHole,
  getShotVelocity,
  getSportsDifficulty,
} from "../src/sports-games.ts";
import {
  reloadWesternAmmo,
  WESTERN_TOWNS,
  WESTERN_WEAPONS,
  westernRaiseWanted,
  westernRobberyReward,
  westernRoadDistance,
  westernTargetDistance,
  westernTerrainHeight,
  westernTownLots,
  WESTERN_ROADS,
} from "../src/western-game.ts";

describe("library game rules", () => {
  it("cycles through the city route and rejects invalid checkpoint indexes", () => {
    expect(getCityCheckpoint(0, 3)).toBe(1);
    expect(getCityCheckpoint(2, 3)).toBe(0);
    expect(() => getCityCheckpoint(3, 3)).toThrow();
    expect(() => getCityCheckpoint(0, 0)).toThrow();
  });

  describe("western frontier rules", () => {
    it("places towns on level terrain while retaining hills between them", () => {
      for (const town of WESTERN_TOWNS) {
        expect(westernTerrainHeight(town.x, town.z)).toBeCloseTo(0);
      }
      let tallest = 0;
      for (let x = -900; x <= 900; x += 60) {
        for (let z = -900; z <= 900; z += 60)
          tallest = Math.max(tallest, Math.abs(westernTerrainHeight(x, z)));
      }
      expect(tallest).toBeGreaterThan(8);
    });

    it("keeps roads flat and connects every town", () => {
      const middle = WESTERN_ROADS[0][6];
      expect(westernRoadDistance(middle.x, middle.z)).toBeCloseTo(0);
      expect(westernTerrainHeight(middle.x, middle.z)).toBeCloseTo(0);
      for (const town of WESTERN_TOWNS) expect(westernRoadDistance(town.x, town.z)).toBeLessThan(1);
    });

    it("gives every town four enterable stores that pay more under heat", () => {
      for (const town of WESTERN_TOWNS) {
        const kinds = westernTownLots(town).map((lot) => lot.kind);
        for (const kind of ["general", "saloon", "bank", "gunsmith"]) expect(kinds).toContain(kind);
      }
      expect(westernRobberyReward("bank", 0)).toBeGreaterThan(westernRobberyReward("general", 0));
      expect(westernRobberyReward("general", 4)).toBeGreaterThan(
        westernRobberyReward("general", 0),
      );
      expect(westernRaiseWanted(0, "bank")).toBe(2);
      expect(westernRaiseWanted(5, "saloon")).toBe(5);
    });

    it("only hits targets ahead, inside the aiming cone and weapon range", () => {
      const origin = { x: 0, z: 0 };
      expect(westernTargetDistance(origin, 0, { x: 0, z: -30 }, 50)).toBe(30);
      expect(westernTargetDistance(origin, 0, { x: 0, z: 10 }, 50)).toBeNull();
      expect(westernTargetDistance(origin, 0, { x: 15, z: -30 }, 50)).toBeNull();
      expect(westernTargetDistance(origin, 0, { x: 0, z: -60 }, 50)).toBeNull();
      expect(westernTargetDistance(origin, Math.PI / 2, { x: 30, z: 0 }, 50)).toBeCloseTo(30);
      expect(new Set(WESTERN_WEAPONS.map((weapon) => weapon.name)).size).toBe(4);
    });

    it("reloads only available reserve ammunition", () => {
      expect(reloadWesternAmmo(2, 8, 6)).toEqual({ loaded: 6, reserve: 4 });
      expect(reloadWesternAmmo(2, 1, 6)).toEqual({ loaded: 3, reserve: 0 });
      expect(reloadWesternAmmo(6, 8, 6)).toEqual({ loaded: 6, reserve: 8 });
    });
  });

  it("increments sports scores only for successful shots", () => {
    expect(getSportsResult(2, true)).toBe(3);
    expect(getSportsResult(2, false)).toBe(2);
    expect(() => getSportsResult(-1, true)).toThrow();
    expect(() => getSportsResult(1.5, true)).toThrow();
  });

  it("awards sports medals at the correct challenge thresholds", () => {
    expect(getSportsMedal(2)).toBe("practice");
    expect(getSportsMedal(3)).toBe("bronze");
    expect(getSportsMedal(5)).toBe("silver");
    expect(getSportsMedal(8)).toBe("gold");
  });

  it("blocks city movement inside buildings but leaves streets open", () => {
    const blocks = [{ x: 0, z: 0, halfWidth: 3, halfDepth: 4 }];
    expect(isCityBlocked({ x: 1, z: 2 }, blocks)).toBe(true);
    expect(isCityBlocked({ x: 4, z: 2 }, blocks)).toBe(false);
  });

  it("finds unoccupied Snake food cells and reports a full board", () => {
    expect(getSnakeFoodPosition(0, 2, 2, [{ x: 1, y: 0 }])).toEqual({ x: 0, y: 1 });
    expect(
      getSnakeFoodPosition(0, 2, 2, [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ]),
    ).toBeNull();
    expect(() => getSnakeFoodPosition(0, 0, 2, [])).toThrow();
  });

  it("rewards every fifth Snake spark with extra points and growth", () => {
    expect(getSnakeFoodReward(1)).toEqual({ points: 10, growth: 1, golden: false });
    expect(getSnakeFoodReward(5)).toEqual({ points: 50, growth: 2, golden: true });
    expect(() => getSnakeFoodReward(0)).toThrow();
  });

  it("keeps Maze movement inside the defined paths", () => {
    const layout = ["###", "#.#", "###"];
    expect(isMazeWall(layout, { x: 1, y: 1 })).toBe(false);
    expect(isMazeWall(layout, { x: 0, y: 1 })).toBe(true);
    expect(isMazeWall(layout, { x: 3, y: 1 })).toBe(true);
  });

  it("makes the Maze drone chase normally and retreat while stunned", () => {
    const player = { x: 5, y: 5 };
    const options = [
      { x: 4, y: 5 },
      { x: 8, y: 5 },
    ];
    expect(getMazeGhostMove(options, player, false)).toEqual({ x: 4, y: 5 });
    expect(getMazeGhostMove(options, player, true)).toEqual({ x: 8, y: 5 });
    expect(getMazeGhostMove([], player, false)).toBeNull();
  });
});

describe("sports shot rules", () => {
  it("advances slow frames in small physics steps without catching up an entire suspended tab", () => {
    const steps = [];
    advanceSportsSimulation(0.6, (dt) => steps.push(dt));
    expect(steps.reduce((total, dt) => total + dt, 0)).toBeCloseTo(0.6);
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.025);

    let elapsed = 0;
    advanceSportsSimulation(10, (dt) => {
      elapsed += dt;
    });
    expect(elapsed).toBeCloseTo(1);
  });

  it("ramps difficulty every three attempts and caps at level four", () => {
    expect(getSportsDifficulty(1).level).toBe(0);
    expect(getSportsDifficulty(4).keeperSpeed).toBeGreaterThan(getSportsDifficulty(1).keeperSpeed);
    expect(getSportsDifficulty(10).level).toBe(3);
    expect(() => getSportsDifficulty(0)).toThrow();
  });

  it("lands an ideal-power shot on target and misses with weak or strong power", () => {
    const from = { x: 0, y: 0.5, z: 10 };
    const target = { x: 2, y: 3, z: -30 };
    const landing = (power) => {
      const v = getShotVelocity(from, target, 32, 16, power);
      const t = (target.z - from.z) / v.z;
      return { x: from.x + v.x * t, y: from.y + v.y * t - 8 * t * t };
    };
    expect(landing(0.5).y).toBeCloseTo(3, 5);
    expect(landing(0.5).x).toBeCloseTo(2, 5);
    expect(landing(0.2).y).toBeLessThan(landing(0.5).y);
    expect(landing(0.9).y).toBeGreaterThan(landing(0.5).y);
  });

  it("builds golf holes that get harder with hazards", () => {
    expect(getGolfHole(0).ponds).toHaveLength(0);
    expect(getGolfHole(7).ponds.length).toBeGreaterThan(0);
    expect(getGolfHole(3).pos.z).toBeLessThan(0);
  });
});
