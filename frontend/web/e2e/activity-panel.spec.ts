import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { activity, ADDRESS, MEMBER, mockBackend, VISITOR, type World } from "./activity-mock";
import { waitForFiniteAnimations } from "./animations";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";

// An activity opened from a list (ui-spec 7.2, D-39): the panel over the list, and the card's menu.
const TITLE = "Doubles night, intermediate";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const card = (page: Page) => page.getByRole("link", { name: /Doubles night/ }).first();
const panel = (page: Page) => page.getByRole("dialog", { name: TITLE });
const height = (page: Page) => page.evaluate(() => document.documentElement.scrollTop);

/** Explore with enough cards to scroll; the one the tests open is the 13th. */
async function longList(page: Page, world: World = VISITOR) {
  const sent = await mockBackend(page, world);
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: 20 }, (_, index) =>
          index === 12
            ? activity(world)
            : {
                ...activity(world),
                id: `00000000-0000-4000-8000-0000000003${String(index).padStart(2, "0")}`,
                public_slug: `Other${String(index).padStart(5, "0")}`,
                title: `Another plan ${index}`,
              },
        ),
        next_cursor: null,
      },
    }),
  );
  return sent;
}

for (const viewport of [PHONE, DESKTOP]) {
  test(`${viewport.width}: a card opens the panel, and Back returns to the same place`, async ({
    page,
  }) => {
    await longList(page);
    await page.setViewportSize(viewport);
    await page.goto("/explore?price=paid");
    await card(page).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 40));
    const before = await height(page);
    expect(before).toBeGreaterThan(100);

    await card(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(page).toHaveURL(/\/a\/Game1abcde$/);
    await expect(panel(page).getByText("3/8 joined")).toBeVisible();
    await expect(panel(page).getByText("Cheras", { exact: true })).toBeVisible();
    await expect(panel(page).getByText("Hosted by Mei Ling")).toBeVisible();
    await expect(panel(page).getByText(/Shuttles provided/)).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeVisible();
    // The list is still there, not drawn again, and it does not scroll.
    await page.mouse.move(viewport.width / 2, 20);
    await page.mouse.wheel(0, 300);
    await expect(page.getByText("Another plan 1", { exact: true })).toBeAttached();

    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/explore\?price=paid$/);
    expect(await height(page)).toBe(before);
    await expect(card(page)).toBeFocused();
  });

  test(`${viewport.width}: Escape, the close button and the page behind it close the panel`, async ({
    page,
  }) => {
    await longList(page);
    await page.setViewportSize(viewport);
    await page.goto("/explore");
    for (const close of [
      () => page.keyboard.press("Escape"),
      () => panel(page).getByRole("button", { name: "Close" }).click(),
      () => page.mouse.click(5, 5),
    ]) {
      await card(page).click();
      await expect(panel(page)).toBeVisible();
      await waitForFiniteAnimations(page);
      await close();
      await expect(panel(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/explore$/);
      await expect(card(page)).toBeFocused();
    }
  });
}

test("closing twice in a row goes back one step only", async ({ page }) => {
  await longList(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Explore", exact: true }).first().click();
  await card(page).click();
  await expect(panel(page)).toBeVisible();
  await waitForFiniteAnimations(page);
  await panel(page)
    .getByRole("button", { name: "Close" })
    .evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/explore$/);
});

test("a reload of the panel's address opens the full page, and Back the list", async ({ page }) => {
  await longList(page);
  await page.goto("/explore");
  await card(page).click();
  await expect(panel(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/a\/Game1abcde$/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("View details opens the page at its top; Back shows the panel over the list again", async ({
  page,
}) => {
  await longList(page);
  await page.setViewportSize(PHONE);
  await page.goto("/explore");
  await card(page).click();
  await panel(page).getByRole("link", { name: "View details" }).click();
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await height(page)).toBe(0);
  await page.goBack();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByText("Another plan 1", { exact: true })).toBeAttached();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/explore$/);
});

test("a click with Ctrl opens the full page in a new tab", async ({ page, context }) => {
  await longList(page);
  await page.goto("/explore");
  const opened = context.waitForEvent("page");
  await card(page).click({ modifiers: ["ControlOrMeta"] });
  expect(new URL((await opened).url()).pathname).toBe("/a/Game1abcde");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the list's data shows first; seats and Join wait for the server", async ({ page }) => {
  await longList(page);
  let answer = () => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/v1/activities/Game1abcde", async (route) => {
    await asked;
    await route.fulfill({ json: activity({ ...VISITOR, confirmed: 5 }) });
  });
  await page.goto("/explore");
  await card(page).click();
  await expect(panel(page)).toContainText("Cheras");
  await expect(panel(page)).toContainText(/RM\s12/);
  await expect(panel(page).getByText(/joined/)).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Join activity" })).toHaveCount(0);
  answer();
  await expect(panel(page).getByText("5/8 joined")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeVisible();
});

test("a read that fails keeps the list's data and offers Retry; a missing one says so", async ({
  page,
}) => {
  await longList(page);
  let status = 500;
  await page.route("**/api/v1/activities/Game1abcde", (route) =>
    status === 200
      ? route.fulfill({ json: activity(VISITOR) })
      : route.fulfill({ status, json: { error: { code: "INTERNAL", message: "x" } } }),
  );
  await page.goto("/explore");
  await card(page).click();
  await expect(panel(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await expect(panel(page)).toContainText("Cheras");
  status = 200;
  await panel(page).getByRole("button", { name: "Retry" }).click();
  await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  status = 404;
  await page.reload();
  await card(page).click();
  await expect(page.getByRole("dialog", { name: "This activity is not available" })).toBeVisible();
});

test("the level is chosen inside the panel, then the join carries it and the source", async ({
  page,
}) => {
  const world: World = { ...VISITOR, asksLevel: true, after: { ...MEMBER } };
  const sent = await longList(page, world);
  await page.setViewportSize(PHONE);
  await page.goto("/explore");
  await card(page).click();
  const join = panel(page).getByRole("button", { name: "Join activity" });
  await join.click();
  const step = page.getByRole("dialog", { name: "Your level" });
  await expect(step).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByText(/Shuttles provided/)).toHaveCount(0);
  await step.getByRole("button", { name: "Cancel" }).click();
  await expect(join).toBeFocused();

  await join.click();
  await step.getByRole("radio", { name: /Intermediate/ }).check();
  await step.getByRole("button", { name: "Join activity" }).click();
  await expect(panel(page).getByText("You're in.", { exact: true })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body).toEqual({
    version: 1,
    source: "explore",
    impression_id: null,
    level: "intermediate",
  });
  // Leaving is on the full page, and so is the address, also for a member (INV-20).
  await expect(panel(page).getByRole("button", { name: "Leave activity" })).toHaveCount(0);
  await expect(page.getByText(ADDRESS)).toHaveCount(0);
});

test("cards under the panel are not counted as seen in For You", async ({ page }) => {
  await mockBackend(page);
  const events: { type: string }[] = [];
  await page.route("**/api/v1/recommendations/events", (route) => {
    events.push(...(route.request().postDataJSON() as { events: { type: string }[] }).events);
    return route.fulfill({ status: 204 });
  });
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await card(page).click();
  await expect(panel(page)).toBeVisible();
  // A view takes one second; the queue is sent every five.
  await page.waitForTimeout(6_500);
  expect(events.map(({ type }) => type)).toEqual(["click"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => events.map(({ type }) => type), { timeout: 10_000 }).toContain("view");
});

test.describe("a phone's sheet", () => {
  test.use({ hasTouch: true, viewport: PHONE });

  const X = 100;

  /** One finger from the top of the sheet, ten moves down, with real touch events. */
  async function pull(page: Page, distance: number) {
    const y = (await panel(page).boundingBox())!.y + 60;
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", down?: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: down === undefined ? [] : [{ x: X, y: y + down }],
      });
    await send("touchStart", 0);
    for (let step = 1; step <= 10; step++) {
      await send("touchMove", (distance * step) / 10);
      await page.waitForTimeout(30);
    }
    return () => send("touchEnd");
  }

  /** 120 px in 60 ms. The events carry their own times: a busy computer must not slow it down. */
  async function swipe(page: Page) {
    const y = (await panel(page).boundingBox())!.y + 60;
    const touch = await page.context().newCDPSession(page);
    const start = Date.now() / 1000;
    for (const [type, down, ms] of [
      ["touchStart", 0, 0],
      ["touchMove", 30, 15],
      ["touchMove", 60, 30],
      ["touchMove", 90, 45],
      ["touchMove", 120, 60],
      ["touchEnd", null, 65],
    ] as const)
      await touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: down === null ? [] : [{ x: X, y: y + down }],
        timestamp: start + ms / 1000,
      });
  }

  test("a short pull springs back, a long one and a swipe close it", async ({ page }) => {
    await longList(page);
    await page.goto("/explore");
    await card(page).click();
    await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeVisible();
    await waitForFiniteAnimations(page);
    const top = (await panel(page).boundingBox())!.y;

    let release = await pull(page, 90);
    expect((await panel(page).boundingBox())!.y).toBeCloseTo(top + 90, 0);
    await page.waitForTimeout(150);
    await release();
    await waitForFiniteAnimations(page);
    expect((await panel(page).boundingBox())!.y).toBeCloseTo(top, 0);

    release = await pull(page, 330);
    await page.waitForTimeout(150);
    await release();
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/explore$/);

    await card(page).click();
    await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeVisible();
    await waitForFiniteAnimations(page);
    await swipe(page);
    await expect(panel(page)).toHaveCount(0);
  });

  test("a finger held on a card opens its menu, and letting go opens nothing", async ({ page }) => {
    await longList(page);
    await page.goto("/explore");
    await card(page).scrollIntoViewIfNeeded();
    const box = (await card(page).boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + 60, y: box.y + 40 }],
    });
    await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await waitForFiniteAnimations(page);
    await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/explore$/);
  });

  test("at 200% text the content scrolls without moving the sheet, and all of it is reachable", async ({
    page,
  }) => {
    await longList(page);
    await page.goto("/explore");
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    await card(page).click();
    await expect(panel(page).getByRole("button", { name: "Join activity" })).toBeInViewport();
    await waitForFiniteAnimations(page);
    const top = (await panel(page).boundingBox())!.y;
    const details = panel(page).getByRole("link", { name: "View details" });
    await expect(details).not.toBeInViewport({ ratio: 1 });
    await details.scrollIntoViewIfNeeded();
    await expect(details).toBeInViewport({ ratio: 1 });
    expect((await panel(page).boundingBox())!.y).toBeCloseTo(top, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  });
});

test.describe("the card's menu", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });
  const item = (page: Page, name: string) => page.getByRole("menuitem", { name });

  test("a right-click offers Open, Copy link and a new tab; Manage only to the host", async ({
    page,
    context,
  }) => {
    const world: World = { ...VISITOR };
    await longList(page, world);
    await page.goto("/explore");
    await card(page).click({ button: "right" });
    await expect(page.getByRole("menuitem")).toHaveText(["Open", "Copy link", "Open in new tab"]);
    await item(page, "Copy link").click();
    await expect(page.locator('[role="status"]').filter({ hasText: "Link copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      new URL("/share/activity/Game1abcde", page.url()).href,
    );

    await card(page).click({ button: "right" });
    const opened = context.waitForEvent("page");
    await item(page, "Open in new tab").click();
    expect(new URL((await opened).url()).pathname).toBe("/a/Game1abcde");

    await card(page).click({ button: "right" });
    await item(page, "Open").first().click();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    Object.assign(world, { role: "host", actions: ["manage"] });
    await page.reload();
    await card(page).click({ button: "right" });
    await item(page, "Manage").click();
    await expect(page).toHaveURL(/\/a\/Game1abcde\/manage$/);
  });

  test("the keyboard opens it, and Escape gives the focus back to the card", async ({ page }) => {
    await longList(page);
    await page.goto("/explore");
    await card(page).focus();
    await page.keyboard.press("Shift+F10");
    await expect(item(page, "Copy link")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await expect(card(page)).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await expect(item(page, "Open").first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeVisible();
  });

  test("an invite-only activity has no link to copy", async ({ page }) => {
    await mockBackend(page);
    await page.route("**/api/v1/activities?*", (route) =>
      route.fulfill({
        json: {
          items: [{ ...activity(VISITOR), visibility: "invite_only" }],
          next_cursor: null,
        },
      }),
    );
    await page.goto("/explore");
    await card(page).click({ button: "right" });
    await expect(page.getByRole("menuitem")).toHaveText(["Open", "Open in new tab"]);
  });
});

test("the panel and the menu work under the production CSP", async ({ page }) => {
  await useProductionCsp(page);
  await page.routeWebSocket("**/ws/me*", () => {});
  await longList(page);
  await page.goto("/explore");
  await card(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  await expect(panel(page)).toBeVisible();
  await waitForFiniteAnimations(page);
  await expectNoCspViolations(page);
});

const scan = (page: Page) =>
  new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();

for (const colorScheme of ["light", "dark"] as const)
  for (const viewport of [PHONE, DESKTOP])
    test(`axe is clean on the panel, its level step and the menu: ${viewport.width}, ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize(viewport);
      await longList(page, { ...VISITOR, asksLevel: true });
      await page.goto("/explore");
      await card(page).click({ button: "right" });
      await waitForFiniteAnimations(page);
      expect((await scan(page)).violations).toEqual([]);
      await page.getByRole("menuitem", { name: "Open", exact: true }).click();
      const join = panel(page).getByRole("button", { name: "Join activity" });
      await expect(join).toBeVisible();
      await waitForFiniteAnimations(page);
      expect((await scan(page)).violations).toEqual([]);
      await join.click();
      await expect(page.getByRole("dialog", { name: "Your level" })).toBeVisible();
      await waitForFiniteAnimations(page);
      expect((await scan(page)).violations).toEqual([]);
    });

for (const locale of ["zh-CN", "ms"])
  test(`nothing is cut or wider than a phone in ${locale}`, async ({ page }) => {
    await longList(page, { ...VISITOR, role: "visitor", actions: ["join_waitlist"], confirmed: 8 });
    await page.route("**/api/v1/users/me/settings", (route) =>
      route.fulfill({ json: { locale, theme: "light" } }),
    );
    await page.setViewportSize(PHONE);
    await page.goto("/explore");
    await card(page).click();
    await expect(panel(page).getByRole("button").first()).toBeVisible();
    await waitForFiniteAnimations(page);
    // The text itself: the light of the main button reaches past its edge on purpose.
    const cut = await panel(page).evaluate((dialog) =>
      [...dialog.querySelectorAll<HTMLElement>("button, a, h2, li, p")]
        .filter((el) => {
          const text = document.createRange();
          text.selectNodeContents(el);
          const [inner, outer] = [text.getBoundingClientRect(), el.getBoundingClientRect()];
          return inner.right > outer.right + 1 || inner.left < outer.left - 1;
        })
        .map((el) => el.textContent),
    );
    expect(cut).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  });
