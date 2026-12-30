import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { Profile, Schemas } from "../src/lib/api";
import { draftView } from "../src/test/draft";
import { waitForFiniteAnimations } from "./animations";
import { newPlace, openPart, pickDay, placeBox, savedPlaces, tagCatalogue } from "./create-form";
import { expectBackCloses, gotoFromOutside } from "./back";

/*
 * Create (T-W3.01) with a mocked backend (page.route): the form, the live preview, the review,
 * one action that creates the draft and publishes it, the draft kept on the device, and the
 * recovery after a create that got no answer.
 */

const SELANGOR = "00000000-0000-4000-8000-000000000021";
const PJ = "00000000-0000-4000-8000-000000000020";
const BADMINTON = "00000000-0000-4000-8000-000000000031";
const regions = [
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 1 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];
const categories = [
  {
    id: BADMINTON,
    code: "sports",
    name: "Sports",
    icon: "trophy",
    asks_level: true,
    is_outdoor: false,
    sort_order: 0,
  },
];
/** A day the form accepts: at most 180 days ahead. */
const DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: PJ,
  interests: [],
  home_point: null,
  consents: [],
};
const draft = {
  id: "00000000-0000-4000-8000-0000000000a1",
  version: 1,
  public_slug: "AbCdE12345",
  status: "draft",
  title: "Friday doubles",
  starts_at: `${DAY}T12:00:00Z`,
};

type Calls = {
  venues: unknown[];
  creates: unknown[];
  keys: (string | undefined)[];
  publishes: unknown[];
};

async function mockBackend(
  page: Page,
  {
    verified = true,
    create = "ok",
    locale = "en",
    savedAddress = "",
  }: {
    verified?: boolean;
    create?: "ok" | "lost";
    locale?: "en" | "zh-CN" | "ms";
    /** The address "Court One" is already saved with. */
    savedAddress?: string;
  } = {},
) {
  const calls: Calls = { venues: [], creates: [], keys: [], publishes: [] };
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    route.fulfill({ json: { ...profile, email_verified: verified } }),
  );
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale, theme: "system" } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: categories } }),
  );
  await tagCatalogue(page);
  await page.route("**/api/v1/venues", (route) => {
    const sent = route.request().postDataJSON() as { name: string; address: string };
    calls.venues.push(sent);
    const conflict = Boolean(savedAddress) && sent.name === "Court One";
    return route.fulfill({
      json: {
        id: conflict ? "venue-saved" : "venue-new",
        area_id: PJ,
        name: sent.name,
        address: conflict ? savedAddress : sent.address,
        address_conflict: conflict,
        existing_address: conflict ? savedAddress : null,
      },
    });
  });
  await savedPlaces(page, []);
  await page.route("**/api/v1/activities", (route) => {
    const body = route.request().postDataJSON() as Schemas["ActivityCreate"];
    calls.creates.push(body);
    calls.keys.push(route.request().headers()["idempotency-key"]);
    if (create === "lost" && calls.keys.length === 1) return route.abort("connectionreset");
    const place = { venue: "Court One", area_id: PJ, address: "1 Jalan SS2" };
    return route.fulfill({ status: 201, json: { ...draft, ...draftView(body, place) } });
  });
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [draft], next_cursor: null } }),
  );
  await page.route(`**/api/v1/activities/${draft.id}/publish`, (route) => {
    calls.publishes.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...draft, status: "published", version: 2 } });
  });
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  return calls;
}

async function fill(page: Page) {
  await page.getByLabel("Activity name").fill("Friday doubles");
  await page.getByLabel("Category").selectOption(BADMINTON);
  await pickDay(page, DAY);
  await page.getByLabel("Starts").fill("20:00");
  await page.getByLabel("Ends").fill("22:00");
  await newPlace(page, { name: "Court One", areaId: PJ, address: "1 Jalan SS2" });
}

/** English review screenshots for PR 6, only when LEVEL_SCREENSHOTS names a folder. */
async function levelShot(page: Page, name: string) {
  const folder = process.env.LEVEL_SCREENSHOTS;
  if (!folder) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: join(folder, `${width}-${name}.png`), animations: "disabled" });
}

test("one action creates the draft and publishes it, then opens the activity", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/create");
  await expect(page.getByRole("heading", { level: 1, name: "Create an activity" })).toBeVisible();
  await fill(page);
  const preview = page.getByRole("complementary", { name: "How people will see it" });
  await expect(preview.getByRole("heading", { name: "Friday doubles" })).toBeVisible();
  await expect(preview.getByText("1/10 joined")).toBeVisible();
  // One activity level in every category, All levels by default (PR 6).
  const level = page.getByLabel("Activity level");
  await expect(level).toHaveValue("all_levels");
  await expect(preview.getByText("All levels")).toBeVisible();
  await level.selectOption("intermediate");
  await expect(preview.getByText("Intermediate")).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Check before you publish" });
  await expect(review.getByText("Court One, 1 Jalan SS2, Petaling Jaya")).toBeVisible();
  await expect(review.getByText("Intermediate")).toBeVisible();
  await review.getByRole("button", { name: "Publish activity" }).click();

  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.venues).toEqual([{ area_id: PJ, name: "Court One", address: "1 Jalan SS2" }]);
  expect(calls.creates).toHaveLength(1);
  expect(calls.creates[0]).toMatchObject({
    starts_at: `${DAY}T12:00:00.000Z`,
    ends_at: `${DAY}T14:00:00.000Z`,
    venue_id: "venue-new",
    visibility: "public",
    level: "intermediate",
  });
  expect(calls.creates[0]).not.toHaveProperty("skill_min");
  expect(calls.publishes).toEqual([{ version: 1, host_plays: true }]);
});

test("the shell's Create opens the page, and an unverified account is asked to verify", async ({
  page,
}) => {
  await mockBackend(page, { verified: false });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("link", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByRole("status").filter({ hasText: "Verify your email" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
});

test("the draft survives a reload, and a lost create reuses the original request after reload", async ({
  page,
}) => {
  const calls = await mockBackend(page, { create: "lost" });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/create");
  await fill(page);
  await page.getByLabel("Visibility").selectOption("unlisted");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish activity" }).click();
  await expect(page.getByRole("dialog").getByRole("alert").first()).toBeVisible();
  const screenshots = process.env.REVIEW_W3_SCREENSHOTS_DIR;
  if (screenshots)
    await page.screenshot({ path: `${screenshots}/03-create-response-lost.png`, fullPage: true });

  await page.reload();
  await expect(page.getByLabel("Activity name")).toHaveValue("Friday doubles");
  await expect(page.getByLabel("Address")).toHaveValue("1 Jalan SS2");
  await expect(page.getByLabel("Visibility")).toHaveValue("unlisted");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  if (screenshots)
    await page.screenshot({ path: `${screenshots}/04-create-retry.png`, fullPage: true });
  await page.getByRole("button", { name: "Publish activity" }).click();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.creates).toHaveLength(2);
  expect(calls.creates[0]).toMatchObject({ visibility: "unlisted" });
  expect(calls.creates[0]).toEqual(calls.creates[1]);
  expect(calls.keys[0]).toBeTruthy();
  expect(calls.keys[0]).toEqual(calls.keys[1]);
  expect(calls.publishes).toEqual([{ version: 1, host_plays: true }]);
});

test("a refresh keeps the category and the area of the draft in the form", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.goto("/create");
  await fill(page);
  await page.reload();
  const category = page.getByLabel("Category");
  const area = page.getByLabel("Area", { exact: true });
  await expect(category).toHaveValue(BADMINTON);
  await expect(area).toHaveValue(PJ);
  // Passing through both with the keyboard changes nothing.
  for (const field of [category, area]) {
    await field.focus();
    await page.keyboard.press("Tab");
    await expect(field).not.toBeFocused();
  }
  await page.getByLabel("Activity name").fill("Saturday doubles");
  await page.reload();
  await expect(page.getByLabel("Activity name")).toHaveValue("Saturday doubles");
  await expect(category).toHaveValue(BADMINTON);
  await expect(area).toHaveValue(PJ);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish activity" }).click();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.creates).toMatchObject([{ title: "Saturday doubles", category_id: BADMINTON }]);
  expect(calls.venues).toMatchObject([{ name: "Court One", area_id: PJ }]);
});

test("two tabs publish the same shared draft only once", async ({ page, context }) => {
  const first = await mockBackend(page);
  const other = await context.newPage();
  const second = await mockBackend(other);
  for (const tab of [page, other]) {
    await tab.setViewportSize({ width: 1024, height: 900 });
    await tab.route(`**/api/v1/activities/${draft.id}`, (route) =>
      route.fulfill({ json: { ...draft, status: "published", version: 2 } }),
    );
  }
  await page.goto("/create");
  await fill(page);
  await other.goto("/create");
  await expect(other.getByLabel("Activity name")).toHaveValue("Friday doubles");
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Publish", exact: true }).click();
  }
  await Promise.all(
    [page, other].map((tab) => tab.getByRole("button", { name: "Publish activity" }).click()),
  );
  for (const tab of [page, other]) await expect(tab).toHaveURL(/\/a\/AbCdE12345$/);
  expect(first.creates.length + second.creates.length).toBe(1);
  expect(first.publishes.length + second.publishes.length).toBe(1);
});

test("signing out removes the create draft and the display settings from the device", async ({
  page,
}) => {
  await mockBackend(page);
  await page.route("**/api/v1/auth/logout", (route) => route.fulfill({ status: 204 }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/create");
  await page.getByLabel("Activity name").fill("Friday doubles");
  const stored = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter(
        (name) => name.startsWith("gatherx.create.") || name === "gatherx.display",
      ),
    );
  await expect.poll(stored).toContain(`gatherx.create.${profile.id}`);
  // A draft another account left on this device goes too.
  await page.evaluate(() => localStorage.setItem("gatherx.create.someone-else", "{}"));
  await page.getByRole("button", { name: /Ada Lovelace/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await stored()).toEqual([]);
});

test("the form works with the keyboard alone", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/create");
  await fill(page);
  const play = page.getByRole("switch", { name: "I'm joining" });
  await play.focus();
  await page.keyboard.press("Space");
  await expect(play).not.toBeChecked();
  const review = page.getByRole("button", { name: "Publish", exact: true });
  await review.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Check before you publish" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("You host without taking a spot.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(review).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Publish activity" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.publishes).toEqual([{ version: 1, host_plays: false }]);
});

for (const width of [375, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`a saved name with another address asks first at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      const calls = await mockBackend(page, { savedAddress: "9 Jalan Lama, Section 17" });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/create");
      await fill(page);
      const publish = page.getByRole("button", { name: "Publish activity" });
      const review = page.getByRole("dialog", { name: "Check before you publish" });
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await publish.click();

      await expect(review.getByRole("alert")).toContainText("9 Jalan Lama, Section 17");
      const use = review.getByRole("button", { name: "Use saved address" });
      const rename = review.getByRole("button", { name: "Change place name" });
      await expect(use).toBeInViewport({ ratio: 1 });
      await expect(rename).toBeInViewport({ ratio: 1 });
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      const shots = process.env.CONFLICT_SCREENSHOTS;
      if (shots) await page.screenshot({ path: join(shots, `conflict-${width}-${scheme}.png`) });
      expect(calls.creates).toEqual([]);

      if (scheme === "light") {
        await use.click();
        await expect(review.getByText("Court One, 9 Jalan Lama, Section 17")).toBeVisible();
        await expect(publish).toBeFocused();
      } else {
        await rename.click();
        await expect(placeBox(page)).toBeFocused();
        await expect(placeBox(page)).toHaveAccessibleDescription(/You already have a place/);
        await placeBox(page).fill("Court One Annex");
        await placeBox(page).press("Enter");
        await expect(page.getByLabel("Address", { exact: true })).toHaveValue("1 Jalan SS2");
        await page.getByRole("button", { name: "Publish", exact: true }).click();
      }
      await publish.click();
      await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
      expect(calls.creates).toHaveLength(1);
      expect(calls.creates[0]).toMatchObject({
        venue_id: scheme === "light" ? "venue-saved" : "venue-new",
      });
    });

    test(`the open place list and folded parts have no axe violations at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/create");
      await expect(page.getByLabel("Category")).toContainText("Sports");
      const check = async () => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
      };
      await placeBox(page).fill("pe");
      const list = page.getByRole("listbox", { name: "Places found" });
      await expect(list.getByRole("option", { name: /Petaling Jaya/ })).toBeVisible();
      await page.keyboard.press("ArrowDown");
      if (width === 375) {
        // The list got longer while typing; its end is still above the bottom bar.
        const box = (await list.boundingBox())!;
        const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
      }
      await check();
      await page.keyboard.press("Escape");
      await openPart(page, "Add what to bring");
      await openPart(page, "Advanced settings");
      await check();
    });

    test(`tags, a meeting point and a place in another area go along at ${width}px in ${scheme}`, async ({
      page,
    }) => {
      const calls = await mockBackend(page);
      const CHERAS = "00000000-0000-4000-8000-000000000022";
      await page.route("**/api/v1/regions", (route) =>
        route.fulfill({
          json: { items: [...regions, { ...regions[1], id: CHERAS, code: "chr", name: "Cheras" }] },
        }),
      );
      const searches: string[] = [];
      await page.route(/\/api\/v1\/venues\?/, (route) => {
        searches.push(new URL(route.request().url()).search);
        return route.fulfill({
          json: [{ id: "venue-far", area_id: CHERAS, name: "Arena Hall", address: "3 Jalan Raja" }],
        });
      });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      const shot = async (name: string) => {
        const folder = process.env.FORM_API_SCREENSHOTS;
        if (folder)
          await page.screenshot({
            path: join(folder, `${width}-${scheme}-${name}.png`),
            animations: "disabled",
          });
      };
      const check = async () => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      };
      await page.goto("/create");
      await fill(page);

      // The home area is Petaling Jaya, yet the search finds a place in Cheras.
      await placeBox(page).fill("Arena");
      await page.getByRole("option", { name: /Arena Hall.*Cheras/ }).click();
      await expect(placeBox(page)).toHaveAccessibleDescription("3 Jalan Raja, Cheras");
      expect(searches.at(-1)).toBe("?q=Arena");
      expect(searches.filter((search) => search.includes("area_id"))).toEqual([]);
      const meeting = page.getByLabel("Meeting point");
      await meeting.fill("Main entrance, beside the lift");
      await expect(meeting).toHaveAccessibleDescription(/Only you and confirmed members see it/);
      await placeBox(page).evaluate((box) => box.scrollIntoView({ block: "start" }));
      await page.evaluate(() => window.scrollBy(0, -120));
      await shot("place");

      const part = await openPart(page, "Add tags");
      const sports = part.getByRole("group", { name: "Sports" });
      await expect(sports.getByRole("checkbox")).toHaveCount(6);
      await expect(part.getByRole("checkbox", { name: "Karaoke" })).toHaveCount(0);
      for (const name of ["Badminton", "Futsal", "Tennis", "Volleyball"])
        await sports.getByRole("checkbox", { name, exact: true }).check();
      await part.getByRole("checkbox", { name: "Indoors" }).check();
      await expect(part.getByText("5 of 5 chosen.")).toBeVisible();
      await expect(part.getByRole("checkbox", { name: "Basketball" })).toBeDisabled();
      await part.evaluate((box) => box.scrollIntoView({ block: "center" }));
      await check();
      await shot("tags");

      await page.getByRole("button", { name: "Publish", exact: true }).click();
      const review = page.getByRole("dialog", { name: "Check before you publish" });
      await expect(review.getByText("Main entrance, beside the lift")).toBeVisible();
      await expect(
        review.getByText("Badminton, Futsal, Tennis, Volleyball, Indoors"),
      ).toBeVisible();
      await check();
      await shot("review");

      // Too many in an hour: the reason, and nothing is lost.
      await page.route("**/api/v1/activities", (route) =>
        route.fulfill({ status: 429, json: { error: { code: "RATE_LIMITED", message: "x" } } }),
      );
      const publish = review.getByRole("button", { name: "Publish activity" });
      await publish.click();
      await expect(review.getByRole("alert").first()).toContainText(
        "You created too many activities in the last hour.",
      );
      await check();
      await shot("limit");
      await page.unroute("**/api/v1/activities");
      await page.route("**/api/v1/activities", (route) => {
        calls.creates.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: draft });
      });
      await publish.click();
      await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
      expect(calls.venues).toEqual([]);
      expect(calls.creates).toHaveLength(1);
      expect(calls.creates[0]).toMatchObject({
        venue_id: "venue-far",
        meeting_point: "Main entrance, beside the lift",
        tags: ["badminton", "futsal", "tennis", "volleyball", "indoors"],
      });
    });
  }
}

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Create has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      const check = async () => {
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      };
      await page.goto("/create");
      await expect(page.getByLabel("Category")).toContainText("Sports");
      await check();
      // Errors on every required field.
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByLabel("Activity name")).toHaveAttribute("aria-invalid", "true");
      await check();
      await fill(page);
      await page.getByLabel("Paid").check();
      await page.getByLabel("Fee per person (RM)").fill("12.50");
      if (width < 1024) {
        await page.getByRole("button", { name: "Preview" }).click();
        await expect(page.getByRole("dialog", { name: "How people will see it" })).toBeVisible();
        await check();
        await page.keyboard.press("Escape");
      }
      if (scheme === "light" && (width === 390 || width === 1440)) {
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await page.getByLabel("Activity level").selectOption("beginner");
        await page.getByLabel("Activity level").scrollIntoViewIfNeeded();
        await levelShot(page, "create-level");
      }
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Check before you publish" })).toBeVisible();
      await check();
    });
  }
}

test("a finger picks a saved place, and Today needs no calendar", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const calls = await mockBackend(page);
  await savedPlaces(page, [
    { id: "venue-mine", area_id: PJ, name: "Court One", address: "1 Jalan SS2" },
  ]);
  await page.goto("/create");
  await page.getByLabel("Activity name").fill("Friday doubles");
  await page.getByLabel("Category").selectOption(BADMINTON);
  await page.getByRole("radio", { name: "Today" }).tap();
  await expect(page.getByRole("radio", { name: "Today" })).toBeChecked();
  await expect(page.getByLabel("Date", { exact: true })).toHaveCount(0);
  // Another day, so that the start is always far enough away.
  await pickDay(page, DAY);
  await page.getByLabel("Starts").fill("20:00");
  await page.getByLabel("Ends").fill("22:00");
  await placeBox(page).tap();
  const list = (await page.getByRole("listbox", { name: "Places found" }).boundingBox())!;
  expect(list.x).toBeGreaterThanOrEqual(0);
  expect(list.x + list.width).toBeLessThanOrEqual(375);
  // All of the list is above the bottom bar, and the three days sit in one row.
  const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  expect(list.y + list.height).toBeLessThanOrEqual(nav.y);
  const days = await page
    .getByRole("radiogroup", { name: "Day" })
    .getByRole("radio")
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().y));
  expect(new Set(days).size).toBe(1);
  await page.getByRole("option", { name: /Court One/ }).tap();
  await expect(placeBox(page)).toHaveAccessibleDescription("1 Jalan SS2, Petaling Jaya");
  await expect(page.getByLabel("Address")).toHaveCount(0);
  await page.getByRole("switch", { name: "Waitlist" }).tap();
  await page.getByRole("button", { name: "Save draft" }).tap();
  await expect(page.getByText("Draft saved on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).tap();
  await page.getByRole("button", { name: "Publish activity" }).tap();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.venues).toEqual([]);
  expect(calls.creates[0]).toMatchObject({ venue_id: "venue-mine", waitlist_capacity: 0 });
  await context.close();
});

for (const [locale, publish, place] of [
  ["zh-CN", "发布", "地点"],
  ["ms", "Terbitkan", "Tempat"],
] as const) {
  test(`the whole form fits a 375px phone in ${locale}`, async ({ page }) => {
    await mockBackend(page, { locale });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/create");
    await page.getByRole("combobox", { name: place, exact: true }).fill("pe");
    await page
      .getByRole("option", { name: /Petaling Jaya/ })
      .first()
      .click();
    await page.locator("#create-category_id").selectOption(BADMINTON);
    for (const part of await page.locator("details summary").all()) await part.click();
    await expect(page.locator("details").getByRole("checkbox")).toHaveCount(8);
    await page.getByRole("button", { name: publish, exact: true }).click();
    await expect(page.getByRole("combobox", { name: place, exact: true })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    // Nothing is wider than the page, and no choice or button is cut (a legend for screen readers
    // alone has no box to be cut by).
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    const cut = await page
      .locator("main button, main label, main summary, main legend:not(.sr-only)")
      .evaluateAll((all) =>
        all
          .filter((one) => {
            // The text itself: the light around a main button is outside it on purpose.
            const text = document.createRange();
            text.selectNodeContents(one);
            const box = one.getBoundingClientRect();
            return [...text.getClientRects()].some(
              (rect) => rect.left < box.left - 1 || rect.right > box.right + 1,
            );
          })
          .map((one) => one.textContent),
      );
    expect(cut).toEqual([]);
  });
}

test("Back closes the preview and the check before publishing; the form stays", async ({
  page,
}) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoFromOutside(page, "/create");
  await fill(page);
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "How people will see it" }),
    open: () => page.getByRole("button", { name: "Preview" }).click(),
    param: "open=preview",
  });

  // The draft on the device fills the form again.
  await gotoFromOutside(page, "/create");
  await expect(page.getByLabel("Activity name")).toHaveValue("Friday doubles");
  const review = page.getByRole("dialog", { name: "Check before you publish" });
  const open = () => page.getByRole("button", { name: "Publish", exact: true }).click();
  await expectBackCloses(page, { dialog: review, open });

  // The published activity takes the place of the window: Back goes to the form.
  await gotoFromOutside(page, "/create");
  await open();
  await review.getByRole("button", { name: "Publish activity" }).click();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(calls.publishes).toHaveLength(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/create$/);
  await expect(review).toHaveCount(0);
});
