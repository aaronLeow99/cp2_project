// The saved UI language and theme for this session (A1.01). Filled from
// GET /api/v1/users/me/settings after sign-in, cleared on sign-out. The phone keeps a copy for the
// next start (lib/preferences-file.ts).
import type { Locale } from "@gatherx/i18n/metadata";
import { create } from "zustand";

import type { ThemePreference } from "./preferences";

type Preferences = {
  /** The user's saved language, or null to follow the device. */
  locale: Locale | null;
  theme: ThemePreference;
  setSaved(saved: { locale: Locale | null; theme: ThemePreference }): void;
  reset(): void;
};

export const usePreferences = create<Preferences>()((set) => ({
  locale: null,
  theme: "system",
  setSaved: (saved) => set(saved),
  reset: () => set({ locale: null, theme: "system" }),
}));
