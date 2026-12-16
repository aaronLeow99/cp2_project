import { execFileSync, execSync } from "node:child_process";
import path from "node:path";
import {
  expect,
  request,
  test,
  type Browser,
  type BrowserContext,
  type Route,
} from "@playwright/test";

/*
 * Review screenshots of For You and Activity details with local demo data (T-W2.03 and T-W2.06). Not run in CI. Needs the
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
let memberSlug: string | undefined;
let nonMemberSlug: string | undefined;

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

async function newContext(browser: Browser, width: number, scheme: string, phoneHeight = 812) {
  const context = await browser.newContext({
    storageState: session,
    viewport: { width, height: width < 768 ? phoneHeight : 900 },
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
    { category_id: categoryId("futsal"), self_skill: 3 },
    { category_id: categoryId("badminton"), self_skill: 2 },
    { category_id: categoryId("board-games"), self_skill: 4 },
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
  const [activities, rsvps] = (await page.evaluate(async () => {
    const list = async (url: string) => (await fetch(url)).json();
    return Promise.all([
      list("/api/v1/activities?limit=100"),
      list("/api/v1/users/me/rsvps?upcoming=true"),
    ]);
  })) as [
    {
      items: {
        id: string;
        public_slug: string;
        maps_url: string | null;
        min_players: number;
        confirmed_count: number;
      }[];
    },
    { items: { activity_id: string }[] },
  ];
  const joined = new Set(rsvps.items.map((item) => item.activity_id));
  memberSlug = activities.items.find((item) => joined.has(item.id) && item.maps_url)?.public_slug;
  const unjoined = activities.items.filter((item) => !joined.has(item.id) && !item.maps_url);
  nonMemberSlug = (unjoined.find((item) => item.confirmed_count < item.min_players) ?? unjoined[0])
    ?.public_slug;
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

    for (const mode of ["member", "non-member"] as const) {
      test(`activity details ${mode} ${width} ${scheme}`, async ({ browser }) => {
        const slug = mode === "member" ? memberSlug : nonMemberSlug;
        expect(slug, "A matching seeded activity is required").toBeTruthy();
        const context = await newContext(browser, width, scheme, 1100);
        try {
          const page = await context.newPage();
          await page.goto(`/a/${slug}`);
          const details = page.getByRole("article");
          await expect(details.getByRole("heading", { level: 1 })).toBeVisible();
          await expect(details.getByRole("link", { name: "Open in Google Maps" })).toHaveCount(
            mode === "member" ? 1 : 0,
          );
          if (mode === "member") {
            await expect(details.getByRole("heading", { name: "Your place" })).toBeVisible();
          } else {
            await expect(details.getByText("Approximate area")).toBeVisible();
          }
          await page.waitForLoadState("networkidle");
          await page.screenshot({
            path: path.join(dir, `activity-${mode}-${width}-${scheme}.png`),
            fullPage: true,
          });
        } finally {
          await context.unrouteAll({ behavior: "ignoreErrors" });
          await context.close();
        }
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
