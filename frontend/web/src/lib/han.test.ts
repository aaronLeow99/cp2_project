import { describe, expect, it } from "vitest";
import { hanLang } from "./han";

describe("hanLang", () => {
  it("marks text in Chinese characters, also when it is mixed", () => {
    expect(hanLang("周五晚上羽毛球双打")).toBe("zh");
    expect(hanLang("Badminton 双打 @ Cheras")).toBe("zh");
    expect(hanLang("Friday futsal")).toBeUndefined();
    expect(hanLang("バドミントンの会")).toBeUndefined();
  });
});
