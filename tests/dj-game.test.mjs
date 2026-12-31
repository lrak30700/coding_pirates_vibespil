import { describe, expect, it } from "vitest";
import {
  SONGS,
  SET_BEATS,
  beatToSeconds,
  buildChart,
  comboMultiplier,
  gradeFor,
  grooveTier,
  judgeTiming,
  laneNote,
  listenersDelta,
  scoreForHit,
} from "../src/dj-game.ts";

describe("DJ rules", () => {
  it("judges timing symmetrically and tightens windows with difficulty", () => {
    expect(judgeTiming(35, "hard")).toBe("perfect");
    expect(judgeTiming(-90, "hard")).toBe("good");
    expect(judgeTiming(160, "normal")).toBe("miss");
    expect(judgeTiming(160, "easy")).toBe("good");
  });
  it("rewards combos, gates groove and bounds listener losses", () => {
    expect(comboMultiplier(1000)).toBe(8);
    expect(scoreForHit("perfect", 20)).toBe(3000);
    expect(scoreForHit("miss", 20)).toBe(0);
    expect(grooveTier(40, 100)).toBe(5);
    expect(grooveTier(40, 20)).toBe(1);
    expect(listenersDelta(2, "miss", 0, 1)).toBe(-2);
    expect(listenersDelta(9999, "perfect", 5, 1)).toBe(0);
  });
  it("builds reproducible, ordered charts with lane gaps including holds", () => {
    for (const song of SONGS)
      for (const difficulty of ["easy", "normal", "hard"]) {
        const chart = buildChart(song, difficulty, 23);
        expect(chart.length).toBeGreaterThan(30);
        expect(chart).toEqual(buildChart(song, difficulty, 23));
        expect(chart).not.toEqual(buildChart(song, difficulty, 24));
        const last = [-10, -10, -10, -10];
        let previous = -1;
        for (const note of chart) {
          expect(note.time).toBeGreaterThan(previous);
          expect(note.time).toBeLessThan(SET_BEATS);
          expect(note.time - last[note.lane]).toBeGreaterThanOrEqual(1);
          last[note.lane] = note.time + note.length;
          previous = note.time;
        }
      }
  });
  it("converts musical time and pitch and awards results grades", () => {
    expect(beatToSeconds(4, 120)).toBe(2);
    expect(laneNote(SONGS[0].scale, 0, 1)).toBeCloseTo(440);
    expect(gradeFor(96, 400)).toBe("S");
    expect(gradeFor(86, 150)).toBe("A");
    expect(gradeFor(72, 10)).toBe("B");
    expect(gradeFor(50, 1000)).toBe("C");
  });
});
