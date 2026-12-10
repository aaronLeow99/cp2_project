// UI text for the web app and the future Android rebuild. No browser or React APIs here.
// Every key exists in en, zh-CN and ms (checked by frontend/web/src/lib/i18n.test.ts); keys still
// awaiting human review are listed in ../review.json.
import enAuth from "../en/auth.json";
import enCommon from "../en/common.json";
import enErrors from "../en/errors.json";
import enStatus from "../en/status.json";
import msAuth from "../ms/auth.json";
import msCommon from "../ms/common.json";
import msErrors from "../ms/errors.json";
import msStatus from "../ms/status.json";
import reviewList from "../review.json";
import zhAuth from "../zh-CN/auth.json";
import zhCommon from "../zh-CN/common.json";
import zhErrors from "../zh-CN/errors.json";
import zhStatus from "../zh-CN/status.json";

export const supportedLocales = ["en", "zh-CN", "ms"] as const;
export type Locale = (typeof supportedLocales)[number];
export const defaultLocale: Locale = "en";
export const defaultNamespace = "common";

/** Each language's name in that language; never translated. */
export const localeNames: Record<Locale, string> = {
  en: "English",
  "zh-CN": "简体中文",
  ms: "Bahasa Melayu",
};

const en = { common: enCommon, auth: enAuth, status: enStatus, errors: enErrors };
export type Resources = typeof en;
export const namespaces = Object.keys(en) as (keyof Resources)[];

export const resources: Record<Locale, Resources> = {
  en,
  "zh-CN": { common: zhCommon, auth: zhAuth, status: zhStatus, errors: zhErrors },
  ms: { common: msCommon, auth: msAuth, status: msStatus, errors: msErrors },
};

/** Keys awaiting human review, as `namespace:dotted.key`, per locale. */
export const review: Partial<Record<Locale, string[]>> = { ms: reviewList.ms };

/**
 * Picks the UI language from preferred languages (for example navigator.languages): the first
 * entry that matches a supported language wins; zh* becomes zh-CN; otherwise English.
 */
export function matchLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "en") return "en";
    if (language === "zh") return "zh-CN";
    if (language === "ms") return "ms";
  }
  return defaultLocale;
}
