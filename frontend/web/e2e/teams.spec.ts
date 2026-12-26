import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import { join } from "node:path";
import { waitForFiniteAnimations } from "./animations";
import { AREA, badminton, profile, regions, VIEWER } from "./activity-mock";
import { newPlace, pickDay, savedPlaces, tagCatalogue } from "./create-form";

test.use({ timezoneId: "UTC" });

const NOW = new Date("2026-12-18T08:00:00Z");
const ID = "00000000-0000-4000-8000-000000000110";
const SLUG = "Teams00012";
const VENUE = "00000000-0000-4000-8000-000000000115";
const MANAGE = `/a/${SLUG}/manage`;
const PEOPLE: [string, string | null][] = [
  ["Ada Lovelace", null],
  ["Sam Lee", "beginner"],
  ["Priya Nair", "advanced"],
  ["Muhammad Hafiz bin Abdul Rahman", "intermediate"],
  ["Nina Lim", "beginner"],
  ["Farah Aziz", null],
  ["Jonathan Goh", "advanced"],
  ["Mei Tan", "intermediate"],
];
const [ADA, SAM, PRIYA, HAFIZ, NINA, FARAH, JON, MEI] = PEOPLE.map(([name]) => name);

/** A backend that keeps teams by the rules of ADR 0030: version, roster token, who has a seat. */
async function stub(page: Page, { role = "host", locale = "en", activity = {} as object } = {}) {
  const levels = new Map(PEOPLE);
  let seat = PEOPLE.length;
  const world = {
    seats: new Map(PEOPLE.map(([name], index) => [name, index])),
    saved: null as string[][] | null,
    version: 0,
    /** The suggestions in turn. */
    suggestions: [
      [
        [ADA, SAM, PRIYA, HAFIZ],
        [NINA, FARAH, JON, MEI],
      ],
    ] as string[][][],
    refuse: null as { status: number; code: string } | null,
    asked: [] as number[],
    confirms: [] as { version: number; roster_token: string; teams: string[][] }[],
    patches: [] as object[],
    creates: [] as object[],
    join(name: string, level: string | null = null) {
      levels.set(name, level);
      world.seats.set(name, (seat += 1));
    },
    token: () => [...world.seats].map(([, since]) => since).join("-"),
  };
  const data = {
    id: ID,
    public_slug: SLUG,
    organiser_id: role === "host" ? VIEWER : ID,
    organiser_name: ADA,
    organiser_hidden: false,
    title: "Friday badminton",
    description: "Bring an extra shuttle.",
    category_id: badminton.id,
    asks_level: true,
    teams_enabled: true,
    status: "published",
    visibility: "public",
    version: 3,
    starts_at: "2026-12-18T10:00:00Z",
    ends_at: "2026-12-18T12:00:00Z",
    min_players: 4,
    max_players: 10,
    waitlist_capacity: 3,
    confirmed_count: PEOPLE.length,
    waitlist_count: 0,
    level: "all_levels",
    fee_minor_units: 1200,
    currency: "MYR",
    payment_note: null,
    meeting_point: null,
    tags: [],
    cancelled_at: null,
    cancellation_reason: null,
    venue: {
      id: VENUE,
      name: "Community Sports Hall",
      address: "18 Jalan Sukan",
      area_id: AREA,
      location_precision: "exact",
      latitude: 3.1,
      longitude: 101.6,
      maps_url: null,
    },
    viewer: {
      role,
      actions: role === "host" ? ["manage"] : ["leave"],
      join_blocked: null,
      last_level: null,
      rsvp: {
        id: role === "host" ? `r-${ADA}` : `r-${SAM}`,
        status: "confirmed",
        version: 1,
        queued_at: NOW,
        offer_expires_at: null,
        position: null,
        level: null,
      },
    },
    ...activity,
  };
  const person = (name: string) => ({
    rsvp_id: `r-${name}`,
    display_name: name,
    is_deleted: false,
    is_organiser: name === ADA,
  });
  const team = (names: string[], index: number) => ({
    team_no: index + 1,
    members: names.map(person),
  });
  const view = () => {
    const saved = world.saved?.map((names) => names.filter((name) => world.seats.has(name)));
    return {
      version: world.version,
      confirmed_at: saved ? NOW : null,
      teams: saved?.map(team) ?? null,
      without_team:
        role === "host"
          ? [...world.seats.keys()].filter((name) => !saved?.flat().includes(name)).map(person)
          : null,
      roster_token: role === "host" ? world.token() : null,
      can_edit: role === "host",
    };
  };
  const refuse = (status: number, code: string) => ({
    status,
    json: { error: { code, message: code } },
  });

  await page.clock.setFixedTime(NOW);
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/v1/users/me", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale, theme: "system" } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: [badminton] } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await savedPlaces(page, [data.venue]);
  await tagCatalogue(page);
  for (const reference of [ID, SLUG])
    await page.route(`**/api/v1/activities/${reference}`, (route) => {
      if (route.request().method() === "PATCH") {
        const patch = route.request().postDataJSON();
        world.patches.push(patch);
        Object.assign(data, patch, { version: data.version + 1 });
        // As the server: fewer than 4 spots turn teams off.
        if (data.max_players < 4) data.teams_enabled = false;
      }
      return route.fulfill({ json: data });
    });
  await page.route("**/api/v1/activities", (route) => {
    world.creates.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: data });
  });
  await page.route(`**/api/v1/activities/${ID}/gear*`, (route) =>
    route.fulfill({ json: { items: [], can_manage: true, can_use: true } }),
  );
  await page.route(`**/api/v1/activities/${ID}/risk`, (route) =>
    route.fulfill({ json: { warning: null } }),
  );
  await page.route(`**/api/v1/activities/${ID}/rsvps*`, (route) =>
    route.fulfill({
      json: {
        items: [...world.seats.keys()].map((name) => ({
          id: `r-${name}`,
          activity_id: ID,
          status: "confirmed",
          version: 1,
          is_organiser: name === ADA,
          is_deleted: false,
          display_name: name,
          queued_at: NOW,
          offer_expires_at: null,
          level: levels.get(name) ?? null,
        })),
        next_cursor: null,
      },
    }),
  );
  await page.route(`**/api/v1/activities/${ID}/teams/suggestion`, (route) => {
    world.asked.push(route.request().postDataJSON().team_count);
    if (world.refuse) return route.fulfill(refuse(world.refuse.status, world.refuse.code));
    const next = world.suggestions.shift()!;
    world.suggestions.push(next);
    return route.fulfill({ json: { teams: next.map(team), roster_token: world.token() } });
  });
  await page.route(`**/api/v1/activities/${ID}/teams`, (route) => {
    if (route.request().method() === "PUT") {
      const sent = route.request().postDataJSON();
      world.confirms.push(sent);
      if (sent.roster_token !== world.token() || sent.version !== world.version)
        return route.fulfill(refuse(409, "TEAMS_OUT_OF_DATE"));
      world.saved = sent.teams.map((ids: string[]) => ids.map((id) => id.replace("r-", "")));
      world.version += 1;
    }
    return route.fulfill({ json: view() });
  });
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
  let events = 0;
  /** A live event about the activity, once the page listens. */
  const tell = async (event_type: string) => {
    await expect.poll(() => sockets.length).toBeGreaterThan(0);
    events += 1;
    sockets.at(-1)!.send(
      JSON.stringify({
        event_version: 1,
        event_id: `event-${events}`,
        activity_id: ID,
        event_type,
        payload: { activity_id: ID },
      }),
    );
  };
  return { world, tell };
}

const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const names = (box: Locator) =>
  box
    .getByRole("listitem")
    .evaluateAll((rows) => rows.map((row) => row.querySelector("p,span")!.textContent));

async function check(page: Page, width: number) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map(({ id }) => id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

for (const width of [375, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`the host suggests, changes and confirms teams at ${width}px in ${theme}`, async ({
      page,
    }) => {
      const { world, tell } = await stub(page);
      world.suggestions.push([
        // Most of team 1 again, with Priya and Jonathan swapped, and the numbers the other way.
        [NINA, FARAH, PRIYA, MEI],
        [HAFIZ, SAM, JON, ADA],
      ]);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      const shot = async (state: string, fullPage = true) => {
        await check(page, width);
        if (process.env.TEAMS_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.TEAMS_SCREENSHOTS, `${width}-${theme}-${state}.png`),
            animations: "disabled",
            fullPage,
          });
      };
      await page.goto(`${MANAGE}?tab=teams`);
      await expect(group(page, "No team yet").getByRole("listitem")).toHaveCount(8);
      await expect(page.getByText("Level: Advanced")).toHaveCount(2);
      await shot("1-start");

      await page.getByRole("button", { name: "Suggest teams" }).click();
      await expect(group(page, "Team 2")).toBeVisible();
      expect(await names(group(page, "Team 1"))).toEqual([ADA, SAM, PRIYA, HAFIZ]);
      await shot("2-suggested");

      await page.getByRole("button", { name: "Shuffle again" }).click();
      await expect(page.getByText("Changed teams: 2").last()).toBeVisible();
      expect(await names(group(page, "Team 1"))).toEqual([HAFIZ, SAM, JON, ADA]);
      await expect(group(page, "Team 1").getByText("Was in team 2")).toHaveCount(1);
      await shot("3-shuffled");

      const button = page.getByRole("button", { name: `Move ${SAM}` });
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await button.click();
      await expect(page.getByRole("menuitemradio", { name: "Team 1 (4)" })).toBeChecked();
      await shot("4-menu", false);
      await page.getByRole("menuitemradio", { name: "Team 2 (4)" }).click();
      expect(await names(group(page, "Team 2"))).toEqual([NINA, FARAH, PRIYA, MEI, SAM]);

      world.join("Zara Osman", "beginner");
      world.seats.delete(NINA);
      await tell("rsvp.updated");
      const alert = page.getByRole("alert");
      await expect(alert).toContainText("Something changed since you started");
      expect(await names(group(page, "No team yet"))).toEqual(["Zara Osman"]);
      await expect(page.getByRole("button", { name: "Confirm teams" })).toBeDisabled();
      await shot("5-changed");
      await alert.getByRole("button", { name: "I have checked the teams" }).click();
      await page.getByRole("button", { name: "Choose a team for Zara Osman" }).click();
      await page.getByRole("menuitemradio", { name: "Team 1 (3)" }).click();
      await page.getByRole("button", { name: "Confirm teams" }).click();
      await expect(page.getByText("Members see these teams.")).toBeVisible();
      await expect(alert).toHaveCount(0);
      expect(world.confirms).toHaveLength(1);
      expect(world.confirms[0]).toMatchObject({ version: 0, roster_token: world.token() });
      await shot("6-confirmed");

      await page.getByRole("link", { name: "View activity" }).click();
      await expect(page.getByRole("link", { name: "Manage teams" })).toBeVisible();
      await expect(group(page, "Team 1")).toContainText("Zara Osman");
      await page.getByRole("link", { name: "Manage teams" }).click();
      await expect(page.getByRole("tab", { name: "Teams" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    test(`a member sees confirmed teams without levels at ${width}px in ${theme}`, async ({
      page,
    }) => {
      const { world, tell } = await stub(page, { role: "member" });
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(`/a/${SLUG}`);
      const teams = group(page, "Teams");
      await expect(teams).toContainText("The host has not confirmed the teams yet.");
      world.saved = [
        [ADA, SAM, PRIYA, HAFIZ],
        [NINA, FARAH, JON, MEI],
      ];
      world.version = 1;
      await tell("chat.message_created");
      await expect(group(page, "Team 1").getByRole("listitem")).toHaveText([
        `${ADA}Host`,
        `${SAM}You`,
        PRIYA,
        HAFIZ,
      ]);
      await expect(teams).not.toContainText(/Level|Beginner|Intermediate|Advanced/);
      await expect(teams.getByRole("button")).toHaveCount(0);
      await check(page, width);
      if (process.env.TEAMS_SCREENSHOTS) {
        await teams.evaluate((box) => box.scrollIntoView({ block: "center" }));
        await page.screenshot({
          path: join(process.env.TEAMS_SCREENSHOTS, `${width}-${theme}-7-member.png`),
          animations: "disabled",
        });
      }
    });

    test(`the switch on the form at ${width}px in ${theme}`, async ({ page }) => {
      const { world } = await stub(page, {
        activity: { teams_enabled: false, min_players: 2 },
      });
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      const shot = async (state: string) => {
        const spots = page.getByLabel("Total spots");
        await spots.evaluate((box) => box.scrollIntoView({ block: "center" }));
        await check(page, width);
        if (process.env.TEAMS_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.TEAMS_SCREENSHOTS, `${width}-${theme}-${state}.png`),
            animations: "disabled",
          });
      };
      await page.goto(MANAGE);
      const teams = page.getByRole("switch", { name: "Teams" });
      await expect(teams).not.toBeChecked();
      await expect(page.getByRole("tab", { name: "Teams" })).toHaveCount(0);
      await teams.click();
      await page.getByRole("button", { name: "Save changes" }).click();
      // The tab is there as soon as the server has turned teams on.
      await expect(page.getByRole("tab", { name: "Teams" })).toBeVisible();
      await shot("8-edit");
      await page.getByLabel("Total spots").fill("3");
      await expect(page.getByText(/Saving turns them off/)).toBeVisible();
      await expect(teams).toHaveCount(0);
      await shot("9-edit-off");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByRole("tab", { name: "Teams" })).toHaveCount(0);
      await expect(page.getByText(/Saving turns them off/)).toHaveCount(0);
      expect(world.patches).toEqual([
        { version: 3, teams_enabled: true },
        { version: 4, max_players: 3 },
      ]);

      await page.goto("/create");
      await expect(page.getByLabel("Activity name")).toBeVisible();
      await expect(teams).toHaveCount(0);
      await page.getByLabel("Activity name").fill("Doubles night");
      await page.getByLabel("Category").selectOption(badminton.id);
      await pickDay(page, "2026-12-20");
      await page.getByLabel("Starts").fill("20:00");
      await page.getByLabel("Ends").fill("22:00");
      await placeAndTeams(page, teams);
      await shot("10-create");
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await page.getByRole("button", { name: "Publish activity" }).click();
      await expect.poll(() => world.creates.length).toBe(1);
      expect(world.creates[0]).toMatchObject({ teams_enabled: true });
    });
  }
}

async function placeAndTeams(page: Page, teams: Locator) {
  await page.route("**/api/v1/venues", (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({ status: 201, json: { ...route.request().postDataJSON(), id: VENUE } }),
  );
  await newPlace(page, { name: "Court One", areaId: AREA, address: "1 Jalan SS2" });
  await teams.click();
  await expect(teams).toBeChecked();
}

test("teams are made and confirmed with the keyboard alone", async ({ page }) => {
  const { world } = await stub(page);
  for (const name of [NINA, FARAH, JON, MEI]) world.seats.delete(name);
  await page.goto(`${MANAGE}?tab=teams`);
  await page.getByRole("tab", { name: "Teams" }).focus();
  /** Tab until this has the focus, as a person would. */
  const reach = async (target: Locator, key = "Tab") => {
    for (let step = 0; step < 30; step += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press(key);
    }
    await expect(target).toBeFocused();
  };
  await reach(page.getByRole("button", { name: "Start with empty teams" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").first()).toHaveText("Empty teams: 2");
  await reach(page.getByRole("button", { name: `Choose a team for ${ADA}` }));
  for (const [name, next, team] of [
    [ADA, `Choose a team for ${SAM}`, 1],
    [SAM, `Choose a team for ${PRIYA}`, 2],
    [PRIYA, `Choose a team for ${HAFIZ}`, 1],
    [HAFIZ, `Move ${HAFIZ}`, 2],
  ] as const) {
    await page.keyboard.press("Enter");
    const choice = page.getByRole("menuitemradio", { name: `Team ${team} ` });
    await reach(choice, "ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: next, exact: true })).toBeFocused();
    await expect(page.getByRole("status").first()).toHaveText(`${name} is now in team ${team}.`);
  }
  // The focus is where one can see it, also after the menu has closed for good.
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: `Move ${HAFIZ}` })).toBeFocused();
  await expect(page.getByRole("button", { name: `Move ${HAFIZ}` })).toBeInViewport();
  // Esc closes the menu and changes nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: `Move ${HAFIZ}` })).toBeFocused();
  await reach(page.getByRole("button", { name: "Confirm teams" }));
  await page.keyboard.press("Enter");
  await expect(page.getByText("Members see these teams.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Teams", exact: true })).toBeFocused();
  expect(world.confirms[0].teams).toEqual([
    [`r-${ADA}`, `r-${PRIYA}`],
    [`r-${SAM}`, `r-${HAFIZ}`],
  ]);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test("a person moves to one of many teams, and the list of teams scrolls", async ({ page }) => {
    const { world } = await stub(page);
    for (let index = 0; index < 32; index += 1) world.join(`Player ${index + 1}`);
    await page.goto(`${MANAGE}?tab=teams`);
    await page.getByLabel("Number of teams").selectOption("20");
    await page.getByRole("button", { name: "Start with empty teams" }).tap();
    await page.getByRole("button", { name: `Choose a team for ${SAM}` }).tap();
    const menu = page.getByRole("menu");
    const last = page.getByRole("menuitemradio", { name: "Team 20 (0)" });
    const box = (await menu.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(812);
    await last.scrollIntoViewIfNeeded();
    await last.tap();
    expect(await names(group(page, "Team 20"))).toEqual([SAM]);
    await expect(group(page, "No team yet").getByRole("listitem")).toHaveCount(39);
  });
});

test("the roster and the teams follow who joins and leaves while the page is open", async ({
  page,
}) => {
  const { world, tell } = await stub(page);
  await page.goto(MANAGE);
  await page.getByRole("tab", { name: "RSVPs" }).click();
  await expect(page.getByText(NINA)).toBeVisible();
  world.join("Zara Osman", "beginner");
  await tell("rsvp.updated");
  await expect(page.getByText("Zara Osman")).toBeVisible();
  world.seats.delete(NINA);
  await tell("rsvp.updated");
  await expect(page.getByText(NINA)).toHaveCount(0);
  await page.getByRole("tab", { name: "Teams" }).click();
  await expect(group(page, "No team yet")).toContainText("Zara Osman");
  await expect(group(page, "No team yet")).not.toContainText(NINA);
});

test("after too many suggestions the host still makes teams by hand", async ({ page }) => {
  const { world } = await stub(page);
  world.refuse = { status: 429, code: "RATE_LIMITED" };
  await page.goto(`${MANAGE}?tab=teams`);
  await page.getByRole("button", { name: "Suggest teams" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "That was a lot of suggestions. Wait a few minutes, or make the teams by hand.",
  );
  world.refuse = { status: 503, code: "SERVICE_UNAVAILABLE" };
  await page.getByRole("button", { name: "Suggest teams" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Suggestions do not work right now. Try again later, or make the teams by hand.",
  );
  await page.getByRole("button", { name: "Start with empty teams" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(group(page, "Team 2")).toContainText("Nobody is in this team.");
});

const WORDS = {
  "zh-CN": {
    suggest: "帮我分队",
    again: "再分一次",
    team: "第 2 队",
    move: `给 ${SAM} 换队`,
    to: "第 2 队（4 人）",
    changed: /你开始分队后，情况有变/,
    waiting: "主办人还没确认分队。",
  },
  ms: {
    suggest: "Cadangkan pasukan",
    again: "Kocok semula",
    team: "Pasukan 2",
    move: `Pindahkan ${SAM}`,
    to: "Pasukan 2 (4)",
    changed: /Ada perubahan sejak anda bermula/,
    waiting: "Penganjur belum mengesahkan pasukan.",
  },
} as const;

for (const locale of ["zh-CN", "ms"] as const) {
  for (const width of [320, 375]) {
    test(`teams fit ${width}px in ${locale}`, async ({ page }) => {
      const words = WORDS[locale];
      const { world, tell } = await stub(page, { locale });
      await page.setViewportSize({ width, height: 812 });
      const fits = async () => {
        await check(page, width);
        const main = page.getByRole("main");
        // No raw key, and no button whose text is cut off.
        await expect(main).not.toContainText(/activity:|teams\.|\{\{/);
        expect(
          await main.getByRole("button").evaluateAll((all) =>
            all
              .filter((one) => {
                // The text itself: the light around a primary button is wider than the button.
                const text = document.createRange();
                text.selectNodeContents(one);
                const [inside, box] = [text.getBoundingClientRect(), one.getBoundingClientRect()];
                return (
                  inside.left < box.left ||
                  inside.right > box.right ||
                  box.left < 0 ||
                  box.right > innerWidth
                );
              })
              .map((one) => one.textContent),
          ),
        ).toEqual([]);
      };
      await page.goto(`${MANAGE}?tab=teams`);
      await page.getByRole("button", { name: words.suggest }).click();
      await expect(group(page, words.team)).toBeVisible();
      await page.getByRole("button", { name: words.again }).click();
      await page.getByRole("button", { name: words.move }).click();
      await page.getByRole("menuitemradio", { name: words.to }).click();
      world.join("Zara Osman");
      await tell("rsvp.updated");
      await expect(page.getByRole("alert")).toHaveText(words.changed);
      await fits();
      await page.goto(`/a/${SLUG}`);
      await fits();
    });
  }

  test(`a member waits for the teams in ${locale}`, async ({ page }) => {
    await stub(page, { role: "member", locale });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/a/${SLUG}`);
    await expect(page.getByText(WORDS[locale].waiting)).toBeVisible();
    await check(page, 375);
  });
}
