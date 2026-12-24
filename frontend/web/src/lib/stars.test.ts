import { describe, expect, it } from "vitest";
import { seeded } from "./seeded";
import { starCluster, starDust } from "./stars";

const IDS = Array.from({ length: 40 }, (_, index) => `00000000-0000-4000-8000-${index}`);

describe("stars", () => {
  it("gives the same numbers for the same seed", () => {
    const [a, b] = [seeded("one"), seeded("one")];
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
    expect(seeded("one")()).not.toBe(seeded("two")());
  });

  it("draws every activity its own cluster, the same each time", () => {
    expect(starCluster(IDS[0])).toEqual(starCluster(IDS[0]));
    expect(new Set(IDS.map((id) => JSON.stringify(starCluster(id)))).size).toBe(IDS.length);
    expect(new Set(IDS.map((id) => JSON.stringify(starDust(id)))).size).toBe(IDS.length);
  });

  it("keeps the central light and its icon inside the picture", () => {
    for (const { x, y } of IDS.map(starCluster)) {
      expect(x).toBeGreaterThan(0.2);
      expect(x).toBeLessThan(0.8);
      expect(y).toBeGreaterThan(0.3);
      expect(y).toBeLessThan(0.7);
    }
  });
});
