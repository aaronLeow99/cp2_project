// The rule of a saved setting (A1.06), after the web's useSaveSettings. No React Native APIs, so
// tests/mobile/notifications.test.mjs can load it.
import type { components } from "@gatherx/api-client";
import type { Locale } from "@gatherx/i18n/metadata";

type Schemas = components["schemas"];
export type Settings = Schemas["Settings"];
/** Only the fields that change are sent; the API refuses null for a field it is sent. */
export type SettingsPatch = { [K in keyof Schemas["SettingsPatch"]]?: NonNullable<Schemas["SettingsPatch"][K]> };

/**
 * The first save also stores the language on screen, so a user who only changed another setting keeps
 * the language they were reading.
 */
export function withLocale(patch: SettingsPatch, saved: Settings | undefined, shown: Locale): SettingsPatch {
  return saved?.locale || patch.locale ? patch : { locale: shown, ...patch };
}
