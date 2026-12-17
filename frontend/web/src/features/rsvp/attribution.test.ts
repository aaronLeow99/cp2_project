import { describe, expect, it } from "vitest";
import { attributionFrom, openedFrom } from "./attribution";

describe("join attribution", () => {
  it("carries the source, and the impression only when there is one", () => {
    expect(openedFrom("for_you", "imp-1")).toEqual({ source: "for_you", impressionId: "imp-1" });
    expect(openedFrom("for_you", null)).toEqual({ source: "for_you" });
    expect(openedFrom("search")).toEqual({ source: "search" });
  });

  it("reads back what the cards wrote", () => {
    expect(attributionFrom(openedFrom("for_you", "imp-1"))).toEqual({
      source: "for_you",
      impressionId: "imp-1",
    });
    expect(attributionFrom(openedFrom("explore"))).toEqual({
      source: "explore",
      impressionId: null,
    });
  });

  it.each([undefined, null, "for_you", 3, {}, { source: "ads" }, { source: 1 }])(
    "counts a page opened any other way (%j) as other",
    (state) => {
      expect(attributionFrom(state)).toEqual({ source: "other" });
    },
  );

  it("keeps an impression only with the For You source that served it", () => {
    expect(attributionFrom({ source: "search", impressionId: "imp-1" })).toEqual({
      source: "search",
      impressionId: null,
    });
    expect(attributionFrom({ source: "for_you", impressionId: 42 })).toEqual({
      source: "for_you",
      impressionId: null,
    });
  });
});
