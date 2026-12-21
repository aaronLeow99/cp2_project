// Guards for frontend/shared/i18n: every locale has exactly the English keys, no empty text, the
// same {{placeholders}}, no text that is empty or only question marks, and the review list names only keys that exist.
import {
  defaultLocale,
  localeEntries,
  localeNames,
  matchLocale,
  namespaces,
  resources,
  review,
  supportedLocales,
  type Locale,
} from "@gatherx/i18n";
import { describe, expect, it } from "vitest";
import { isCategoryCode } from "@gatherx/i18n/metadata";

const english = localeEntries(defaultLocale);
const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

describe("locales", () => {
  it("supports en, zh-CN and ms with names in their own language", () => {
    expect(supportedLocales).toEqual(["en", "zh-CN", "ms"]);
    expect(localeNames).toEqual({ en: "English", "zh-CN": "简体中文", ms: "Bahasa Melayu" });
  });

  it("lists every namespace of the resources", () => {
    expect([...namespaces].sort()).toEqual(Object.keys(resources.en).sort());
  });

  it("knows exactly the translated category codes without importing dictionaries at runtime", () => {
    expect(Object.keys(resources.en.categories).every(isCategoryCode)).toBe(true);
    expect(isCategoryCode("missing-category")).toBe(false);
  });

  it.each(supportedLocales.filter((locale) => locale !== defaultLocale))(
    "%s has exactly the English keys",
    (locale) => {
      expect(Object.keys(localeEntries(locale)).sort()).toEqual(Object.keys(english).sort());
    },
  );

  it.each(supportedLocales)(
    "%s has no empty or garbled text and keeps every placeholder",
    (locale) => {
      for (const [key, text] of Object.entries(localeEntries(locale))) {
        expect(text.trim(), key).not.toBe("");
        // "?????????" is what a file saved in the wrong encoding leaves behind (zh-CN
        // errors:translation.loadFailed had it until A1.01): never only question marks, never a run.
        expect(text, key).not.toMatch(/^[\s?]+$/);
        expect(text, key).not.toMatch(/\?{3,}/);
        expect(placeholders(text), key).toEqual(placeholders(english[key]));
      }
    },
  );

  it("lists only existing keys for review, without duplicates", () => {
    for (const [locale, keys = []] of Object.entries(review)) {
      expect(new Set(keys).size, `${locale} review duplicates`).toBe(keys.length);
      const known = Object.keys(localeEntries(locale as Locale));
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
