import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppError, errorKey } from "./errors";
import { initI18n, useAppTranslation } from "./i18n";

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
});
