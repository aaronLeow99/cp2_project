// UI text for the web app and the future Android rebuild. No browser or React APIs here.
// Every key exists in en, zh-CN and ms (checked by frontend/web/src/lib/locales.test.ts); keys still
// awaiting human review are listed in ../review.json.
import enActivity from "../en/activity.json";
import enAuth from "../en/auth.json";
import enCalendar from "../en/calendar.json";
import enCategories from "../en/categories.json";
import enChat from "../en/chat.json";
import enCommon from "../en/common.json";
import enErrors from "../en/errors.json";
import enExplore from "../en/explore.json";
import enHome from "../en/home.json";
import enNav from "../en/nav.json";
import enNotifications from "../en/notifications.json";
import enOnboarding from "../en/onboarding.json";
import enProfile from "../en/profile.json";
import enSettings from "../en/settings.json";
import enStatus from "../en/status.json";
import msActivity from "../ms/activity.json";
import msAuth from "../ms/auth.json";
import msCalendar from "../ms/calendar.json";
import msCategories from "../ms/categories.json";
import msChat from "../ms/chat.json";
import msCommon from "../ms/common.json";
import msErrors from "../ms/errors.json";
import msExplore from "../ms/explore.json";
import msHome from "../ms/home.json";
import msNav from "../ms/nav.json";
import msNotifications from "../ms/notifications.json";
import msOnboarding from "../ms/onboarding.json";
import msProfile from "../ms/profile.json";
import msSettings from "../ms/settings.json";
import msStatus from "../ms/status.json";
import reviewList from "../review.json";
import zhActivity from "../zh-CN/activity.json";
import zhAuth from "../zh-CN/auth.json";
import zhCalendar from "../zh-CN/calendar.json";
import zhCategories from "../zh-CN/categories.json";
import zhChat from "../zh-CN/chat.json";
import zhCommon from "../zh-CN/common.json";
import zhErrors from "../zh-CN/errors.json";
import zhExplore from "../zh-CN/explore.json";
import zhHome from "../zh-CN/home.json";
import zhNav from "../zh-CN/nav.json";
import zhNotifications from "../zh-CN/notifications.json";
import zhOnboarding from "../zh-CN/onboarding.json";
import zhProfile from "../zh-CN/profile.json";
import zhSettings from "../zh-CN/settings.json";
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

const en = {
  common: enCommon,
  nav: enNav,
  auth: enAuth,
  status: enStatus,
  errors: enErrors,
  home: enHome,
  categories: enCategories,
  onboarding: enOnboarding,
  activity: enActivity,
  explore: enExplore,
  settings: enSettings,
  chat: enChat,
  notifications: enNotifications,
  calendar: enCalendar,
  profile: enProfile,
};
export type Resources = typeof en;
/** Every namespace, as a tuple so typed `t` accepts `namespace:key` for each of them. */
export const namespaces = [
  "common",
  "nav",
  "auth",
  "status",
  "errors",
  "home",
  "categories",
  "onboarding",
  "activity",
  "explore",
  "settings",
  "chat",
  "notifications",
  "calendar",
  "profile",
] as const satisfies readonly (keyof Resources)[];

export const resources: Record<Locale, Resources> = {
  en,
  "zh-CN": {
    common: zhCommon,
    nav: zhNav,
    auth: zhAuth,
    status: zhStatus,
    errors: zhErrors,
    home: zhHome,
    categories: zhCategories,
    onboarding: zhOnboarding,
    activity: zhActivity,
    explore: zhExplore,
    settings: zhSettings,
    chat: zhChat,
    notifications: zhNotifications,
    calendar: zhCalendar,
    profile: zhProfile,
  },
  ms: {
    common: msCommon,
    nav: msNav,
    auth: msAuth,
    status: msStatus,
    errors: msErrors,
    home: msHome,
    categories: msCategories,
    onboarding: msOnboarding,
    activity: msActivity,
    explore: msExplore,
    settings: msSettings,
    chat: msChat,
    notifications: msNotifications,
    calendar: msCalendar,
    profile: msProfile,
  },
};

/** Keys awaiting human review, as `namespace:dotted.key`, per locale. */
export const review: Partial<Record<Locale, string[]>> = { ms: reviewList.ms };

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix: string): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );
}

/** Every text of a locale as `namespace:dotted.key` -> text, in namespace order. */
export function localeEntries(locale: Locale): Record<string, string> {
  return Object.fromEntries(
    namespaces.flatMap((ns) =>
      flatten(resources[locale][ns] as Tree, `${ns}:`),
    ),
  );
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
