import { execFileSync, execSync } from "node:child_process";
import path from "node:path";
import {
  expect,
  request,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { pickDay, placeBox } from "./create-form";

/*
 * Review screenshots of For You with the local demo data (T-W2.03). Not run in CI. Needs the
 * compose services and an API with the demo seed's database:
 *   DEMO_SCREENSHOTS=1 pnpm --filter web exec playwright test e2e/demo-screenshots.spec.ts
 * The page talks to the API through the Vite proxy (port 8000). DEMO_API_ORIGIN (for example
 * http://localhost:8001) sends the API calls to another local API instead.
 *
 * It registers a throwaway account (left in the local database), onboards it into Cheras (the
 * busiest demo area),
 * marks its email verified in the local database, re-runs the demo seed with --join-as so the
 * right rail has games, and signs in through /login. Files go to screenshots/<short hash>/.
 */
test.skip(process.env.DEMO_SCREENSHOTS !== "1", "Set DEMO_SCREENSHOTS=1 (local demo data only)");
test.skip(Boolean(process.env.CI), "Local demo data only");
test.describe.configure({ mode: "serial" });

const repo = path.join(import.meta.dirname, "..", "..", "..");
const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
const dir = path.join(import.meta.dirname, "..", "screenshots", commit);
const WIDTHS = [375, 768, 1440];
const SCHEMES = ["light", "dark"] as const;
const apiOrigin = process.env.DEMO_API_ORIGIN;
const username = `shot_${Date.now().toString(36)}`;
const password = `Demo-${Date.now()}-screens`;
let session: Awaited<ReturnType<BrowserContext["storageState"]>>;
// Activity pages (T-W2.06): one the account joined, one it has not, one that is full.
const ACTIVITY_VIEWS = ["member", "visitor", "full"] as const;
const activitySlugs: Partial<Record<(typeof ACTIVITY_VIEWS)[number], string>> = {};
// Explore (T-W2.04): Petaling Jaya for the W2 exit, and a filter set with no results.
let pjAreaId: string | undefined;
let emptyExplore: string | undefined;

/** Sends the page's API calls to DEMO_API_ORIGIN when set (cookies are not port-specific). */
async function forward(context: BrowserContext) {
  if (!apiOrigin) return;
  const pass = async (route: Route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: new URL(url.pathname + url.search, apiOrigin).href });
    await route.fulfill({ response });
  };
  await context.route("**/api/v1/**", pass);
  await context.route("**/health/**", pass);
}

async function newContext(browser: Browser, width: number, scheme: string) {
  const context = await browser.newContext({
    storageState: session,
    viewport: { width, height: width < 768 ? 812 : 900 },
    colorScheme: scheme as "light" | "dark",
    reducedMotion: "reduce",
  });
  await forward(context);
  return context;
}

test.beforeAll(async ({ browser }) => {
  // Register and onboard like the Android app does (bearer token, no browser session).
  const api = await request.newContext({ baseURL: apiOrigin ?? "http://localhost:8000" });
  const email = `${username}@example.com`;
  expect(
    (
      await api.post("/api/v1/auth/register", {
        data: { email, password, display_name: "Nur Aisyah" },
      })
    ).status(),
  ).toBe(202);
  // Local database only: skip the email round trip so the verification banner stays away.
  execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "gatherx",
      "-d",
      "gatherx",
      "-c",
      `update users set email_verified_at = now() where email = '${email}'`,
    ],
    { cwd: repo, stdio: "ignore" },
  );
  const tokens = (await (
    await api.post("/api/v1/auth/login", { data: { email, password } })
  ).json()) as {
    access_token: string;
  };
  const headers = { Authorization: `Bearer ${tokens.access_token}` };
  const regions = (await (await api.get("/api/v1/regions")).json()) as {
    items: { id: string; code: string }[];
  };
  const categories = (await (await api.get("/api/v1/categories")).json()) as {
    items: { id: string; code: string }[];
  };
  const categoryId = (code: string) => categories.items.find((item) => item.code === code)?.id;
  const interests = [
    { category_id: categoryId("fitness-wellness") },
    { category_id: categoryId("sports") },
    { category_id: categoryId("tabletop-games") },
  ];
  expect((await api.put("/api/v1/users/me/interests", { data: interests, headers })).status()).toBe(
    200,
  );
  const area = regions.items.find((region) => region.code === "my-kl-cheras")?.id;
  expect(
    (
      await api.patch("/api/v1/users/me", { data: { username, home_area_id: area }, headers })
    ).status(),
  ).toBe(200);
  await api.dispose();

  // Fresh demo rows dated from today, with this account booked into two of them.
  execFileSync(
    "uv",
    [
      "run",
      "--project",
      "backend",
      "--locked",
      "python",
      "backend/scripts/seed_demo.py",
      "--i-am-on-dev",
      "--join-as",
      username,
    ],
    { cwd: repo, stdio: "ignore", env: { ...process.env, VIRTUAL_ENV: "" } },
  );

  // Pick the activity pages to photograph from the fresh demo rows.
  const reader = await request.newContext({
    baseURL: apiOrigin ?? "http://localhost:8000",
    extraHTTPHeaders: headers,
  });
  const mine = (await (
    await reader.get("/api/v1/users/me/rsvps", { params: { upcoming: "true", limit: "20" } })
  ).json()) as { items: { activity_id: string; status: string }[] };
  const joined = new Set(
    mine.items.filter((item) => item.status === "confirmed").map((item) => item.activity_id),
  );
  const listed = (await (
    await reader.get("/api/v1/activities", { params: { area_id: area ?? "", limit: "100" } })
  ).json()) as {
    items: { id: string; public_slug: string; confirmed_count: number; max_players: number }[];
  };
  const full = (item: (typeof listed.items)[number]) => item.confirmed_count >= item.max_players;
  const [bookedId] = joined;
  if (bookedId) {
    const booked = (await (await reader.get(`/api/v1/activities/${bookedId}`)).json()) as {
      public_slug: string;
    };
    activitySlugs.member = booked.public_slug;
  }
  activitySlugs.visitor = listed.items.find(
    (item) => !joined.has(item.id) && !full(item),
  )?.public_slug;
  activitySlugs.full = listed.items.find((item) => !joined.has(item.id) && full(item))?.public_slug;
  pjAreaId = regions.items.find((region) => region.code === "my-sgr-petaling-jaya")?.id;
  for (const { id, code } of categories.items) {
    const page = (await (
      await reader.get("/api/v1/activities", {
        params: { category_id: id, area_id: area ?? "", price: "paid", limit: "1" },
      })
    ).json()) as { items: unknown[] };
    if (page.items.length === 0) {
      emptyExplore = `/explore?cat=${code}&price=paid`;
      break;
    }
  }
  await reader.dispose();

  // Sign in through the real page once; every test reuses the session cookies.
  const context = await browser.newContext();
  await forward(context);
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email or username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
  session = await context.storageState();
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
});

const PAGES = [
  ["home", "/"],
  ["nearby", "/?tab=nearby"],
  ["weekend", "/?tab=thisWeekend"],
  ["free", "/?tab=free"],
] as const;

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    for (const [name, url] of PAGES) {
      test(`${name} ${width} ${scheme}`, async ({ browser }) => {
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        await page.goto(url);
        await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeAttached();
        // A card or an empty-state line; skeletons are neither.
        await expect(page.getByRole("tabpanel").locator("a, p").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-${name}-${width}-${scheme}.png`),
          fullPage: true,
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    for (const view of ACTIVITY_VIEWS) {
      test(`activity ${view} ${width} ${scheme}`, async ({ browser }) => {
        const slug = activitySlugs[view];
        test.skip(!slug, `The demo data has no ${view} activity in Cheras`);
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        await page.goto(`/a/${slug}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByRole("complementary")).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-activity-${view}-${width}-${scheme}.png`),
          fullPage: true,
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    for (const view of ["all", "filtered", "empty", "pins", "filters", "picker"] as const) {
      test(`explore ${view} ${width} ${scheme}`, async ({ browser }) => {
        test.skip(view === "empty" && !emptyExplore, "Every category has a paid activity");
        test.skip(view === "filters" && width >= 768, "The Filters sheet is below 768 px only");
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        if (view === "filtered" || view === "filters") {
          await page.goto(`/explore?area=${pjAreaId ?? ""}&cat=sports`);
          await pickWeekend(page, width);
        } else {
          await page.goto(view === "empty" ? (emptyExplore ?? "") : "/explore");
        }
        await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
        await expect(page.getByRole("tabpanel").locator("a, p").first()).toBeVisible();
        if (view === "pins") {
          await page.getByRole("button", { name: "Edit pinned activity types" }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
        }
        if (view === "filters") {
          await page.getByRole("button", { name: "Filters (1 selected)" }).click();
          await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
        }
        if (view === "picker") {
          await page.getByRole("button", { name: /^Area: / }).click();
          await expect(page.getByRole("dialog", { name: "Choose an area" })).toBeVisible();
        }
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-explore-${view}-${width}-${scheme}.png`),
          fullPage: view === "all" || view === "filtered" || view === "empty",
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    // Search (T-W2.05): results for a word in the demo titles near the home area, then the area picker open on it.
    for (const view of ["results", "picker"] as const) {
      test(`search ${view} ${width} ${scheme}`, async ({ browser }) => {
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        await page.goto("/search?q=mahjong");
        await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
        await expect(page.getByRole("main").locator("a[href^='/a/'], p").first()).toBeVisible();
        if (view === "picker") {
          await page.getByRole("button", { name: /^Area: / }).click();
          await expect(page.getByRole("dialog", { name: "Choose an area" })).toBeVisible();
        }
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-search-${view}-${width}-${scheme}.png`),
          fullPage: view === "results",
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    // Settings (T-W1.07): the phone's section list, each section, and the home area picker.
    for (const view of ["list", "account", "appearance", "language", "home-picker"] as const) {
      test(`settings ${view} ${width} ${scheme}`, async ({ browser }) => {
        test.skip(view === "list" && width >= 768, "The section list is the phone's first screen");
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        const section = view === "home-picker" ? "account" : view;
        await page.goto(view === "list" ? "/settings" : `/settings/${section}`);
        await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeAttached();
        if (view === "list") {
          await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
        } else {
          await expect(page.getByRole("heading", { level: 2 }).last()).toBeVisible();
        }
        if (section === "account") {
          await expect(page.getByRole("button", { name: "Change Home area" })).toBeEnabled();
        }
        if (view === "home-picker") {
          await page.getByRole("button", { name: "Change Home area" }).click();
          await expect(page.getByRole("dialog", { name: "Choose your home area" })).toBeVisible();
        }
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-settings-${view}-${width}-${scheme}.png`),
          fullPage: view !== "home-picker",
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    // Create (T-W3.01): the filled form, errors on an empty form, the preview and the review.
    // Nothing is published, so the demo data stays as it was.
    for (const view of ["form", "errors", "preview", "review"] as const) {
      test(`create ${view} ${width} ${scheme}`, async ({ browser }) => {
        test.skip(view === "preview" && width >= 1024, "The preview sits beside the form");
        const context = await newContext(browser, width, scheme);
        const page = await context.newPage();
        await page.goto("/create");
        await expect(
          page.getByRole("heading", { level: 1, name: "Create an activity" }),
        ).toBeVisible();
        await expect(page.getByLabel("Category").locator("option")).not.toHaveCount(1);
        if (view === "errors") {
          await page.getByRole("button", { name: "Publish", exact: true }).click();
          await expect(page.getByLabel("Activity name")).toHaveAttribute("aria-invalid", "true");
        } else {
          await page.getByLabel("Activity name").fill("Friday night doubles");
          await page.getByLabel("Category").selectOption({ label: "Sports" });
          await page
            .getByLabel("What should people know?")
            .fill(
              "Friendly doubles, rotating every game. Bring your own racket; shuttles provided.",
            );
          const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
          await pickDay(page, date);
          await page.getByLabel("Starts").fill("20:00");
          await page.getByLabel("Ends").fill("22:00");
          await placeBox(page).fill("Court One Sports Hall");
          await placeBox(page).press("Enter");
          await page.getByLabel("Area", { exact: true }).selectOption({ label: "Petaling Jaya" });
          await page.getByLabel("Address").fill("12 Jalan SS2/24, Petaling Jaya");
          await page.getByLabel("Paid").check();
          await page.getByLabel("Fee per person (RM)").fill("12.50");
          await page.getByLabel("Payment note").fill("Pay at the court, cash or DuitNow.");
        }
        if (view === "preview") {
          await page.getByRole("button", { name: "Preview" }).click();
          await expect(page.getByRole("dialog", { name: "How people will see it" })).toBeVisible();
        }
        if (view === "review") {
          await page.getByRole("button", { name: "Publish", exact: true }).click();
          await expect(
            page.getByRole("dialog", { name: "Check before you publish" }),
          ).toBeVisible();
        }
        await page.waitForLoadState("networkidle");
        await page.screenshot({
          path: path.join(dir, `demo-create-${view}-${width}-${scheme}.png`),
          fullPage: view === "form" || view === "errors",
        });
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      });
    }

    test(`card gallery ${width} ${scheme}`, async ({ browser }) => {
      const context = await newContext(browser, width, scheme);
      const page = await context.newPage();
      await page.goto("/dev/ui");
      const cards = page.getByRole("region", { name: "Activity card" });
      await expect(cards).toBeVisible();
      await cards.screenshot({ path: path.join(dir, `card-gallery-${width}-${scheme}.png`) });
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    });
  }
}

/** This weekend: in the Filters sheet below 768 px, a chip from there up. */
async function pickWeekend(page: Page, width: number) {
  if (width >= 768) {
    await page.getByRole("button", { name: "This weekend" }).click();
    return;
  }
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await sheet.getByRole("button", { name: "This weekend" }).click();
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(sheet).toBeHidden();
}

// The W2 exit journey (web-roadmap) against the real API and the demo data, with Petaling Jaya
// chosen in the area picker (T-W2.05).
test("W2 exit: Sports in Petaling Jaya this weekend, open one, reload keeps the filters", async ({
  browser,
}) => {
  test.skip(!pjAreaId, "No Petaling Jaya region");
  const context = await newContext(browser, 375, "light");
  const page = await context.newPage();
  await page.goto("/explore");
  await page.getByRole("button", { name: /^Area: / }).click();
  const picker = page.getByRole("dialog", { name: "Choose an area" });
  // It opens on the home area's state when there is one.
  const back = picker.getByRole("button", { name: "Back to states" });
  if (await back.isVisible()) await back.click();
  await picker.getByRole("button", { name: "Selangor" }).click();
  await picker.getByRole("button", { name: "Petaling Jaya" }).click();
  await expect(page.getByRole("button", { name: "Area: Selangor · Petaling Jaya" })).toBeVisible();
  await page.getByRole("tab", { name: "Sports" }).click();
  await pickWeekend(page, 375);
  await expect(page).toHaveURL(/cat=sports&from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
  const filtered = page.url();
  const card = page.getByRole("tabpanel").getByRole("link").first();
  await expect(card.or(page.getByText("No activities match these filters."))).toBeVisible();
  test.skip(!(await card.isVisible()), "No demo badminton in Petaling Jaya this weekend");
  await card.click();
  await expect(page).toHaveURL(/\/a\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(filtered);
  await page.reload();
  await expect(page).toHaveURL(filtered);
  await expect(page.getByRole("tab", { name: "Sports" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel").getByRole("link").first()).toBeVisible();
  await page.getByRole("button", { name: "Filters (1 selected)" }).click();
  await expect(
    page.getByRole("dialog", { name: "Filters" }).getByRole("button", { name: "This weekend" }),
  ).toHaveAttribute("aria-pressed", "true");
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
});

// The T-W1.07 exit against the real API: switch the theme and the language, reload
// /settings/appearance. It runs last (serial) and puts System and English back for later runs.
test("T-W1.07 exit: theme and language survive a reload of /settings/appearance", async ({
  browser,
}) => {
  const context = await newContext(browser, 1440, "light");
  const page = await context.newPage();
  await page.goto("/settings/appearance");
  await page.getByRole("button", { name: /Dark/ }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.getByRole("link", { name: "Language" }).click();
  await page.getByRole("button", { name: /Bahasa Melayu/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Bahasa" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto("/settings/appearance");
  await expect(page.getByRole("heading", { level: 2, name: "Penampilan" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("button", { name: /Gelap/ })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: /Sistem/ }).click();
  await page.getByRole("link", { name: "Bahasa" }).click();
  await page.getByRole("button", { name: /English/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Language" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
});
