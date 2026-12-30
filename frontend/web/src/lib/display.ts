import { supportedLocales, type Locale } from "@gatherx/i18n/metadata";
import { browserLocale, switchLocale } from "./i18n";
import { applyTheme, type ThemePreference } from "./theme";

/**
 * The user's display settings (T-W1.07). `GET /users/me/settings` is the source of truth; a copy
 * in local storage lets `public/theme-init.js` set the theme before the first frame and `main.tsx`
 * start in the saved language. Only these two display preferences are kept, and sign-out clears
 * them (owner, 2026-12-16).
 */
export interface DisplaySettings {
  theme: ThemePreference;
  /** Null: the user never chose, follow the browser. */
  locale: Locale | null;
}

/** Also read by public/theme-init.js: keep the key and the shape in step. */
export const DISPLAY_KEY = "gatherx.display";

const THEMES: readonly string[] = ["system", "light", "dark"];

/** The cached settings, or null when there are none or they are unreadable. */
export function readDisplayCache(): DisplaySettings | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return null;
    const { theme, locale } = saved as Record<string, unknown>;
    if (typeof theme !== "string" || !THEMES.includes(theme)) return null;
    const known = (supportedLocales as readonly unknown[]).includes(locale);
    return { theme: theme as ThemePreference, locale: known ? (locale as Locale) : null };
  } catch {
    return null;
  }
}

/** Applies the settings now (theme on <html>, UI language) and keeps a copy for the next load. */
export async function applyDisplay(settings: DisplaySettings): Promise<boolean> {
  applyTheme(settings.theme);
  if (!(await switchLocale(settings.locale ?? browserLocale()))) return false;
  try {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify(settings));
  } catch {
    // No storage: the settings still apply to this page.
  }
  return true;
}

/** After sign-out: forget the copy and go back to the OS theme and the browser language. */
export function resetDisplay(): void {
  try {
    localStorage.removeItem(DISPLAY_KEY);
  } catch {
    // Nothing stored.
  }
  applyTheme("system");
  void switchLocale(browserLocale()).catch(console.error);
}
