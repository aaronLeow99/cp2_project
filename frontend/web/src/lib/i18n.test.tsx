import { render, screen } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, describe, expect, it } from "vitest";
import { AppError, errorKey } from "./errors";
import {
  initI18n,
  loadTranslations,
  switchLocale,
  trackTranslations,
  useAppTranslation,
  type TranslationKey,
} from "./i18n";

function Greeting() {
  const { t } = useAppTranslation();
  return <h1>{t("auth:title.welcome", { name: "Ada" })}</h1>;
}

describe("i18n", () => {
  afterEach(() => initI18n("en"));

  it("switches the language, the rendered text and <html lang>", async () => {
    render(<Greeting />);
    expect(screen.getByRole("heading")).toHaveTextContent("Welcome, Ada");
    initI18n("zh-CN");
    expect(await screen.findByRole("heading", { name: "欢迎，Ada" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");
    initI18n("ms");
    expect(await screen.findByRole("heading", { name: "Selamat datang, Ada" })).toBeInTheDocument();
  });

  it("gives AppError only its key; components translate it", () => {
    const error = new AppError("errors:auth.tooManyAttempts");
    expect(error.key).toBe("errors:auth.tooManyAttempts");
    expect(error.message).toBe("errors:auth.tooManyAttempts");
    expect(errorKey(error, "auth:error.generic")).toBe("errors:auth.tooManyAttempts");
    expect(errorKey(new Error("boom"), "auth:error.generic")).toBe("auth:error.generic");
  });

  it("fails on a missing key with the locale and namespace in the error", async () => {
    await initI18n("ms");
    expect(() => i18next.t("common:missingForTest" as TranslationKey)).toThrow(
      "Missing ms translation: common:missingForTest",
    );
  });

  it("registers an unloaded namespace once for simultaneous callers", async () => {
    i18next.removeResourceBundle("ms", "status");
    const added: string[] = [];
    const record = (locale: string, ns: string) => added.push(`${locale}:${ns}`);
    i18next.store.on("added", record);
    try {
      await Promise.all([loadTranslations("ms", ["status"]), loadTranslations("ms", ["status"])]);
      expect(added).toEqual(["ms:status"]);
    } finally {
      i18next.store.off("added", record);
    }
  });

  it("keeps the latest locale when an earlier switch still has text in flight", async () => {
    i18next.removeResourceBundle("zh-CN", "calendar");
    const release = trackTranslations(["calendar"]);
    try {
      const earlier = switchLocale("zh-CN");
      await expect(switchLocale("ms")).resolves.toBe(true);
      await expect(earlier).resolves.toBe(false);
      expect(i18next.language).toBe("ms");
    } finally {
      release();
    }
  });
});
