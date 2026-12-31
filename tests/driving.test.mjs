import { describe, expect, it } from "vitest";
import {
  CAR_CATALOG,
  createDrivingCar,
  distanceFromTrack,
  DRIVING_TRACKS,
  getCareerRank,
  getRacePosition,
  getRaceRecordReward,
  getRaceReward,
  getRaceXpReward,
  stepDriving,
} from "../src/driving.ts";

describe("Nebula Rally driving model", () => {
  it("provides distinct circuits and starts the car on the selected route", () => {
    expect(DRIVING_TRACKS).toHaveLength(9);
    expect(new Set(DRIVING_TRACKS.map(({ name }) => name)).size).toBe(9);
    const track = DRIVING_TRACKS[1];
    const car = createDrivingCar(track);
    expect(distanceFromTrack(car, track)).toBeLessThan(1);
    expect(car.nitro).toBe(100);
  });

  it("defines rank-gated courses across varied environments and car classes", () => {
    expect(new Set(DRIVING_TRACKS.map(({ environment }) => environment)).size).toBeGreaterThan(3);
    expect(DRIVING_TRACKS.map(({ unlockRank }) => unlockRank)).toEqual([1, 2, 3, 3, 4, 5, 6, 7, 8]);
    expect(CAR_CATALOG).toHaveLength(5);
    expect(CAR_CATALOG[0].price).toBe(0);
    expect(CAR_CATALOG.at(-1).topSpeed).toBeGreaterThan(CAR_CATALOG[0].topSpeed);
  });

  it("accelerates, steers, boosts, and recovers nitro while off throttle", () => {
    const track = DRIVING_TRACKS[0];
    const car = createDrivingCar(track);
    const upgrades = { engine: 0, tires: 0, turbo: 0 };
    stepDriving(
      car,
      { throttle: true, brake: false, steer: 0, boost: true, drift: false },
      0.05,
      track,
      upgrades,
    );
    expect(car.speed).toBeGreaterThan(0);
    expect(car.nitro).toBeLessThan(100);

    const startingHeading = car.heading;
    stepDriving(
      car,
      { throttle: true, brake: false, steer: 1, boost: false, drift: true },
      0.05,
      track,
      upgrades,
    );
    expect(car.heading).toBeGreaterThan(startingHeading);
    expect(car.nitro).toBeGreaterThan(0);
  });

  it("reduces speed when the car leaves the road", () => {
    const track = DRIVING_TRACKS[0];
    const car = { ...createDrivingCar(track), x: 70, y: 80, speed: 220 };
    stepDriving(
      car,
      { throttle: false, brake: false, steer: 0, boost: false, drift: false },
      0.05,
      track,
      { engine: 0, tires: 0, turbo: 0 },
    );
    expect(car.speed).toBeLessThan(220);
  });

  it("calculates race placement and pays podium finishes with performance bonuses", () => {
    expect(getRacePosition(200, 0)).toBe(1);
    expect(getRacePosition(200, 5)).toBe(2);
    expect(getRaceReward(1, 24, 80)).toBe(1052);
    expect(getRaceReward(3, 0, 120)).toBe(350);
    expect(getRaceReward(4, 5000, 10)).toBe(0);
  });

  it("adds a one-time career payout for a new personal-best lap time", () => {
    expect(getRaceRecordReward(75, 0)).toEqual({ credits: 250, xp: 75 });
    expect(getRaceRecordReward(75, 80)).toEqual({ credits: 250, xp: 75 });
    expect(getRaceRecordReward(80, 80)).toEqual({ credits: 0, xp: 0 });
    expect(() => getRaceRecordReward(0, 0)).toThrow();
  });

  it("advances career ranks and awards experience for every finish", () => {
    expect(getCareerRank(0)).toBe(1);
    expect(getCareerRank(299)).toBe(1);
    expect(getCareerRank(300)).toBe(2);
    expect(getRaceXpReward(1, 500)).toBe(267);
    expect(getRaceXpReward(4, 0)).toBe(100);
  });

  it("uses the selected car profile as the base for its upgradeable performance", () => {
    const track = DRIVING_TRACKS[0];
    const upgrades = { engine: 0, tires: 0, turbo: 0 };
    const input = { throttle: true, brake: false, steer: 0, boost: false, drift: false };
    const starter = createDrivingCar(track);
    const hypercar = createDrivingCar(track);
    stepDriving(starter, input, 0.05, track, upgrades, CAR_CATALOG[0]);
    stepDriving(hypercar, input, 0.05, track, upgrades, CAR_CATALOG.at(-1));
    expect(hypercar.speed).toBeGreaterThan(starter.speed);
  });
});
