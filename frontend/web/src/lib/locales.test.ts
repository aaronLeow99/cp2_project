// Guards for frontend/shared/i18n: every locale has exactly the English keys, no empty text, the
// same {{placeholders}}, and the review list names only keys that exist.
import {
  defaultLocale,
  localeNames,
  matchLocale,
  namespaces,
  resources,
  review,
  supportedLocales,
} from "@gatherx/i18n";
import { describe, expect, it } from "vitest";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((flat, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string"
      ? { ...flat, [path]: value }
      : { ...flat, ...flatten(value, path) };
  }, {});
}

function entries(locale: (typeof supportedLocales)[number]): Record<string, string> {
  return Object.fromEntries(
    namespaces.flatMap((ns) =>
      Object.entries(flatten(resources[locale][ns] as Tree)).map(([key, text]) => [
        `${ns}:${key}`,
        text,
      ]),
    ),
  );
}

const english = entries(defaultLocale);
const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe("locales", () => {
  it("supports en, zh-CN and ms with names in their own language", () => {
    expect(supportedLocales).toEqual(["en", "zh-CN", "ms"]);
    expect(localeNames).toEqual({ en: "English", "zh-CN": "简体中文", ms: "Bahasa Melayu" });
  });

  it.each(supportedLocales.filter((locale) => locale !== defaultLocale))(
    "%s has exactly the English keys",
    (locale) => {
      expect(Object.keys(entries(locale)).sort()).toEqual(Object.keys(english).sort());
    },
  );

  it.each(supportedLocales)("%s has no empty text and keeps every placeholder", (locale) => {
    for (const [key, text] of Object.entries(entries(locale))) {
      expect(text.trim(), key).not.toBe("");
      expect(placeholders(text), key).toEqual(placeholders(english[key]));
    }
  });

  it("lists only existing keys for review, without duplicates", () => {
    for (const [locale, keys = []] of Object.entries(review)) {
      expect(new Set(keys).size, `${locale} review duplicates`).toBe(keys.length);
      const known = Object.keys(entries(locale as (typeof supportedLocales)[number]));
      expect(
        keys.filter((key) => !known.includes(key)),
        `${locale} unknown review keys`,
      ).toEqual([]);
    }
  });

  it.each([
    [["zh-CN", "en"], "zh-CN"],
    [["zh-TW"], "zh-CN"],
    [["zh"], "zh-CN"],
    [["ms-MY"], "ms"],
    [["en-GB", "zh-CN"], "en"],
    [["fr-FR", "ms"], "ms"],
    [["fr-FR"], "en"],
    [[], "en"],
  ])("matchLocale(%j) is %s", (preferred, expected) => {
    expect(matchLocale(preferred)).toBe(expected);
  });
});
