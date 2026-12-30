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

/** Every namespace, as a tuple so typed `t` accepts `namespace:key` for each of them. */
export const namespaces = [
  "common",
  "nav",
  "auth",
  "status",
  "errors",
  "home",
  "history",
  "categories",
  "onboarding",
  "activity",
  "explore",
  "settings",
  "chat",
  "notifications",
  "calendar",
  "profile",
  "app",
] as const;

export type Namespace = (typeof namespaces)[number];

const categoryCodes = [
  "sports",
  "tabletop-games",
  "video-games",
  "outdoor-adventure",
  "fitness-wellness",
  "music-performance",
  "arts-crafts",
  "food-drink",
  "learning-workshops",
  "social-meetups",
  "volunteering",
  "culture-trips",
] as const;
export type CategoryCode = (typeof categoryCodes)[number];

export function isCategoryCode(code: string): code is CategoryCode {
  return (categoryCodes as readonly string[]).includes(code);
}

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
