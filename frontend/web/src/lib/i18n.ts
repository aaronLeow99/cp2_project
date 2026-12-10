import {
  defaultLocale,
  defaultNamespace,
  matchLocale,
  namespaces,
  resources,
  type Locale,
  type Resources,
} from "@gatherx/i18n";
import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

/**
 * The web app's i18next instance. UI text lives in frontend/shared/i18n (en, zh-CN, ms); components
 * read it with useTranslation(). The language follows the browser until T-W1.07 adds a setting.
 */

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: typeof defaultNamespace;
    resources: Resources;
  }
}

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Any translation key, always written with its namespace: `namespace:dotted.key`. */
export type TranslationKey = {
  [N in keyof Resources & string]: `${N}:${Leaves<Resources[N]>}`;
}[keyof Resources & string];

/** `t` for every namespace: call it with `namespace:dotted.key`. */
export function useAppTranslation() {
  return useTranslation(namespaces);
}

/** Starts i18next once (synchronously, resources are bundled) or switches the language. */
export function initI18n(locale: Locale): void {
  if (i18next.isInitialized) {
    void i18next.changeLanguage(locale);
    return;
  }
  // Keep <html lang> in step for screen readers and CJK fonts (absent in node-only tests).
  i18next.on("languageChanged", (language) => {
    if (typeof document !== "undefined") document.documentElement.lang = language;
  });
  void i18next.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: defaultLocale,
    supportedLngs: Object.keys(resources),
    ns: [...namespaces],
    defaultNS: defaultNamespace,
    interpolation: { escapeValue: false }, // React escapes text already.
    initAsync: false,
  });
}

/** The UI language for this browser: its first supported preference, else English. */
export function browserLocale(): Locale {
  return matchLocale(navigator.languages.length > 0 ? navigator.languages : [navigator.language]);
}

/** Translates outside React, for example when an API helper throws. */
export function translate(key: TranslationKey): string {
  return i18next.t(key);
}
