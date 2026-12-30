import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { waitForFiniteAnimations } from "./animations";

// /dev/ui exists only in the Vite dev server, which Playwright starts. No backend calls.
for (const theme of ["light", "dark"] as const) {
  test(`dev ui gallery has no axe violations in ${theme}`, async ({ page }) => {
    await page.goto("/dev/ui");
    await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: theme }).click();
    await expect(page.locator("html")).toHaveClass(theme === "dark" ? /dark/ : /^(?!.*dark)/);
    await expect(page.getByText("--primary", { exact: true })).toHaveCount(2);
    await waitForFiniteAnimations(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
      [],
    );
  });
}

test("dev ui language switch shows zh-CN and ms text", async ({ page }) => {
  await page.goto("/dev/ui");
  const language = page.getByRole("group", { name: "Language" });
  await language.getByRole("button", { name: "简体中文" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("cell", { name: "登录 GatherX" })).toBeVisible();
  await language.getByRole("button", { name: "Bahasa Melayu" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ms");
  await expect(page.getByRole("cell", { name: "Log masuk ke GatherX" })).toBeVisible();
  await expect(page.getByText("pending").first()).toBeVisible();
});

for (const theme of ["light", "dark"] as const) {
  test(`dev ui toasts are a status and an alert, take no focus and pass axe in ${theme}`, async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: theme }).click();
    const success = page.getByRole("button", { name: "Show success toast" });
    await success.click();
    await page.getByRole("button", { name: "Show error toast" }).click();
    await expect(
      page.locator('[role="status"]').filter({ hasText: "You're in. See you there." }),
    ).toBeVisible();
    const alert = page.locator('[role="alert"]').filter({ hasText: "filled up" });
    await expect(alert).toBeVisible();
    await expect(page.getByRole("button", { name: "Show error toast" })).toBeFocused();
    // The library has a font of its own; the text is in the product's.
    const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font).toMatch(/^"?Inter\b/);
    await expect(alert.getByText("filled up")).toHaveCSS("font-family", font);
    await waitForFiniteAnimations(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
      [],
    );
  });
}
