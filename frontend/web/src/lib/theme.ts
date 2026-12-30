/** Colour theme preference; saved per user in user_settings (T-W1.07, lib/display.ts). */
export type ThemePreference = "system" | "light" | "dark";

const darkQuery = "(prefers-color-scheme: dark)";
let stopFollowingSystem: (() => void) | undefined;

/** Applies a theme by toggling `.dark` on <html>; "system" follows the OS setting live. */
export function applyTheme(preference: ThemePreference): void {
  stopFollowingSystem?.();
  stopFollowingSystem = undefined;
  const root = document.documentElement;
  if (preference !== "system") {
    root.classList.toggle("dark", preference === "dark");
    return;
  }
  const media = window.matchMedia(darkQuery);
  const sync = () => root.classList.toggle("dark", media.matches);
  sync();
  media.addEventListener("change", sync);
  stopFollowingSystem = () => media.removeEventListener("change", sync);
}

/** The theme currently shown, after resolving "system". */
export function currentTheme(): "light" | "dark" {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}
