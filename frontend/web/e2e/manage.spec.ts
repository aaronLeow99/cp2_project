import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { join } from "node:path";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { newPlace, openPart, placeBox, savedPlaces, tagCatalogue } from "./create-form";
import { expectBackCloses, expectQuestion, gotoFromOutside } from "./back";

test.use({ timezoneId: "UTC" });

const NOW = new Date("2026-12-18T08:00:00Z");
const ID = "00000000-0000-4000-8000-000000000110";
const SLUG = "Manage0012";
const USER = "00000000-0000-4000-8000-000000000111";
const STATE = "00000000-0000-4000-8000-000000000112";
const AREA = "00000000-0000-4000-8000-000000000113";
const CATEGORY = "00000000-0000-4000-8000-000000000114";
const VENUE = "00000000-0000-4000-8000-000000000115";
const RSVP = "00000000-0000-4000-8000-000000000116";
const PATH = "/a/" + SLUG + "/manage";

async function stub(page: Page, staleFirst = true, more: object = {}) {
  const calls = {
    patches: [] as object[],
    cancelled: [] as object[],
    removes: [] as object[],
    labels: [] as object[],
  };
  const data = {
    id: ID,
    public_slug: SLUG,
    organiser_id: USER,
    organiser_name: "Mei Tan",
    title: "Friday badminton",
    description: "Bring an extra shuttle. All levels welcome.",
    category_id: CATEGORY,
    asks_level: true,
    status: "published",
    visibility: "public",
    version: 3,
    starts_at: "2026-12-18T10:00:00Z",
    ends_at: "2026-12-18T12:00:00Z",
    min_players: 4,
    max_players: 8,
    waitlist_capacity: 3,
    confirmed_count: 5,
    waitlist_count: 1,
    level: "all_levels",
    fee_minor_units: 1200,
    currency: "MYR",
    payment_note: null as string | null,
    meeting_point: null as string | null,
    tags: [] as string[],
    cancelled_at: null,
    cancellation_reason: null,
    venue: {
      id: VENUE,
      name: "Community Sports Hall",
      address: "18 Jalan Sukan",
      area_id: AREA,
      location_precision: "area",
      latitude: 3.1,
      longitude: 101.6,
      maps_url: null,
    },
    viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: null },
    ...more,
  };
  const profile: Profile = {
    id: USER,
    email: "mei@example.com",
    email_verified: true,
    display_name: "Mei Tan",
    username: "mei",
    bio: null,
    home_area_id: AREA,
    interests: [],
    home_point: null,
    consents: [],
  };
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: CATEGORY,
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
  await page.route("**/api/v1/regions", (route) =>
    route.fulfill({
      json: {
        items: [
          { id: STATE, level: "state", name: "Selangor", sort_order: 0, parent_id: null },
          { id: AREA, level: "area", name: "Petaling Jaya", sort_order: 0, parent_id: STATE },
        ],
      },
    }),
  );
  await savedPlaces(page, [data.venue]);
  await tagCatalogue(page);
  await page.route("**/api/v1/activities?mine=true*", (route) =>
    route.fulfill({
      json: { items: [data], next_cursor: null },
    }),
  );
  for (const reference of [ID, SLUG]) {
    await page.route("**/api/v1/activities/" + reference, (route) => {
      if (route.request().method() === "PATCH") {
        const patch = route.request().postDataJSON();
        calls.patches.push(patch);
        if (staleFirst && calls.patches.length === 1) {
          data.version += 1;
          return route.fulfill({
            status: 409,
            json: { error: { code: "STALE_ACTIVITY_VERSION" } },
          });
        }
        Object.assign(data, patch, { version: data.version + 1 });
      }
      return route.fulfill({ json: data });
    });
  }
  await page.route("**/api/v1/activities/" + ID + "/cancel", (route) => {
    calls.cancelled.push(route.request().postDataJSON());
    return route.fulfill({
      status: 409,
      json: { error: { code: "ACTIVITY_CANCELLATION_NOT_ALLOWED" } },
    });
  });
  let removed = false;
  await page.route("**/api/v1/activities/" + ID + "/rsvps*", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: RSVP,
            activity_id: ID,
            status: removed ? "withdrawn" : "confirmed",
            version: 1,
            is_organiser: false,
            display_name: "Sam Lee",
            queued_at: NOW,
            offer_expires_at: null,
            // The roster sends levels to the host alone (INV-29).
            level: "beginner",
          },
        ],
        next_cursor: null,
      },
    }),
  );
  await page.route("**/api/v1/activities/" + ID + "/rsvps/" + RSVP + "/remove", (route) => {
    calls.removes.push(route.request().postDataJSON());
    removed = true;
    return route.fulfill({ json: { id: RSVP, status: "withdrawn", version: 2 } });
  });
  let corrected = false;
  await page.route("**/api/v1/activities/" + ID + "/attendance*", (route) => {
    if (route.request().method() === "PUT") {
      calls.labels.push(route.request().postDataJSON());
      corrected = true;
      return route.fulfill({ json: { updated: 1 } });
    }
    return route.fulfill({
      json: {
        activity_version: data.version,
        activity_status: "published",
        verification_open: true,
        verification_opens_at: "2026-12-18T12:00:00Z",
        verification_deadline: "2026-12-19T12:00:00Z",
        next_cursor: null,
        items: [
          {
            rsvp_id: RSVP,
            display_name: "Sam Lee",
            label: corrected ? "no_show" : "attended",
            source: "organiser",
            label_version: corrected ? 2 : 1,
          },
          {
            rsvp_id: ID,
            display_name: "Nina Lim",
            label: "attended",
            source: "checkin",
            label_version: 1,
          },
        ],
      },
    });
  });
  return calls;
}

for (const width of [375, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test("host management states " + width + " " + theme, async ({ page }) => {
      const calls = await stub(page);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(PATH);
      const shot = async (state: string) => {
        if (process.env.MANAGE_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.MANAGE_SCREENSHOTS, [width, theme, state].join("-") + ".png"),
            animations: "disabled",
          });
      };
      const title = page.getByLabel("Activity name");
      await expect(title).toHaveValue("Friday badminton");
      await expect(page.getByLabel("Starts")).toHaveValue("18:00");
      // On a phone the five tabs scroll in their own row; the page does not get wider.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await shot("edit");
      await title.fill("Friday doubles");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByRole("alert")).toHaveText(/The activity changed/);
      await expect(title).toHaveValue("Friday doubles");
      await page.getByRole("alert").scrollIntoViewIfNeeded();
      await shot("conflict");
      await page.getByRole("button", { name: "Review latest version" }).click();
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByRole("heading", { name: "Friday doubles" })).toBeVisible();
      expect(calls.patches).toEqual([
        { title: "Friday doubles", version: 3 },
        { title: "Friday doubles", version: 4 },
      ]);

      const cancel = page.getByRole("button", { name: "Cancel activity" });
      // Last on the page: under the tab, whichever is open.
      const under = async () => {
        const panel = (await page.getByRole("tabpanel").boundingBox())!;
        expect((await cancel.boundingBox())!.y).toBeGreaterThanOrEqual(panel.y + panel.height);
      };
      await under();
      await cancel.scrollIntoViewIfNeeded();
      await shot("cancel-last");
      const dialog = page.getByRole("dialog");
      await cancel.click();
      await expect(dialog.getByText(/releases all places/)).toBeVisible();
      await shot("cancel-before");
      await dialog.getByRole("button", { name: "Keep activity" }).click();

      await page.getByRole("tab", { name: "RSVPs" }).click();
      await expect(page.getByText("Level: Beginner")).toBeVisible();
      await under();
      await shot("roster");
      if (theme === "light" && process.env.LEVEL_SCREENSHOTS) {
        for (const size of [390, 1440]) {
          await page.setViewportSize({ width: size, height: 900 });
          await page.screenshot({
            path: join(process.env.LEVEL_SCREENSHOTS, `${size}-host-roster.png`),
            animations: "disabled",
          });
        }
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      }
      await page.getByRole("button", { name: "Remove Sam Lee" }).click();
      await expect(dialog.getByRole("heading", { name: "Remove Sam Lee" })).toBeVisible();
      await shot("remove-confirmation");
      await dialog.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(page.getByText("Withdrawn", { exact: true })).toBeVisible();
      expect(calls.removes).toEqual([{ version: 1 }]);

      await page.clock.setFixedTime(new Date("2026-12-18T13:00:00Z"));
      await page.reload();
      await cancel.click();
      const confirmation = dialog.getByRole("checkbox", {
        name: "The activity did not take place",
      });
      await expect(confirmation).toBeVisible();
      await shot("cancel-after");
      await dialog.getByLabel("Reason").fill("Hall was closed");
      await expect(dialog.getByRole("button", { name: "Cancel for everyone" })).toBeDisabled();
      await confirmation.check();
      await dialog.getByRole("button", { name: "Cancel for everyone" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "This activity can no longer be cancelled.",
      );
      expect(calls.cancelled).toEqual([
        { version: 5, reason: "Hall was closed", no_activity_held: true },
      ]);
      await dialog.getByRole("button", { name: "Keep activity" }).click();
      // The reason is still typed in, so closing asks.
      await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();

      // The refresh kept the tab, also now that the activity is over.
      await expect(page.getByRole("tab", { selected: true })).toHaveText("RSVPs");
      await page.getByRole("tab", { name: "Attendance" }).click();
      await expect(page.getByText("Nina Lim")).toBeVisible();
      await expect(page.getByRole("button", { name: "Absent: Nina Lim" })).toHaveCount(0);
      await shot("attendance");
      await page.getByRole("button", { name: "Absent: Sam Lee" }).click();
      await expect(
        dialog.getByRole("heading", { name: "Correct attendance for Sam Lee" }),
      ).toBeVisible();
      await shot("correction");
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
      expect(results.violations.map(({ id }) => id)).toEqual([]);
      await dialog.getByLabel("Reason").fill("Corrected against the sign-in sheet");
      await dialog.getByRole("button", { name: "Save changes" }).click();
      await expect(dialog).toBeHidden();
      expect(calls.labels).toEqual([
        {
          action: "verify",
          activity_version: 5,
          label_version: 1,
          rsvp_id: RSVP,
          label: "no_show",
          correction_reason: "Corrected against the sign-in sheet",
        },
      ]);
    });
  }
}

test("hosted links to management and a visitor cannot open roster or attendance", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/hosted");
  await expect(page).toHaveURL("/history?filter=hosting");
  await page.getByRole("link", { name: /Friday badminton/ }).click();
  await expect(page).toHaveURL(PATH);
  // Direct access to a missing activity uses the same visibility response as the detail route.
  await page.route("**/api/v1/activities/" + SLUG, (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "This activity is not available" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "RSVPs" })).toHaveCount(0);
});

test("the host changes the activity level, and only the change is sent", async ({ page }) => {
  const calls = await stub(page, false);
  await page.goto(PATH);
  const level = page.getByLabel("Activity level");
  await expect(level).toHaveValue("all_levels");
  await level.selectOption("advanced");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Activity updated.")).toBeVisible();
  expect(calls.patches).toEqual([{ version: 3, level: "advanced" }]);
});

for (const width of [375, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`the note, the meeting point and the tags change and clear at ${width}px in ${theme}`, async ({
      page,
    }) => {
      const calls = await stub(page, false, {
        payment_note: "Pay at the door.",
        meeting_point: "Main entrance",
        tags: ["badminton"],
      });
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(PATH);
      const note = page.getByLabel("Payment note");
      const meeting = page.getByLabel("Meeting point");
      await expect(note).toHaveValue("Pay at the door.");
      await expect(meeting).toHaveValue("Main entrance");
      const tags = await openPart(page, "Add tags");
      await expect(tags.getByRole("checkbox", { name: "Badminton" })).toBeChecked();
      await tags.getByRole("checkbox", { name: "Indoors" }).check();
      await note.fill("Pay by transfer before Friday.");
      await meeting.fill("Blue tent");
      await tags.evaluate((box) => box.scrollIntoView({ block: "end" }));
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map(({ id }) => id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      const shots = process.env.FORM_API_SCREENSHOTS;
      if (shots)
        await page.screenshot({
          path: join(shots, `${width}-${theme}-manage.png`),
          animations: "disabled",
        });
      const save = page.getByRole("button", { name: "Save changes" });
      await save.click();
      await expect(page.getByText("Activity updated.")).toBeVisible();
      await expect(save).toBeDisabled();

      await note.fill("");
      await meeting.fill("");
      await tags.getByRole("checkbox", { name: "Badminton" }).uncheck();
      await tags.getByRole("checkbox", { name: "Indoors" }).uncheck();
      await save.click();
      await expect(save).toBeDisabled();
      expect(calls.patches).toEqual([
        {
          version: 3,
          meeting_point: "Blue tent",
          payment_note: "Pay by transfer before Friday.",
          tags: ["badminton", "indoors"],
        },
        { version: 4, meeting_point: null, payment_note: null, tags: [] },
      ]);
    });
  }
}

const SHORTFALL = {
  en: "You may be short of people on the day.",
  "zh-CN": "当天到场的人可能不够。",
  ms: "Mungkin tidak cukup orang pada hari itu.",
} as const;

/** The warning of ADR 0029, which a test can change; `asked` counts the requests. */
async function shortfall(page: Page, warning: string | null) {
  const calls = { asked: 0, warning, status: 200 };
  await page.route("**/api/v1/activities/" + ID + "/risk", (route) => {
    calls.asked += 1;
    return route.fulfill({ status: calls.status, json: { warning: calls.warning } });
  });
  await page.route("**/api/v1/activities/" + ID + "/gear*", (route) =>
    route.fulfill({ json: { items: [], can_manage: true, can_use: true } }),
  );
  return calls;
}

for (const width of [375, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`the host is told that too few may come at ${width}px in ${theme}`, async ({ page }) => {
      await stub(page, false, { confirmed_count: 7 });
      await shortfall(page, "may_fall_short");
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(PATH);
      const notice = page.getByRole("main").getByRole("status").filter({ hasText: SHORTFALL.en });
      const check = async (state: string) => {
        await expect(notice).toBeVisible();
        // In words only: never a number, a percentage or a name (INV-13).
        await expect(notice).not.toContainText(/[\d%]|Sam Lee|Nina Lim/);
        await waitForFiniteAnimations(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map(({ id }) => id)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        const shots = process.env.HOST_WARNING_SCREENSHOTS;
        if (!shots) return;
        await notice.evaluate((box) => box.scrollIntoView({ block: "center" }));
        await page.screenshot({
          path: join(shots, `${width}-${theme}-${state}.png`),
          animations: "disabled",
        });
      };
      await check("manage");
      await page.getByRole("link", { name: "View activity" }).click();
      await expect(page).toHaveURL("/a/" + SLUG);
      await check("activity");
    });
  }
}

for (const locale of ["zh-CN", "ms"] as const) {
  test(`the warning fits a phone in ${locale}`, async ({ page }) => {
    await stub(page, false, { confirmed_count: 7 });
    await shortfall(page, "may_fall_short");
    await page.route("**/api/v1/users/me/settings", (route) =>
      route.fulfill({ json: { locale, theme: "system" } }),
    );
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of [PATH, "/a/" + SLUG]) {
      await page.goto(path);
      await expect(page.getByText(SHORTFALL[locale])).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );
    }
  });
}

test("the warning follows who joins and leaves while the host edits", async ({ page }) => {
  await stub(page, false, { confirmed_count: 7 });
  const calls = await shortfall(page, "may_fall_short");
  const sockets: WebSocketRoute[] = [];
  await page.route("**/api/v1/ws-tickets", (route) =>
    route.fulfill({ status: 201, json: { ticket: "one-use", expires_in: 30 } }),
  );
  await page.routeWebSocket("**/ws/me?ticket=*", (ws) => {
    sockets.push(ws);
    ws.onMessage((frame) => {
      if (frame === "ping") ws.send(JSON.stringify({ type: "pong" }));
    });
  });
  const joined = (event_id: string) =>
    sockets[0]?.send(
      JSON.stringify({
        event_version: 1,
        event_id,
        activity_id: ID,
        event_type: "rsvp.updated",
        payload: { activity_id: ID },
      }),
    );
  await page.goto(PATH);
  const notice = page.getByText(SHORTFALL.en);
  await expect(notice).toBeVisible();
  await expect.poll(() => sockets.length).toBe(1);
  const title = page.getByLabel("Activity name");
  await title.fill("Friday doubles");

  calls.warning = null;
  joined("one-joined");
  await expect(notice).toHaveCount(0);
  calls.warning = "may_fall_short";
  joined("one-left");
  await expect(notice).toBeVisible();
  calls.status = 503;
  joined("no-answer");
  await expect(notice).toHaveCount(0);
  await expect(title).toHaveValue("Friday doubles");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("no warning is no promise, and nothing is asked once the activity has started", async ({
  page,
}) => {
  await stub(page, false, { confirmed_count: 7 });
  const calls = await shortfall(page, null);
  await page.goto(PATH);
  await expect(page.getByLabel("Activity name")).toHaveValue("Friday badminton");
  await expect.poll(() => calls.asked).toBeGreaterThan(0);
  await expect(page.getByText(/people on the day|enough people/)).toHaveCount(0);

  calls.asked = 0;
  await page.clock.setFixedTime(new Date("2026-12-18T10:00:00Z"));
  await page.reload();
  await expect(page.getByRole("tab", { name: "Attendance" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText("Nina Lim")).toBeVisible();
  expect(calls.asked).toBe(0);
});

test("a new name for the saved venue starts without its address, and a known name asks", async ({
  page,
}) => {
  const calls = await stub(page, false);
  await page.route("**/api/v1/venues", (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({
          json: {
            ...route.request().postDataJSON(),
            id: "00000000-0000-4000-8000-000000000118",
            address: "4 Jalan Lama",
            address_conflict: true,
            existing_address: "4 Jalan Lama",
          },
        }),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(PATH);
  await expect(placeBox(page)).toHaveAccessibleDescription(/18 Jalan Sukan/);
  await placeBox(page).fill("Old hall");
  await placeBox(page).press("Enter");
  const address = page.getByLabel("Address", { exact: true });
  await expect(address).toHaveValue("");
  await address.fill("19 Jalan Sukan");
  const save = page.getByRole("button", { name: "Save changes" });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("4 Jalan Lama");
  expect(calls.patches).toEqual([]);
  await page.getByRole("button", { name: "Use saved address" }).click();
  await expect(placeBox(page)).toHaveAccessibleDescription(/4 Jalan Lama/);
  await expect(save).toBeFocused();
  await save.click();
  await expect(page.getByText("Activity updated.")).toBeVisible();
  expect(calls.patches).toEqual([{ version: 3, venue_id: "00000000-0000-4000-8000-000000000118" }]);
});

test("venue edits create an authorised venue before patching the activity", async ({ page }) => {
  const calls = await stub(page, false);
  const created: object[] = [];
  const nextId = "00000000-0000-4000-8000-000000000117";
  await page.route("**/api/v1/venues", (route) => {
    if (route.request().method() === "GET") return route.fallback();
    const venue = route.request().postDataJSON();
    created.push(venue);
    return route.fulfill({ status: 201, json: { ...venue, id: nextId } });
  });
  await page.goto(PATH);
  await newPlace(page, { name: "New badminton hall", address: "19 Jalan Sukan" });
  await page.getByLabel("Starts").fill("18:30");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Activity updated.")).toBeVisible();
  expect(created).toEqual([
    { name: "New badminton hall", address: "19 Jalan Sukan", area_id: AREA },
  ]);
  expect(calls.patches).toEqual([
    {
      version: 3,
      venue_id: nextId,
      starts_at: "2026-12-18T10:30:00.000Z",
      ends_at: "2026-12-18T12:00:00.000Z",
    },
  ]);
});

test("Back closes the questions about a person and the whole activity", async ({ page }) => {
  const calls = await stub(page);
  const dialog = page.getByRole("dialog");
  await gotoFromOutside(page, PATH + "?tab=roster");
  await expectBackCloses(page, {
    dialog,
    open: () => page.getByRole("button", { name: "Remove Sam Lee" }).click(),
  });
  await gotoFromOutside(page, PATH);
  await expectBackCloses(page, {
    dialog,
    open: () => page.getByRole("button", { name: "Cancel activity" }).click(),
  });
  await page.clock.setFixedTime(new Date("2026-12-18T13:00:00Z"));
  await gotoFromOutside(page, PATH + "?tab=attendance");
  await expectBackCloses(page, {
    dialog,
    open: () => page.getByRole("button", { name: "Absent: Sam Lee" }).click(),
  });
  expect([calls.removes, calls.cancelled, calls.labels]).toEqual([[], [], []]);
});

test("a reason that was typed is not lost without a question", async ({ page }) => {
  const calls = await stub(page);
  await page.clock.setFixedTime(new Date("2026-12-18T13:00:00Z"));
  const dialog = page.getByRole("dialog");
  const reason = dialog.getByLabel("Reason");
  const typed = {
    dialog,
    change: () => reason.fill("The hall was closed"),
    kept: () => expect(reason).toHaveValue("The hall was closed"),
  };
  await gotoFromOutside(page, PATH);
  await expectQuestion(page, {
    ...typed,
    open: () => page.getByRole("button", { name: "Cancel activity" }).click(),
    cancel: dialog.getByRole("button", { name: "Keep activity" }),
  });
  await gotoFromOutside(page, PATH + "?tab=attendance");
  await expectQuestion(page, {
    ...typed,
    open: () => page.getByRole("button", { name: "Absent: Sam Lee" }).click(),
    // The button below the reason, before the X with the same name.
    cancel: dialog.getByRole("button", { name: "Close", exact: true }).first(),
  });
  expect([calls.cancelled, calls.labels]).toEqual([[], []]);
});

test("while the activity is being cancelled Back leaves the window open", async ({ page }) => {
  const calls = await stub(page);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/v1/activities/" + ID + "/cancel", async (route) => {
    await answered;
    return route.fallback();
  });
  await gotoFromOutside(page, PATH);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Cancel activity" }).click();
  await dialog.getByLabel("Reason").fill("The hall was closed");
  await dialog.getByRole("button", { name: "Cancel for everyone" }).click();
  await page.goBack();
  await page.goBack();
  await expect(dialog.getByLabel("Reason")).toHaveValue("The hall was closed");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  answer();
  await expect(dialog.getByRole("alert")).toHaveText("This activity can no longer be cancelled.");
  expect(calls.cancelled).toHaveLength(1);
  // The work is over, so Back asks again.
  await page.goBack();
  await expect(page.getByRole("alertdialog", { name: "Discard changes?" })).toBeVisible();
});

for (const { locale, keep, discard } of [
  { locale: "en", keep: "Keep editing", discard: "Discard" },
  { locale: "zh-CN", keep: "继续编辑", discard: "放弃" },
  { locale: "ms", keep: "Teruskan mengedit", discard: "Buang" },
]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`the question fits a small phone in ${locale}, ${colorScheme}`, async ({ page }) => {
      await stub(page);
      await page.addInitScript(
        (display) => localStorage.setItem("gatherx.display", JSON.stringify(display)),
        { locale, theme: colorScheme },
      );
      await page.route("**/api/v1/users/me/settings", (route) =>
        route.fulfill({ json: { locale, theme: colorScheme } }),
      );
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(PATH);
      await page.getByRole("main").getByRole("button").last().click();
      await page.getByRole("dialog").getByRole("textbox").fill("x");
      await page.goBack();
      const question = page.getByRole("alertdialog");
      await expect(question.getByRole("button", { name: discard, exact: true })).toBeVisible();
      await expect(question.getByRole("button", { name: keep, exact: true })).toBeVisible();
      await waitForFiniteAnimations(page);
      const box = (await question.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(
        await question.evaluate((element) =>
          [...element.querySelectorAll("button, h2, p")]
            .filter((item) => item.scrollWidth > item.clientWidth + 1)
            .map((item) => item.textContent),
        ),
      ).toEqual([]);
      const { violations } = await new AxeBuilder({ page })
        .include('[role="alertdialog"]')
        .analyze();
      expect(violations.map((violation) => violation.id)).toEqual([]);
    });
  }
}
