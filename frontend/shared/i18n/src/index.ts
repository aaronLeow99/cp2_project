// UI text for the web app and the future Android rebuild. No browser or React APIs here.
// Every key exists in en, zh-CN and ms (checked by frontend/web/src/lib/locales.test.ts); keys still
// awaiting human review are listed in ../review.json.
import enActivity from "../en/activity.json";
import enAuth from "../en/auth.json";
import enBadges from "../en/badges.json";
import enCalendar from "../en/calendar.json";
import enCategories from "../en/categories.json";
import enChat from "../en/chat.json";
import enCommon from "../en/common.json";
import enErrors from "../en/errors.json";
import enExplore from "../en/explore.json";
import enHistory from "../en/history.json";
import enHome from "../en/home.json";
import enNav from "../en/nav.json";
import enNotifications from "../en/notifications.json";
import enOnboarding from "../en/onboarding.json";
import enProfile from "../en/profile.json";
import enSettings from "../en/settings.json";
import enStatus from "../en/status.json";
import msActivity from "../ms/activity.json";
import msAuth from "../ms/auth.json";
import msBadges from "../ms/badges.json";
import msCalendar from "../ms/calendar.json";
import msCategories from "../ms/categories.json";
import msChat from "../ms/chat.json";
import msCommon from "../ms/common.json";
import msErrors from "../ms/errors.json";
import msExplore from "../ms/explore.json";
import msHistory from "../ms/history.json";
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
import zhBadges from "../zh-CN/badges.json";
import zhCalendar from "../zh-CN/calendar.json";
import zhCategories from "../zh-CN/categories.json";
import zhChat from "../zh-CN/chat.json";
import zhCommon from "../zh-CN/common.json";
import zhErrors from "../zh-CN/errors.json";
import zhExplore from "../zh-CN/explore.json";
import zhHistory from "../zh-CN/history.json";
import zhHome from "../zh-CN/home.json";
import zhNav from "../zh-CN/nav.json";
import zhNotifications from "../zh-CN/notifications.json";
import zhOnboarding from "../zh-CN/onboarding.json";
import zhProfile from "../zh-CN/profile.json";
import zhSettings from "../zh-CN/settings.json";
import zhStatus from "../zh-CN/status.json";

import { namespaces, type Locale } from "./metadata";

export * from "./metadata";

const en = {
  common: enCommon,
  nav: enNav,
  auth: enAuth,
  badges: enBadges,
  status: enStatus,
  errors: enErrors,
  home: enHome,
  history: enHistory,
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
export const resources: Record<Locale, Resources> = {
  en,
  "zh-CN": {
    common: zhCommon,
    nav: zhNav,
    auth: zhAuth,
    badges: zhBadges,
    status: zhStatus,
    errors: zhErrors,
    home: zhHome,
    history: zhHistory,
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
    badges: msBadges,
    status: msStatus,
    errors: msErrors,
    home: msHome,
    history: msHistory,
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
