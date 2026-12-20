import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import themeInit from "../../public/theme-init.js?raw";
import { applyDisplay, DISPLAY_KEY, readDisplayCache, resetDisplay } from "./display";
import { initI18n } from "./i18n";

function osPrefersDark(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: dark && query === "(prefers-color-scheme: dark)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** Runs public/theme-init.js as the browser does before the app loads. */
function runThemeInit() {
  new Function(themeInit)();
}

const root = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  root.className = "";
  root.lang = "en";
  osPrefersDark(false);
  initI18n("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("public/theme-init.js", () => {
  it("sets dark before the app when Dark is saved and the OS is light", () => {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark", locale: "zh-CN" }));
    runThemeInit();
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.lang).toBe("zh-CN");
  });

  it("keeps light when Light is saved and the OS is dark", () => {
    osPrefersDark(true);
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light", locale: null }));
    runThemeInit();
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.lang).toBe("en");
  });

  it("follows the OS with System or nothing saved, and survives a bad entry", () => {
    osPrefersDark(true);
    runThemeInit();
    expect(root.classList.contains("dark")).toBe(true);
    localStorage.setItem(DISPLAY_KEY, "{not json");
    root.className = "";
    expect(runThemeInit).not.toThrow();
  });
});

describe("display settings", () => {
  it("applies and keeps the settings for the next load", async () => {
    await applyDisplay({ theme: "dark", locale: "ms" });
    expect(root.classList.contains("dark")).toBe(true);
    expect(i18next.language).toBe("ms");
    expect(readDisplayCache()).toEqual({ theme: "dark", locale: "ms" });
  });

  it("uses the browser language when the user never chose one", async () => {
    vi.stubGlobal("navigator", { languages: ["zh-TW"], language: "zh-TW" });
    await applyDisplay({ theme: "system", locale: null });
    expect(i18next.language).toBe("zh-CN");
    expect(readDisplayCache()).toEqual({ theme: "system", locale: null });
  });

  it("ignores a cache it cannot trust", () => {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "sepia", locale: "en" }));
    expect(readDisplayCache()).toBeNull();
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark", locale: "fr" }));
    expect(readDisplayCache()).toEqual({ theme: "dark", locale: null });
  });

  it("forgets the settings on sign-out and goes back to the OS and the browser", async () => {
    await applyDisplay({ theme: "dark", locale: "ms" });
    vi.stubGlobal("navigator", { languages: ["en-GB"], language: "en-GB" });
    resetDisplay();
    expect(localStorage.getItem(DISPLAY_KEY)).toBeNull();
    expect(root.classList.contains("dark")).toBe(false);
    expect(i18next.language).toBe("en");
  });
});
