// The app's i18next instance (A1.01). UI text lives in frontend/shared/i18n (en, zh-CN, ms), the
// same files as the web; all three languages are bundled, so nothing loads over the network.
// Language: the user's saved setting after sign-in, else the device's (lib/preferences.ts).
import {
  defaultNamespace,
  namespaces,
  resources,
  supportedLocales,
  type Locale,
  type Resources,
} from "@gatherx/i18n";
import type { TranslationKey } from "@gatherx/i18n/keys";
import { getLocales } from "expo-localization";
import { createInstance } from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

import { chooseLocale } from "./preferences";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: typeof defaultNamespace;
    resources: Resources;
  }
}

export type { Locale, TranslationKey };

/** The device's preferred languages as BCP 47 tags, most preferred first. */
export function deviceLanguages(): string[] {
  return getLocales().map((locale) => locale.languageTag);
}

const i18next = createInstance();

void i18next.use(initReactI18next).init({
  resources,
  lng: chooseLocale(null, deviceLanguages()),
  fallbackLng: "en",
  supportedLngs: [...supportedLocales],
  ns: [...namespaces],
  defaultNS: defaultNamespace,
  interpolation: { escapeValue: false }, // React Native renders text, not HTML.
  initAsync: false,
});

/** `t` for every namespace: call it with `namespace:dotted.key`. */
export function useAppTranslation() {
  return useTranslation(namespaces);
}

/** The active UI language, for date and number formatting. */
export function useLocale(): Locale {
  const { i18n } = useTranslation();
  return chooseLocale(i18n.language, []);
}

/** Switches the UI language; a no-op when it is already active. */
export async function applyLocale(locale: Locale): Promise<void> {
  if (i18next.language !== locale) await i18next.changeLanguage(locale);
}

export { i18next };
