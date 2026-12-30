import { describe, expect, it } from "vitest";
import { formatPrice } from "./format";

describe("formatPrice", () => {
  it.each([
    [0, "MYR", null],
    [1200, "MYR", "RM 12"],
    [1250, "MYR", "RM 12.50"],
    [5, "MYR", "RM 0.05"],
    [800, "SGD", "SGD 8"],
  ] as const)("%i %s -> %s", (minor, currency, shown) => {
    expect(formatPrice(minor, currency)).toBe(shown);
  });
});
