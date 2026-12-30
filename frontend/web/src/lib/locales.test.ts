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
import { createInstance } from "i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isCategoryCode } from "@gatherx/i18n/metadata";

const english = localeEntries(defaultLocale);
const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

describe("locales", () => {
  afterEach(() => vi.unstubAllGlobals());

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
    ["with", Intl.PluralRules],
    // The App reads the same texts, and its JavaScript engine may not have these rules.
    ["without", undefined],
  ])("says 1 spot and 2 spots, %s the platform's plural rules", async (_, PluralRules) => {
    vi.stubGlobal("Intl", Object.create(Intl, { PluralRules: { value: PluralRules } }));
    const spots = async (lng: Locale, count: number) => {
      const i18n = createInstance();
      await i18n.init({ resources, lng, fallbackLng: "en", interpolation: { escapeValue: false } });
      return [
        i18n.t("activity:side.seats", { count }),
        i18n.t("activity:side.seatsWaiting", { count, waiting: 3 }),
        i18n.t("activity:bar.spotsLeft", { count }),
      ];
    };
    expect(await spots("en", 1)).toEqual([
      "1 spot left",
      "1 spot left · 3 waiting",
      "1 spot left · You count.",
    ]);
    for (const count of [0, 2])
      expect(await spots("en", count)).toEqual([
        `${count} spots left`,
        `${count} spots left · 3 waiting`,
        `${count} spots left · You count.`,
      ]);
    // These languages have one form for every number.
    for (const lng of ["zh-CN", "ms"] as const) {
      const two = await spots(lng, 2);
      expect(await spots(lng, 1)).toEqual(two.map((text) => text.replace("2", "1")));
    }
  });

  it.each([
    ["with", Intl.PluralRules],
    ["without", undefined],
  ])("says how often an invitation was used, %s plural rules", async (_, PluralRules) => {
    vi.stubGlobal("Intl", Object.create(Intl, { PluralRules: { value: PluralRules } }));
    const uses = async (
      lng: Locale,
      used: number,
      max: number,
      count?: { used: number; max: number },
    ) => {
      const i18n = createInstance();
      await i18n.init({ resources, lng, fallbackLng: "en", interpolation: { escapeValue: false } });
      return [
        i18n.t("activity:invites.usesUnlimited", { used, count: count?.used }),
        i18n.t("activity:invites.uses", { used, max, count: count?.max }),
      ];
    };
    const counted = (lng: Locale, used: number, max: number) => uses(lng, used, max, { used, max });
    expect(await counted("en", 1, 1)).toEqual(["Used 1 time", "1 of 1 use"]);
    expect(await counted("en", 0, 2)).toEqual(["Used 0 times", "0 of 2 uses"]);
    expect(await counted("en", 1, 2)).toEqual(["Used 1 time", "1 of 2 uses"]);
    expect(await counted("zh-CN", 1, 1)).toEqual(["已使用 1 次", "已使用 1/1 次"]);
    expect(await counted("ms", 1, 1)).toEqual(["Digunakan 1 kali", "1 daripada 1 penggunaan"]);
    // The App does not pass `count` yet: it keeps the text it had.
    expect(await uses("en", 1, 1)).toEqual(["Used 1 times", "1 of 1 uses"]);
    for (const lng of ["zh-CN", "ms"] as const)
      expect(await uses(lng, 1, 1)).toEqual(await counted(lng, 1, 1));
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
