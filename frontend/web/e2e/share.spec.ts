import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { join } from "node:path";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";

const publicSlug = "SharePubl1";
const unlistedSlug = "ShareList1";
const invitedSlug = "SharePriv1";
const invitation = "example-share-invitation";
const signupEmail = "new-player@example.com";
const password = "correct horse battery";
const region = (id: string, parent_id: string | null, level: string, name: string) => ({
  id,
  parent_id,
  level,
  name,
  code: id,
  sort_order: 0,
});
const country = region("00000000-0000-4000-8000-000000001000", null, "country", "Malaysia");
const state = region("00000000-0000-4000-8000-000000001001", country.id, "state", "Selangor");
const area = region("00000000-0000-4000-8000-000000001002", state.id, "area", "Petaling Jaya");
const category = {
  id: "00000000-0000-4000-8000-000000001003",
  code: "fitness-wellness",
  name: "Fitness & Wellness",
  icon: "dumbbell",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: 0,
};
const account: Profile = {
  id: "00000000-0000-4000-8000-000000001004",
  email: signupEmail,
  email_verified: false,
  username: null as string | null,
  home_area_id: null,
  home_point: null,
  bio: null,
  display_name: "Sam Lee",
  consents: [],
  interests: [],
};
const activity = {
  id: "00000000-0000-4000-8000-000000001005",
  public_slug: publicSlug,
  organiser_id: "00000000-0000-4000-8000-000000001006",
  organiser_name: "Mei Tan",
  title: "Friday night futsal",
  description: "A casual five-a-side session. Bring indoor shoes and water.",
  venue: {
    id: "00000000-0000-4000-8000-000000001007",
    name: "Community Sports Hall",
    area_id: area.id,
    latitude: 3.1,
    longitude: 101.6,
    location_precision: "area",
    address: null,
    maps_url: null,
  },
  starts_at: "2099-06-12T12:00:00Z",
  ends_at: "2099-06-12T14:00:00Z",
  category_id: category.id,
  asks_level: category.asks_level,
  currency: "MYR",
  fee_minor_units: 1500,
  payment_note: null,
  visibility: "public",
  status: "published",
  min_players: 5,
  max_players: 8,
  confirmed_count: 6,
  waitlist_count: 0,
  waitlist_capacity: 4,
  level: "all_levels",
  version: 1,
  cancellation_reason: null,
  cancelled_at: null,
};
const rsvp = {
  id: "00000000-0000-4000-8000-000000001008",
  activity_id: activity.id,
  status: "confirmed",
  version: 1,
  is_organiser: false,
  queued_at: "2099-06-01T00:00:00Z",
  offer_expires_at: null,
};
const preview = {
  title: activity.title,
  unlisted: false,
  starts_at: activity.starts_at,
  ends_at: activity.ends_at,
  occupied: 6,
  max_players: 8,
  fee_minor_units: 1500,
  currency: "MYR",
  category_code: category.code,
  category_name: category.name,
  category_icon: category.icon,
  area_name: area.name,
  cover_url: "/media/cover/court.webp" as string | null,
};
const activityNotFound = { error: { code: "ACTIVITY_NOT_FOUND" } };
const requests: string[] = [];

// Use a real HTTP upstream for the HTML to exercise Vite's proxy and the shipped handoff.
// PostgreSQL integration tests cover the API's exact HTML and the preview privacy allowlist.
const upstream = createServer((request, response) => {
  const url = request.url ?? "";
  requests.push(url);
  const visible = url.includes(publicSlug) || url.includes(unlistedSlug);
  response.writeHead(200, { "Content-Type": "text/html" });
  response.end(
    `<!doctype html><html lang="en"><head><title>GatherX</title><script defer src="/share-entry.js"></script></head><body data-share-visible="${visible}"></body></html>`,
  );
});

test.beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    upstream.once("error", reject);
    upstream.listen(4176, "127.0.0.1", resolve);
  });
});

test.afterAll(async () => {
  if (upstream.listening) {
    await new Promise<void>((resolve, reject) => {
      upstream.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

async function mockBackend(context: BrowserContext) {
  let session: typeof account | null = {
    ...account,
    username: "returning_player",
    email_verified: true,
  };
  let registered = false;
  let verified = false;
  let joined = false;
  const clicks: unknown[] = [];
  const joins: unknown[] = [];
  const unauthorized = { status: 401, json: { error: { code: "AUTH_REQUIRED" } } };
  await context.route("**/api/v1/**", (route) => route.fulfill(unauthorized));
  await context.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await context.route("**/api/v1/auth/register", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ email: signupEmail });
    registered = true;
    return route.fulfill({ status: 202, json: { status: "accepted" } });
  });
  await context.route("**/api/v1/auth/verify-email", (route) => {
    expect(registered).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ token: "example-verification-link" });
    verified = true;
    return route.fulfill({ status: 204 });
  });
  await context.route("**/api/v1/auth/login", (route) => {
    session = { ...account, email_verified: verified };
    return route.fulfill({ status: 204 });
  });
  await context.route("**/api/v1/users/me", (route) => {
    if (session && route.request().method() === "PATCH") {
      session = { ...session, ...(route.request().postDataJSON() as object) };
    }
    return route.fulfill(session ? { json: session } : unauthorized);
  });
  await context.route("**/api/v1/users/me/interests", (route) =>
    route.fulfill({ json: route.request().postDataJSON() }),
  );
  await context.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: "en", theme: "system" } }),
  );
  await context.route("**/api/v1/regions", (route) =>
    route.fulfill({ json: { items: [country, state, area] } }),
  );
  await context.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: [category] } }),
  );
  await context.route("**/api/v1/share/activity/*", (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").at(-1);
    if (slug === publicSlug) return route.fulfill({ json: preview });
    if (slug === unlistedSlug) {
      return route.fulfill({
        json: {
          ...preview,
          title: "Saturday futsal practice",
          unlisted: true,
          cover_url: null,
        },
      });
    }
    return route.fulfill({ status: 404, json: activityNotFound });
  });
  await context.route("**/media/cover/court.webp", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="teal"/></svg>',
    }),
  );
  await context.route("**/api/v1/share/activity/*/click", (route) => {
    clicks.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await context.route("**/api/v1/activities/" + publicSlug, (route) => {
    if (!session) return route.fulfill(unauthorized);
    return route.fulfill({
      json: {
        ...activity,
        venue: joined
          ? { ...activity.venue, address: "18 Jalan Sukan", location_precision: "exact" }
          : activity.venue,
        confirmed_count: joined ? 7 : 6,
        viewer: joined
          ? { role: "member", actions: ["cancel"], rsvp }
          : { role: "visitor", actions: ["join"], rsvp: null },
      },
    });
  });
  await context.route("**/api/v1/activities/" + activity.id + "/rsvps", (route) => {
    expect(session?.email_verified).toBe(true);
    joins.push(route.request().postDataJSON());
    joined = true;
    return route.fulfill({ status: 201, json: rsvp });
  });
  return {
    clicks,
    joins,
    signOut: () => {
      session = null;
    },
  };
}

async function expectAccessible(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await waitForFiniteAnimations(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) })),
  ).toEqual([]);
}

for (const width of [375, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`share previews, signup and attributed join at ${width}px in ${scheme}`, async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(65_000);
      requests.length = 0;
      const { signOut, clicks, joins } = await mockBackend(context);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const shot = async (name: string) => {
        if (process.env.SHARE_SCREENSHOTS) {
          await page.screenshot({
            path: join(process.env.SHARE_SCREENSHOTS, `${width}-${scheme}-${name}.png`),
            animations: "disabled",
          });
        }
      };

      await page.goto("/a/" + publicSlug);
      const copy = page.getByRole("button", { name: "Copy link" });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await copy.click();
      await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        baseURL + "/share/activity/" + publicSlug,
      );
      await shot("01-link-copied");
      // A browser that refuses: the link shows, selected, to copy by hand.
      await page.evaluate(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
      });
      await copy.click();
      const link = page.getByRole("textbox", { name: "Activity link" });
      await expect(link).toHaveValue(baseURL + "/share/activity/" + publicSlug);
      await expect(link).toBeFocused();
      await expectAccessible(page, width);
      await shot("01-link-to-copy");

      signOut();
      await page.goto("/share/activity/" + publicSlug);
      await expect(page.getByRole("heading", { name: activity.title })).toBeVisible();
      await expect(page.getByText(area.name)).toBeVisible();
      await expect(page.getByText("Community Sports Hall")).toHaveCount(0);
      // The host's photo, above the title. An activity without one has nothing in its place.
      const photo = page.getByRole("main").locator("img");
      await expect(photo).toHaveAttribute("data-photo", "");
      const shape = (await photo.boundingBox())!;
      expect(shape.width / shape.height).toBeCloseTo(16 / 9, 1);
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
      await expectAccessible(page, width);
      await shot("02-public-preview");

      const ref = "00000000-0000-4000-8000-000000001009";
      await page.goto("/share/activity/" + unlistedSlug + "?ref=" + ref);
      await expect(page.getByRole("heading", { name: "Saturday futsal practice" })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
      await expect(photo).toHaveCount(0);
      await shot("03-unlisted-preview");

      await page.goto("/share/activity/" + invitedSlug + "#invite=" + invitation);
      await expect(
        page.getByRole("heading", { name: "This activity preview is unavailable." }),
      ).toBeVisible();
      await expect(
        page.getByText("Sign in or create an account to use your invitation."),
      ).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
      expect(new URL(page.url()).hash).toBe("");
      expect(requests.slice(0, 3)).toEqual([
        "/share/activity/" + publicSlug,
        "/share/activity/" + unlistedSlug + "?ref=" + ref,
        "/share/activity/" + invitedSlug,
      ]);
      expect(clicks).toEqual([{ ref: null }, { ref }]);
      await shot("04-invite-only-preview");

      await page.goto("/share/activity/" + publicSlug);
      await page.getByRole("link", { name: "Create an account" }).click();
      await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
      expect(new URL(page.url()).searchParams.get("next")).toBe("/a/" + publicSlug + "?from=share");
      await shot("05-registration");
      await page.getByLabel("Display name").fill("Sam Lee");
      await page.getByLabel("Email address").fill(signupEmail);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page.getByText(/Registration submitted/)).toBeVisible();

      const mailTab = await context.newPage();
      await mailTab.goto("/verify-email#token=example-verification-link");
      await mailTab.getByRole("button", { name: "Verify email" }).click();
      await expect(mailTab.getByText("Email verified.")).toBeVisible();
      await mailTab.close();

      await page.getByLabel("Email or username").fill(signupEmail);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/onboarding\?next=/);
      await page.getByRole("textbox", { name: "Username", exact: true }).fill("sam_lee");
      await page.getByRole("checkbox", { name: "Fitness & Wellness" }).check();
      await page.getByRole("button", { name: "Continue" }).click();

      const joinActivity = page.getByRole("button", { name: "Join activity" });
      await expect(joinActivity).toBeVisible();
      await shot("06-return-to-activity");
      await joinActivity.click();
      // The category asks a level (PR 6): chosen in the dialog, sent with the share source.
      const level = page.getByRole("dialog", { name: "Your level" });
      await level.getByRole("radio", { name: "Beginner" }).check();
      await level.getByRole("button", { name: "Join activity" }).click();
      await expect(page.getByText("18 Jalan Sukan")).toBeVisible();
      expect(joins).toEqual([
        expect.objectContaining({ source: "share_link", impression_id: null, level: "beginner" }),
      ]);
      await shot("07-confirmed-place");
    });
  }
}
