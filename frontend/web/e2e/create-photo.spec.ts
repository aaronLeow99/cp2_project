import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { Schemas } from "../src/lib/api";
import { draftView } from "../src/test/draft";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, gotoFromOutside } from "./back";
import { newPlace, pickDay, savedPlaces, tagCatalogue } from "./create-form";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";

// The photo on Create (ADR 0031, ui-spec 7.2) with a mocked backend: chosen and cut in the real
// browser, kept on the page, and sent between the draft and the publish.
const PJ = "00000000-0000-4000-8000-000000000020";
const SPORTS = "00000000-0000-4000-8000-000000000031";
const ID = "00000000-0000-4000-8000-0000000000a1";
const DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const AGAIN = "The photo you chose was not kept. Choose it again.";
const CHANGED = "This activity just changed. Check the details and try again.";
const NOT_YET = "The activity is not published yet. You can also publish it without the photo.";

async function serve(page: Page) {
  let activity = {
    id: ID,
    version: 1,
    public_slug: "AbCdE12345",
    status: "draft",
    title: "Friday doubles",
    cover_url: null as string | null,
  };
  const change = (by: Partial<typeof activity>) =>
    (activity = { ...activity, ...by, version: activity.version + 1 });
  const world = {
    /** What the photo meets: an answer, a broken connection, or no answer at all. */
    way: "ok" as "ok" | "busy" | "broken" | "stuck",
    log: [] as string[],
    sent: [] as Buffer[],
    /** The version that each photo was sent for. */
    sentFor: [] as (string | null)[],
    change,
    arrive: () => change({ cover_url: "/media/cover/late.webp" }),
    get activity() {
      return activity;
    },
  };
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    route.fulfill({
      json: {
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
      },
    }),
  );
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: "en", theme: "system" } }),
  );
  await page.route("**/api/v1/regions", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "sgr",
            parent_id: null,
            level: "state",
            code: "sgr",
            name: "Selangor",
            sort_order: 1,
          },
          {
            id: PJ,
            parent_id: "sgr",
            level: "area",
            code: "pj",
            name: "Petaling Jaya",
            sort_order: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: SPORTS,
            code: "sports",
            name: "Sports",
            icon: "trophy",
            asks_level: true,
            sort_order: 0,
          },
        ],
      },
    }),
  );
  await tagCatalogue(page);
  await page.route("**/api/v1/venues", (route) =>
    route.fulfill({
      json: {
        id: "venue-new",
        area_id: PJ,
        name: "Court One",
        address: "1 Jalan SS2",
        address_conflict: false,
      },
    }),
  );
  await savedPlaces(page, []);
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/activities", (route) => {
    world.log.push("create");
    const place = { venue: "Court One", area_id: PJ, address: "1 Jalan SS2" };
    const body = route.request().postDataJSON() as Schemas["ActivityCreate"];
    activity = { ...activity, ...draftView(body, place) };
    return route.fulfill({ status: 201, json: activity });
  });
  await page.route(`**/api/v1/activities/${ID}`, (route) => {
    world.log.push("read");
    return route.fulfill({ json: activity });
  });
  await page.route(`**/api/v1/activities/${ID}/cover*`, (route) => {
    if (route.request().method() === "DELETE") {
      world.log.push("remove");
      if (activity.cover_url) change({ cover_url: null });
      return route.fulfill({ status: 204 });
    }
    world.log.push("send");
    const form = route.request().postDataBuffer()!;
    world.sent.push(form.subarray(form.indexOf("\r\n\r\n") + 4, form.lastIndexOf("\r\n--")));
    if (world.way === "stuck") return;
    if (world.way === "broken") return route.abort();
    if (world.way === "busy")
      return route.fulfill({ status: 503, json: { error: { code: "MEDIA_UNAVAILABLE" } } });
    const wanted = new URL(route.request().url()).searchParams.get("version");
    world.sentFor.push(wanted);
    if (wanted !== String(activity.version))
      return route.fulfill({ status: 409, json: { error: { code: "STALE_ACTIVITY_VERSION" } } });
    const { cover_url, version } = change({
      cover_url: `/media/cover/sent-${world.sent.length}.webp`,
    });
    return route.fulfill({ json: { cover_url, version } });
  });
  await page.route(`**/api/v1/activities/${ID}/publish`, (route) => {
    const { version } = route.request().postDataJSON() as { version: number };
    world.log.push(`publish ${version}`);
    if (version !== activity.version)
      return route.fulfill({ status: 409, json: { error: { code: "STALE_ACTIVITY_VERSION" } } });
    return route.fulfill({ json: change({ status: "published" }) });
  });
  await page.route("**/media/cover/*", (route) =>
    world.sent.length
      ? route.fulfill({ contentType: "image/jpeg", body: world.sent.at(-1) })
      : route.fulfill({ status: 404, json: {} }),
  );
  return world;
}

async function fill(page: Page) {
  await page.getByLabel("Activity name").fill("Friday doubles");
  await page.getByLabel("Category").selectOption(SPORTS);
  await pickDay(page, DAY);
  await page.getByLabel("Starts").fill("20:00");
  await page.getByLabel("Ends").fill("22:00");
  await newPlace(page, { name: "Court One", areaId: PJ, address: "1 Jalan SS2" });
}

const part = (page: Page) => page.getByRole("region", { name: "Photo", exact: true });
const crop = (page: Page) => page.getByRole("dialog", { name: "Choose what shows" });
const check = (page: Page) => page.getByRole("dialog", { name: "Check before you publish" });
const publish = (page: Page) => check(page).getByRole("button", { name: "Publish activity" });
const review = (page: Page) => page.getByRole("button", { name: "Publish", exact: true }).click();
const shown = "img[data-photo]";

/** Chooses a picture that is drawn here, so none is kept in the repository. */
async function choose(page: Page) {
  const drawn = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2000;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "white";
    pen.fillRect(0, 0, 3000, 2000);
    pen.fillStyle = "red";
    pen.fillRect(0, 0, 1500, 2000);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!;
  });
  const chooser = page.waitForEvent("filechooser");
  await part(page)
    .getByRole("button", { name: /^(Add a|Replace) photo$/ })
    .click();
  await (
    await chooser
  ).setFiles({ name: "court.jpg", mimeType: "image/jpeg", buffer: Buffer.from(drawn, "base64") });
  await expect(crop(page)).toBeVisible();
}
async function add(page: Page) {
  await choose(page);
  await crop(page).getByRole("button", { name: "Use this photo" }).click();
  await expect(crop(page)).toHaveCount(0);
  await expect(part(page).locator(shown)).toBeVisible();
}

test(
  "a photo is cut, shown everywhere before, and sent between the draft and the publish",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    await useProductionCsp(page);
    await page.routeWebSocket("**/ws/me*", () => {});
    const world = await serve(page);
    await page.setViewportSize(DESKTOP);
    await page.goto("/create");
    await fill(page);
    await add(page);
    await expect(page.getByRole("button", { name: "Replace photo" })).toBeFocused();
    const preview = page.getByRole("complementary", { name: "How people will see it" });
    await expect(preview.locator(shown)).toBeVisible();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved on this device.")).toBeVisible();
    // Choosing and cutting keep to the CSP. The check before publishing is a sheet like every other
    // one, and its scroll lock is a matter of its own.
    await expectNoCspViolations(page);
    await review(page);
    await expect(check(page).locator(shown)).toBeVisible();
    expect(world.log).toEqual([]);
    await publish(page).click();
    await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
    expect(world.log.slice(0, 3)).toEqual(["create", "send", "publish 2"]);
    const sent = world.sent[0]!;
    expect([sent.readUInt16BE(0), sent.readUInt16BE(sent.length - 2)]).toEqual([0xffd8, 0xffd9]);
    const size = await page.evaluate(
      async (source) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      },
      `data:image/jpeg;base64,${sent.toString("base64")}`,
    );
    expect(size).toEqual([1600, 900]);
  },
);

for (const [viewport, colorScheme] of [
  [PHONE, "dark"],
  [DESKTOP, "light"],
] as const)
  test(`a photo that fails: tried again, then left out, at ${viewport.width}px in ${colorScheme}`, async ({
    page,
  }) => {
    const world = await serve(page);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize(viewport);
    await page.goto("/create");
    await fill(page);
    await add(page);
    const scan = async () => {
      await waitForFiniteAnimations(page);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    };
    await scan();
    await review(page);
    world.way = "busy";
    await publish(page).click();
    const alert = check(page).getByRole("alert");
    await expect(alert).toContainText(NOT_YET);
    await scan();
    await publish(page).click();
    await expect.poll(() => world.sent.length).toBe(2);
    await expect(alert).toContainText(NOT_YET);
    await check(page).getByRole("button", { name: "Publish without the photo" }).click();
    await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
    expect(world.log.slice(0, 4)).toEqual(["create", "send", "read", "send"]);
    expect(world.log.slice(4, 6)).toEqual(["read", "publish 1"]);
    expect(world.activity).toMatchObject({ status: "published", cover_url: null });
  });

for (const [viewport, colorScheme] of [
  [PHONE, "light"],
  [DESKTOP, "dark"],
] as const)
  test(`a draft edited on Manage is shown before it is published, at ${viewport.width}px in ${colorScheme}`, async ({
    page,
  }) => {
    const world = await serve(page);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize(viewport);
    const scan = async (name: string) => {
      await waitForFiniteAnimations(page);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      const shots = process.env.CHANGED_SCREENSHOTS;
      if (shots)
        await page.screenshot({
          path: join(shots, `${name}-${viewport.width}-${colorScheme}.png`),
        });
    };
    await page.goto("/create");
    await fill(page);
    await add(page);
    await review(page);
    world.way = "busy";
    await publish(page).click();
    await expect(check(page).getByRole("alert")).toContainText(NOT_YET);

    // In another tab the host edits the draft that is on the server now.
    world.change({ title: "Saturday doubles" });
    world.way = "ok";
    await publish(page).click();
    await expect(check(page).getByRole("alert")).toHaveText(CHANGED);
    await expect(check(page).getByText("Saturday doubles")).toBeVisible();
    await expect(check(page).getByText("Friday doubles")).toHaveCount(0);
    await expect(check(page).locator(shown)).toBeVisible();
    await expect(
      check(page).getByRole("button", { name: "Publish without the photo" }),
    ).toHaveCount(0);
    expect(world.sentFor).toEqual([]);
    await scan("check");
    await check(page).getByRole("button", { name: "Back to editing" }).click();
    await expect(check(page)).toHaveCount(0);
    await expect(page.getByLabel("Activity name")).toHaveValue("Saturday doubles");
    await expect(page.getByRole("alert")).toHaveText(CHANGED);
    await page.evaluate(() => window.scrollTo(0, 0));
    await scan("page");

    // Again right before the photo gets there: it is not saved, and the host looks once more.
    await review(page);
    await page.route(
      `**/api/v1/activities/${ID}/cover*`,
      (route) => {
        world.change({ title: "Sunday doubles" });
        return route.fallback();
      },
      { times: 1 },
    );
    await publish(page).click();
    await expect(check(page).getByText("Sunday doubles")).toBeVisible();
    await expect(check(page).getByRole("alert")).toHaveText(CHANGED);
    await publish(page).click();
    await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
    expect(world.sentFor).toEqual(["2", "3"]);
    expect(world.activity).toMatchObject({ status: "published", title: "Sunday doubles" });
  });

test("after a minute without an answer the request is cancelled; a photo that comes late is not published", async ({
  page,
}) => {
  test.slow();
  // The minute passes in two seconds, and the wait for a late photo is the real one.
  await page.addInitScript(() => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const asked: number[] = [];
    Object.defineProperty(window, "asked", { value: asked });
    AbortSignal.timeout = (time) => {
      asked.push(time);
      return real(time === 60_000 ? 2_000 : time);
    };
  });
  const world = await serve(page);
  world.way = "stuck";
  const cancelled = page.waitForEvent("requestfailed", (request) =>
    new URL(request.url()).pathname.endsWith("/cover"),
  );
  await page.goto("/create");
  await fill(page);
  await add(page);
  await review(page);
  await publish(page).click();
  await expect(check(page).getByRole("button", { name: "Sending the photo…" })).toBeVisible();
  // Nothing closes the window while it is on its way.
  await page.goBack();
  await expect(check(page)).toBeVisible();
  await cancelled;
  await expect(check(page).getByRole("alert")).toContainText(NOT_YET);
  expect(await page.evaluate(() => (window as unknown as { asked: number[] }).asked)).toContain(
    60_000,
  );
  expect(world.log).toEqual(["create", "send", "read"]);

  await check(page).getByRole("button", { name: "Publish without the photo" }).click();
  world.arrive();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/, { timeout: 30_000 });
  expect(world.log.slice(3, 6)).toEqual(["remove", "read", "publish 3"]);
  expect(world.activity).toMatchObject({ status: "published", cover_url: null });
});

test("the text survives a reload, the photo does not, and one that arrived shows", async ({
  page,
}) => {
  const world = await serve(page);
  await page.goto("/create");
  await fill(page);
  await add(page);
  await page.reload();
  await expect(page.getByLabel("Activity name")).toHaveValue("Friday doubles");
  await expect(part(page).getByRole("status")).toHaveText(AGAIN);
  await expect(part(page).locator(shown)).toHaveCount(0);
  await add(page);
  await expect(page.getByText(AGAIN)).toHaveCount(0);

  // The connection breaks, and the page is loaded again before the host knows more.
  world.way = "broken";
  await review(page);
  await publish(page).click();
  await expect(check(page).getByRole("alert")).toContainText(NOT_YET);
  world.arrive();
  await page.reload();
  await expect(part(page).locator(shown)).toHaveAttribute("src", "/media/cover/late.webp");
  await expect(page.getByText(AGAIN)).toHaveCount(0);
  await review(page);
  await publish(page).click();
  await expect(page).toHaveURL(/\/a\/AbCdE12345$/);
  expect(world.log.filter((step) => step === "create" || step === "send")).toEqual([
    "create",
    "send",
  ]);
  expect(world.activity).toMatchObject({
    status: "published",
    cover_url: "/media/cover/late.webp",
  });
});

test("Back closes the crop dialog, and the form stays", async ({ page }) => {
  await serve(page);
  await page.setViewportSize(PHONE);
  await gotoFromOutside(page, "/create");
  await page.getByLabel("Activity name").fill("Friday doubles");
  await expectBackCloses(page, { dialog: crop(page), open: () => choose(page) });
});
