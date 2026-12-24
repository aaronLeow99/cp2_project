// Pure rules for the UI language and colour theme (A1.01). No React Native APIs here, so the
// node tests in tests/mobile can import this file.
import { matchLocale, supportedLocales, type Locale } from "@gatherx/i18n/metadata";

/** Colour theme preference, saved per user in user_settings (same values as the web). */
export type ThemePreference = "system" | "light" | "dark";
export type ColorScheme = "light" | "dark";

/** The user's saved language when it is one we support, else the device's, else English. */
export function chooseLocale(saved: string | null | undefined, device: readonly string[]): Locale {
  if (saved && (supportedLocales as readonly string[]).includes(saved)) return saved as Locale;
  return matchLocale(device);
}

/** The scheme to draw: the saved choice, or the system's when the choice is "system". */
export function resolveScheme(preference: ThemePreference, system: string | null | undefined): ColorScheme {
  if (preference !== "system") return preference;
  return system === "dark" ? "dark" : "light";
}

/** A saved theme value from the API, with anything unknown treated as "system". */
export function themePreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export type SavedPreferences = { locale: Locale | null; theme: ThemePreference };

/** The preferences saved on the phone, or null when the text is not ours; unknown values are ignored. */
export function parsePreferences(text: string): SavedPreferences | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { locale, theme } = data as Record<string, unknown>;
  return { locale: supportedLocales.find((known) => known === locale) ?? null, theme: themePreference(theme) };
}
