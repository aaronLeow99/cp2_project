import { describe, expect, it } from "vitest";
import { loginPath, safeNext } from "./next";

describe("safeNext", () => {
  it.each(["/", "/explore?cat=futsal", "/a/friday-futsal", "/settings/appearance"])(
    "keeps the site path %s",
    (path) => {
      expect(safeNext(path)).toBe(path);
    },
  );

  it.each([
    null,
    undefined,
    "",
    "explore",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\u0000x",
    "/login",
    "/login?next=/",
    "javascript:alert(1)",
  ])("falls back to / for %j", (value) => {
    expect(safeNext(value)).toBe("/");
  });

  it("builds an encoded sign-in URL that round-trips", () => {
    const url = loginPath("/explore?cat=futsal&area=bangsar");
    expect(url).toBe("/login?next=%2Fexplore%3Fcat%3Dfutsal%26area%3Dbangsar");
    expect(safeNext(new URLSearchParams(url.split("?")[1]).get("next"))).toBe(
      "/explore?cat=futsal&area=bangsar",
    );
  });
});
