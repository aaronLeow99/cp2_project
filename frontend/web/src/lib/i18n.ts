import type { Resources } from "@gatherx/i18n";
import {
  defaultNamespace,
  matchLocale,
  namespaces,
  supportedLocales,
  type Locale,
  type Namespace,
} from "@gatherx/i18n/metadata";
import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

/**
 * The web app's i18next instance. UI text lives in frontend/shared/i18n (en, zh-CN, ms); components
 * read it with useTranslation(). The language is the user's setting, else the browser's (T-W1.07).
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

const publicNamespaces = ["auth", "common", "errors", "nav"] as const;
const publicLoaders = {
  en: () => import("../../../shared/i18n/src/public/en"),
  "zh-CN": () => import("../../../shared/i18n/src/public/zh-CN"),
  ms: () => import("../../../shared/i18n/src/public/ms"),
};
const routeLoaders = import.meta.glob<Resources[Namespace]>(
  [
    "../../../shared/i18n/{en,zh-CN,ms}/*.json",
    "!../../../shared/i18n/{en,zh-CN,ms}/{auth,common,errors,nav}.json",
  ],
  { import: "default" },
);

export const hasTranslations = (locale: Locale, required: readonly Namespace[]) =>
  required.every((ns) => i18next.hasResourceBundle(locale, ns));

const inFlight = new Map<string, Promise<void>>();
const mountedScopes = new Set<readonly Namespace[]>();

export function trackTranslations(required: readonly Namespace[]) {
  // Two mounted gates can use the same namespace array.
  const scope = [...required];
  mountedScopes.add(scope);
  return () => {
    mountedScopes.delete(scope);
  };
}

function loadOnce(key: string, load: () => Promise<void>) {
  const pending = inFlight.get(key);
  if (pending) return pending;
  const next = load().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, next);
  return next;
}

export async function loadTranslations(locale: Locale, required: readonly Namespace[]) {
  const loads: Promise<void>[] = [];
  if (!hasTranslations(locale, publicNamespaces)) {
    loads.push(
      loadOnce(locale, async () => {
        const { default: pack } = await publicLoaders[locale]();
        for (const ns of publicNamespaces) i18next.addResourceBundle(locale, ns, pack[ns]);
      }),
    );
  }
  for (const ns of new Set(required)) {
    if (publicNamespaces.some((publicNs) => publicNs === ns) || hasTranslations(locale, [ns]))
      continue;
    const loader = routeLoaders[`../../../shared/i18n/${locale}/${ns}.json`];
    if (!loader) throw new Error(`Missing translation module: ${locale}/${ns}`);
    loads.push(
      loadOnce(`${locale}/${ns}`, async () => {
        i18next.addResourceBundle(locale, ns, await loader());
      }),
    );
  }
  await Promise.all(loads);
}

let switchRequest = 0;

function visibleNamespaces() {
  return [...publicNamespaces, ...[...mountedScopes].flat()];
}

export function prepareLocale(locale: Locale) {
  return loadTranslations(locale, visibleNamespaces());
}

/** Commit once every visible scope is available in the target language. */
export async function switchLocale(locale: Locale): Promise<boolean> {
  const request = ++switchRequest;
  while (request === switchRequest) {
    const required = visibleNamespaces();
    if (hasTranslations(locale, required)) {
      if (i18next.language !== locale) await i18next.changeLanguage(locale);
      return request === switchRequest;
    }
    await loadTranslations(locale, required);
  }
  return false;
}

/** An injected catalogue lets component tests render without the router's loading boundaries. */
export async function initI18n(locale: Locale, catalogue?: Record<Locale, Resources>) {
  if (i18next.isInitialized) return switchLocale(locale);
  const resources = catalogue ?? { [locale]: (await publicLoaders[locale]()).default };
  // Keep <html lang> in step for screen readers and CJK fonts (absent in node-only tests).
  i18next.on("languageChanged", (language) => {
    if (typeof document !== "undefined") document.documentElement.lang = language;
  });
  await i18next.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: false,
    load: "currentOnly",
    supportedLngs: [...supportedLocales],
    ns: [...namespaces],
    defaultNS: defaultNamespace,
    interpolation: { escapeValue: false }, // React escapes text already.
    appendNamespaceToMissingKey: true,
    parseMissingKeyHandler: (key) => {
      const message = `Missing ${i18next.language} translation: ${key}`;
      if (import.meta.env.MODE === "test") throw new Error(message);
      if (import.meta.env.DEV) console.error(message);
      return "";
    },
    initAsync: false,
  });
}

/** The UI language for this browser: its first supported preference, else English. */
export function browserLocale(): Locale {
  return matchLocale(navigator.languages.length > 0 ? navigator.languages : [navigator.language]);
}
