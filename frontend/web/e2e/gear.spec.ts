import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { openPart } from "./create-form";
import { expectBackCloses, expectQuestion, gotoFromOutside } from "./back";

const activityId = "00000000-0000-4000-8000-000000000711";
const hostId = "00000000-0000-4000-8000-000000000712";
const memberId = "00000000-0000-4000-8000-000000000713";
const areaId = "00000000-0000-4000-8000-000000000714";
const categoryId = "00000000-0000-4000-8000-000000000715";
const slug = "Gear0025XX";
const path = "/a/" + slug;
const starts = "2030-01-12T11:00:00Z";
const ends = "2030-01-12T13:00:00Z";
const fixtures = [
  { id: "shoes", kind: "personal", label: "Indoor shoes" },
  { id: "water", kind: "personal", label: "Water bottle" },
  { id: "cones", kind: "shared", label: "Court cones" },
  { id: "tube", kind: "shared", label: "Shuttle tube" },
];

async function mockGear(page: Page) {
  const world = {
    viewer: "host" as "host" | "member",
    phase: "before" as "before" | "started" | "ended",
    renamed: false,
    seen: false,
    conflict: false,
    deleted: false,
  };
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    route.fulfill({
      json: {
        id: world.viewer === "host" ? hostId : memberId,
        display_name: world.viewer === "host" ? "Mei Tan" : "Sam Lee",
        email: "fixture@example.com",
        email_verified: true,
        username: world.viewer,
        bio: null,
        home_area_id: areaId,
        home_point: null,
        interests: [],
        consents: [],
      } satisfies Profile,
    }),
  );
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: "en", theme: "system" } }),
  );
  await page.route("**/api/v1/regions", (route) =>
    route.fulfill({
      json: {
        items: [
          { id: areaId, name: "Petaling Jaya", level: "area", parent_id: null, sort_order: 0 },
        ],
      },
    }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: categoryId,
            code: "sports",
            name: "Sports",
            icon: "trophy",
            is_pilot: true,
            is_outdoor: false,
            asks_level: true,
            sort_order: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/activities/" + slug, (route) =>
    route.fulfill({
      json: {
        id: activityId,
        public_slug: slug,
        organiser_id: hostId,
        organiser_name: "Mei Tan",
        title: "Saturday doubles",
        description: "Two courts at the community hall.",
        category_id: categoryId,
        status: "published",
        visibility: "public",
        version: 1,
        starts_at: starts,
        ends_at: ends,
        min_players: 4,
        max_players: 8,
        confirmed_count: 6,
        waitlist_capacity: 4,
        waitlist_count: 0,
        level: "all_levels",
        fee_minor_units: 1200,
        currency: "MYR",
        payment_note: null,
        cancelled_at: null,
        cancellation_reason: null,
        venue: {
          id: "venue",
          area_id: areaId,
          name: "Community Sports Hall",
          address: "18 Jalan Sukan",
          latitude: 3.1,
          longitude: 101.6,
          location_precision: "exact",
          maps_url: null,
        },
        viewer:
          world.viewer === "host"
            ? { role: "host", actions: ["manage"], rsvp: null }
            : { role: "member", actions: world.phase === "before" ? ["leave"] : [], rsvp: null },
      },
    }),
  );
  const gear = "**/api/v1/activities/" + activityId + "/gear";
  await page.route(gear, (route) =>
    route.fulfill({
      json: {
        can_manage: world.viewer === "host" && world.phase === "before",
        can_use: world.phase !== "ended",
        items: fixtures
          .filter(({ id }) => id !== "tube" || !world.deleted)
          .map((item) => ({
            ...item,
            label: item.id === "tube" && world.renamed ? "Match shuttle tube" : item.label,
            label_version: item.id === "tube" && world.renamed ? 2 : 1,
            checked: item.id === "shoes" && world.viewer === "member",
            claimant_name:
              item.id === "tube"
                ? "Sam Lee"
                : item.id === "cones" && world.conflict
                  ? "Nina Lim"
                  : null,
            claimed_by_me: item.id === "tube" && world.viewer === "member",
            modified:
              item.id === "tube" && world.viewer === "member" && world.renamed && !world.seen,
          })),
      },
    }),
  );
  await page.route(gear + "/tube", (route) => {
    if (route.request().method() === "DELETE") world.deleted = true;
    else {
      expect(route.request().postDataJSON()).toEqual({ label: "Match shuttle tube" });
      world.renamed = true;
    }
    return route.fulfill({ status: 204 });
  });
  await page.route(gear + "/tube/claim", (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ label_version: 2 });
    world.seen = true;
    return route.fulfill({ status: 204 });
  });
  await page.route(gear + "/cones/claim", (route) => {
    world.conflict = true;
    return route.fulfill({ status: 409, json: { error: { code: "GEAR_ALREADY_CLAIMED" } } });
  });
  return world;
}

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`gear states at ${width}px in ${scheme}`, async ({ page }) => {
      test.setTimeout(60_000);
      const world = await mockGear(page);
      const fixedTime = (value: string) => page.clock.setFixedTime(new Date(value));
      await fixedTime("2030-01-12T08:00:00Z");
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const gear = page.getByRole("region", { name: "Gear checklist", exact: true });
      const row = (text: string) => gear.getByRole("listitem").filter({ hasText: text });
      const shot = async (state: string) => {
        const directory = process.env.GEAR_SCREENSHOTS;
        if (directory)
          await page.screenshot({
            path: join(directory, `${width}-${scheme}-${state}.png`),
            animations: "disabled",
          });
      };
      const manage = async () => {
        await page.goto(path + "/manage");
        await page.getByRole("tab", { name: "Gear checklist" }).click();
        await expect(gear.getByRole("list", { name: "Gear checklist" })).toBeVisible();
        await gear.evaluate((section) => {
          section.scrollIntoView({ block: "start" });
          window.scrollBy(0, -72);
        });
      };

      await page.goto("/create");
      const draft = await openPart(page, "Add what to bring");
      await draft.getByLabel("Item name").fill("Indoor shoes");
      await draft.getByRole("button", { name: "Add item" }).click();
      await draft.getByLabel("Item name").fill("Spare net");
      await draft.getByLabel("Item type").selectOption("shared");
      await draft.getByRole("button", { name: "Add item" }).click();
      await expect(draft.getByRole("listitem").filter({ hasText: "Spare net" })).toBeVisible();
      await draft.scrollIntoViewIfNeeded();
      await shot("01-create");
      await draft.getByLabel("Item name").fill("spare NET");
      await draft.getByRole("button", { name: "Add item" }).click();
      await expect(draft.getByRole("alert")).toContainText("unique name");

      world.viewer = "member";
      await page.goto(path);
      await expect(gear.getByRole("checkbox", { name: "Uncheck Indoor shoes" })).toBeChecked();
      await expect(
        row("Court cones").getByRole("button", { name: "Claim", exact: true }),
      ).toBeVisible();
      await expect(gear.getByRole("button", { name: "Rename" })).toHaveCount(0);
      await gear.scrollIntoViewIfNeeded();
      await shot("02-member");

      world.viewer = "host";
      await manage();
      await expect(gear.getByRole("button", { name: "Add item" })).toBeEnabled();
      await shot("03-host");
      await row("Shuttle tube").getByRole("button", { name: "Rename" }).click();
      const rename = page.getByRole("dialog", { name: "Rename" });
      await rename.getByLabel("Item name").fill("Match shuttle tube");
      await rename.getByRole("button", { name: "Save name" }).click();
      await expect(row("Match shuttle tube")).toBeVisible();
      await expect(row("Match shuttle tube").getByText("Claimed by Sam Lee")).toBeVisible();
      await row("Match shuttle tube").getByRole("button", { name: "Delete item" }).click();
      const remove = page.getByRole("dialog", { name: "Delete Match shuttle tube?" });
      await expect(remove.getByText(/Sam Lee holds this claim/)).toBeVisible();
      await shot("04-delete-confirm");
      await remove.getByRole("button", { name: "Cancel" }).click();

      world.phase = "started";
      await fixedTime("2030-01-12T11:30:00Z");
      await manage();
      await expect(gear.getByText(/locked after the activity starts/)).toBeVisible();
      await expect(gear.getByRole("button", { name: "Rename" })).toHaveCount(0);
      await expect(gear.getByRole("button", { name: "Claim", exact: true })).toBeEnabled();
      await shot("05-started-locked");
      world.phase = "ended";
      await fixedTime("2030-01-12T13:30:00Z");
      await manage();
      await expect(gear.getByText("This checklist is read-only.")).toBeVisible();
      await expect(gear.getByRole("button", { name: "Claim", exact: true })).toHaveCount(0);
      await expect(gear.getByRole("checkbox").first()).toBeDisabled();
      await shot("06-ended-read-only");

      world.phase = "before";
      world.viewer = "member";
      await fixedTime("2030-01-12T08:00:00Z");
      await page.goto(path);
      await gear.scrollIntoViewIfNeeded();
      await expect(row("Match shuttle tube").getByText("Modified", { exact: true })).toBeVisible();
      await shot("07-modified");
      await expect(row("Match shuttle tube").getByText("Modified", { exact: true })).toHaveCount(0);
      expect(world.seen).toBe(true);
      await row("Court cones").getByRole("button", { name: "Claim", exact: true }).click();
      await expect(gear.getByRole("alert")).toContainText("Someone else claimed");
      await expect(row("Court cones").getByText("Claimed by Nina Lim")).toBeVisible();
      await shot("08-claim-conflict");
      await waitForFiniteAnimations(page);
      const result = await new AxeBuilder({ page })
        .include("[aria-labelledby]")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(result.violations.map(({ id }) => id)).toEqual([]);
    });
  }
}

test("Back closes the gear dialogs, and asks before a new name is lost", async ({ page }) => {
  const world = await mockGear(page);
  await page.clock.setFixedTime(new Date("2030-01-12T08:00:00Z"));
  const manage = async () => {
    await gotoFromOutside(page, path + "/manage?tab=gear");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Gear checklist");
  };
  const row = page.getByRole("listitem").filter({ hasText: "Shuttle tube" });
  const rename = {
    dialog: page.getByRole("dialog", { name: "Rename" }),
    open: () => row.getByRole("button", { name: "Rename" }).click(),
  };
  await manage();
  await expectBackCloses(page, rename);
  await manage();
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "Delete Shuttle tube?" }),
    open: () => row.getByRole("button", { name: "Delete item" }).click(),
  });
  expect(world.deleted).toBe(false);

  await manage();
  const name = rename.dialog.getByLabel("Item name");
  await expectQuestion(page, {
    ...rename,
    change: () => name.fill("Match shuttle tube"),
    kept: () => expect(name).toHaveValue("Match shuttle tube"),
    cancel: rename.dialog.getByRole("button", { name: "Cancel" }),
  });
  expect(world.renamed).toBe(false);
});
