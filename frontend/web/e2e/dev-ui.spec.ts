import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// /dev/ui exists only in the Vite dev server, which Playwright starts. No backend calls.
for (const theme of ["light", "dark"] as const) {
  test(`dev ui gallery has no axe violations in ${theme}`, async ({ page }) => {
    await page.goto("/dev/ui");
    await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: theme }).click();
    await expect(page.locator("html")).toHaveClass(theme === "dark" ? /dark/ : /^(?!.*dark)/);
    await expect(page.getByText("--primary", { exact: true })).toHaveCount(2);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
      [],
    );
  });
}
