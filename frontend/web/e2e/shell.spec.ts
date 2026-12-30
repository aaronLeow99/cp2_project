import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Profile } from "../src/lib/api";
import { expectBackCloses, gotoFromOutside } from "./back";

// The signed-in shell with a mocked session (page.route); no backend needed.
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  bio: null,
  home_area_id: null,
  username: "ada",
  display_name: "Ada Lovelace",
  interests: [],
  home_point: null,
  consents: [],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ status: 200, json: profile }));
});

// Width -> expected floating navigation (web_architecture section 8, layout sample "Sidebar"):
// a phone bar inset 12 px from the sides and the bottom, or a rail or sidebar 12 px from the left.
const SHAPES = [
  { width: 375, shape: "bottom bar", navWidth: 351 },
  { width: 768, shape: "icon rail", navWidth: 80 },
  { width: 1440, shape: "sidebar", navWidth: 264 },
];

for (const { width, shape, navWidth } of SHAPES) {
  for (const scheme of ["light", "dark"] as const) {
    test(`shell is a ${shape} at ${width}px in ${scheme} with no axe violations`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(scheme === "dark" ? /dark/ : /^(?!.*dark)/);

      // No horizontal scrolling at any width.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      const nav = page.getByRole("navigation", { name: "Main" });
      const panel = shape === "bottom bar" ? nav : nav.locator("xpath=..");
      const box = await panel.boundingBox();
      expect(box?.width).toBe(navWidth);
      expect(box?.x).toBe(12);
      if (shape === "bottom bar") expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(888);
      else expect(box?.y).toBe(12);

      await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
      await expect(nav.getByRole("link", { name: "Explore" })).toHaveAttribute("href", "/explore");
      // T-W4.04: Chat is a page now.
      await expect(nav.getByRole("link", { name: "Chat" })).toHaveAttribute("href", "/chat");
      if (shape === "bottom bar") {
        const controls = [
          nav.getByRole("link", { name: "Home" }),
          nav.getByRole("link", { name: "Explore" }),
          nav.getByRole("link", { name: "Create" }),
          nav.getByRole("link", { name: "Chat" }),
          nav.getByRole("link", { name: "Notifications" }),
        ];
        await expect(nav.getByRole("listitem")).toHaveCount(controls.length);
        const styles = await Promise.all(
          controls.map((control) =>
            control.evaluate((element) => {
              const { x, width, height } = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              const icon = element.querySelector("svg")!.getBoundingClientRect();
              return {
                x,
                width,
                height,
                icon: icon.width,
                radius: style.borderRadius,
                background: style.backgroundColor,
                shadow: style.boxShadow,
              };
            }),
          ),
        );
        expect(styles.map(({ x }) => x)).toEqual(styles.map(({ x }) => x).sort((a, b) => a - b));
        expect(
          new Set(
            styles.map(({ width, height, radius, icon }) =>
              JSON.stringify({ width: width.toFixed(1), height, radius, icon }),
            ),
          ).size,
        ).toBe(1);
        expect(styles[2].background).toBe(styles[1].background);
        expect(styles[2].shadow).toBe(styles[1].shadow);
        await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
      } else {
        await expect(nav.getByRole("listitem")).toHaveCount(8);
        await expect(page.getByRole("button", { name: /Ada Lovelace/ })).toBeVisible();
      }
      if (shape === "sidebar") {
        await expect(
          panel.getByRole("button", { name: "Ada Lovelace @ada", exact: true }),
        ).toBeVisible();
        await expect(panel.getByText(profile.email, { exact: true })).toHaveCount(0);
      }

      // The text wordmark (D-14) shows at every width and fits inside the rail's 12 px padding.
      const mark = page.getByRole("link", { name: "GatherX", exact: true }).locator("visible=true");
      await expect(mark).toHaveCount(1);
      const markBox = await mark.boundingBox();
      const [left, right] =
        shape === "bottom bar" ? [0, width] : [(box?.x ?? 0) + 12, (box?.x ?? 0) + navWidth - 12];
      expect(markBox?.x ?? -1).toBeGreaterThanOrEqual(left);
      expect((markBox?.x ?? 0) + (markBox?.width ?? Infinity)).toBeLessThanOrEqual(right);

      // Let colour and opacity transitions finish, or axe measures a half-faded control.
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((item) => item.effect?.getComputedTiming().endTime !== Infinity)
            .map((item) => item.finished),
        ),
      );
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((violation) => `${violation.impact}: ${violation.id}`)).toEqual(
        [],
      );
    });
  }
}

for (const { width, shape } of SHAPES.slice(1)) {
  test(`the selection line of the ${shape} slides to the open page, and an item lights on hover`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const line = nav.locator("[data-selection-line]");
    const middle = async (locator: typeof line) => {
      const box = (await locator.boundingBox())!;
      return box.y + box.height / 2;
    };
    const home = nav.getByRole("link", { name: "Home" });
    const explore = nav.getByRole("link", { name: "Explore" });
    await expect
      .poll(async () => Math.abs((await middle(line)) - (await middle(home))))
      .toBeLessThan(1);
    const light = (part: "::before" | "::after") =>
      explore.evaluate((link, name) => getComputedStyle(link, name).opacity, part);
    expect(await light("::before")).toBe("0");
    await explore.hover();
    await expect.poll(() => light("::before")).toBe("1");
    await expect.poll(() => light("::after")).toBe("1");
    await explore.click();
    await expect(explore).toHaveAttribute("aria-current", "page");
    await expect
      .poll(async () => Math.abs((await middle(line)) - (await middle(explore))))
      .toBeLessThan(1);
    await expect(line).toHaveCSS("transition-duration", "0.25s, 0.15s");
    // The line marks the page, so its dot steps back.
    await expect.poll(() => light("::after")).toBe("0");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`account menu and drawer have no axe violations in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();
    await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    // Violation ids with the failing elements, so a failure names what to fix. Transitions and
    // menu animations finish first, or axe measures a half-faded control.
    const axe = async () => {
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((item) => item.effect?.getComputedTiming().endTime !== Infinity)
            .map((item) => item.finished),
        ),
      );
      return (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations.map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
      );
    };
    expect(await axe()).toEqual([]);
    if (process.env.SHELL_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.SHELL_SCREENSHOTS}/menu-1440-${scheme}.png` });
    await page.keyboard.press("Escape");

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Account" }).click();
    await expect(page.getByRole("dialog", { name: "Ada Lovelace" })).toBeVisible();
    expect(await axe()).toEqual([]);
  });
}

test("skip link moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("Back closes the account drawer, and a link in it replaces its entry", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/");
  const drawer = {
    dialog: page.getByRole("dialog", { name: "Ada Lovelace" }),
    open: () => page.getByRole("button", { name: "Account" }).click(),
  };
  await expectBackCloses(page, drawer);

  await page.goto("/");
  await drawer.open();
  await drawer.dialog.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(drawer.dialog).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(drawer.dialog).toHaveCount(0);
});
