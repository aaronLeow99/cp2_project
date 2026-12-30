import { describe, expect, it } from "vitest";
import {
  isTied,
  rankedPlaces,
  resultCloses,
  sameResult,
  TWO_TEAM_RESULTS,
  twoTeamResult,
} from "./team-result";

describe("rankedPlaces", () => {
  // The same cases as in the backend: only the order counts.
  it.each([
    [[1, 2], [1, 2]],
    [[2, 2], [1, 1]],
    [[1, 1, 2], [1, 1, 3]],
    [[1, 3, 3], [1, 2, 2]],
    [[4, 2, 2, 1], [4, 2, 2, 1]],
    [[7, 9, 8], [1, 3, 2]],
  ])("saves %j as %j", (sent, saved) => {
    expect(rankedPlaces(sent)).toEqual(saved);
  });
});

describe("sameResult", () => {
  it("compares the order and not the numbers", () => {
    expect(sameResult([1, 1, 2], [1, 1, 3])).toBe(true);
    expect(sameResult([1, 2, 3], [1, 1, 3])).toBe(false);
    expect(sameResult([1, 2], [2, 1])).toBe(false);
    expect(sameResult([1, 2], [1, 2, 3])).toBe(false);
  });

  it("knows no result", () => {
    expect(sameResult(null, null)).toBe(true);
    expect(sameResult(null, [1, 1])).toBe(false);
    expect(sameResult([1, 1], null)).toBe(false);
  });
});

it("knows which teams share a place", () => {
  expect([0, 1, 2].map((team) => isTied([1, 1, 3], team))).toEqual([true, true, false]);
  expect([0, 1].map((team) => isTied([2, 1], team))).toEqual([false, false]);
});

describe("two teams", () => {
  it("go from the answer to the places and back", () => {
    for (const answer of ["first", "second", "draw"] as const)
      expect(twoTeamResult(TWO_TEAM_RESULTS[answer])).toBe(answer);
    expect(twoTeamResult(rankedPlaces([5, 3]))).toBe("second");
  });

  it("have no answer before the host gives one", () => {
    expect(twoTeamResult([null, null])).toBeNull();
  });
});

it("is final 24 hours after the end", () => {
  expect(resultCloses("2026-12-27T14:00:00Z").toISOString()).toBe("2026-12-28T14:00:00.000Z");
  expect(resultCloses("2026-12-27T22:00:00+08:00").toISOString()).toBe("2026-12-28T14:00:00.000Z");
});
