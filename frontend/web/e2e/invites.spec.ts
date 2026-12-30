import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { Profile } from "../src/lib/api";
import { savedPlaces } from "./create-form";

test.use({ timezoneId: "UTC" });

const id = "00000000-0000-4000-8000-000000000201";
const host = "00000000-0000-4000-8000-000000000202";
const visitor = "00000000-0000-4000-8000-000000000203";
const category = "00000000-0000-4000-8000-000000000204";
const area = "00000000-0000-4000-8000-000000000205";
const inviteId = "00000000-0000-4000-8000-000000000206";
const slug = "Invite0023";
const path = "/a/" + slug;
const token = "example-review-invite";
const pendingKey = "gatherx.pending-invite";
const now = new Date("2030-01-10T09:00:00Z");
const venue = {
  id: "00000000-0000-4000-8000-000000000207",
  name: "Community Sports Hall",
  area_id: area,
  latitude: 3.1,
  longitude: 101.6,
  location_precision: "area",
  address: null,
  maps_url: null,
};
const activity = {
  id,
  public_slug: slug,
  organiser_id: host,
  organiser_name: "Mei Tan",
  title: "Friday badminton",
  description: "Bring a racket. All levels welcome.",
  category_id: category,
  asks_level: true,
  status: "published",
  visibility: "invite_only",
  version: 3,
  starts_at: "2030-01-11T10:00:00Z",
  ends_at: "2030-01-11T12:00:00Z",
  min_players: 4,
  max_players: 8,
  waitlist_capacity: 3,
  confirmed_count: 4,
  waitlist_count: 0,
  level: "all_levels",
  fee_minor_units: 0,
  currency: "MYR",
  payment_note: null,
  venue,
  cancelled_at: null,
  cancellation_reason: null,
};
const preview = { ...activity, viewer: { role: "visitor", actions: ["join"], rsvp: null } };
const rsvp = {
  id: "00000000-0000-4000-8000-000000000208",
  activity_id: id,
  status: "confirmed",
  version: 1,
  is_organiser: false,
  queued_at: now,
  offer_expires_at: null,
};

async function stub(page: Page, fixedNow = true) {
  let account: string | null = host;
  let joined = false;
  let issued:
    | {
        id: string;
        expires_at: string;
        max_uses: number;
        use_count: number;
        revoked_at: string | null;
      }
    | undefined;
  const calls = { create: [] as unknown[], redeem: [] as unknown[], join: [] as unknown[] };
  let failNextJoin = false;
  if (fixedNow)
    await page.addInitScript((instant) => {
      Date.now = () => instant;
    }, now.getTime());
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "ACTIVITY_NOT_FOUND" } } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  await page.route("**/api/v1/auth/refresh", (route) => route.fulfill({ status: 401 }));
  await page.route("**/api/v1/users/me", (route) =>
    account
      ? route.fulfill({
          json: {
            id: account,
            email: "member@example.com",
            email_verified: true,
            display_name: account === host ? "Mei Tan" : "Sam Lee",
            username: "player",
            home_area_id: area,
            bio: null,
            interests: [],
            home_point: null,
            consents: [],
          } satisfies Profile,
        })
      : route.fulfill({ status: 401, json: {} }),
  );
  await page.route("**/api/v1/auth/login", (route) => {
    account = visitor;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/auth/logout", (route) => {
    account = null;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale: "en", theme: "system" } }),
  );
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: category,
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
          {
            id: area,
            level: "area",
            name: "Petaling Jaya",
            sort_order: 0,
            parent_id: null,
          },
        ],
      },
    }),
  );
  await savedPlaces(page, []);
  await page.route("**/api/v1/activities/" + slug, (route) => {
    if (account === host)
      return route.fulfill({
        json: {
          ...activity,
          venue: { ...venue, address: "18 Jalan Sukan" },
          viewer: { role: "host", actions: ["manage"], rsvp: null },
        },
      });
    if (joined)
      return route.fulfill({
        json: {
          ...activity,
          venue: { ...venue, address: "18 Jalan Sukan" },
          confirmed_count: 5,
          viewer: { role: "member", actions: ["cancel"], rsvp },
        },
      });
    return route.fulfill({ status: 404, json: { error: { code: "ACTIVITY_NOT_FOUND" } } });
  });
  await page.route("**/api/v1/activities/" + id + "/invites", (route) => {
    if (route.request().method() === "POST") {
      calls.create.push(route.request().postDataJSON());
      issued = {
        id: inviteId,
        expires_at: activity.starts_at,
        max_uses: 2,
        use_count: 0,
        revoked_at: null,
      };
      return route.fulfill({ status: 201, json: { ...issued, token } });
    }
    return route.fulfill({ json: { items: issued ? [issued] : [], next_cursor: null } });
  });
  await page.route("**/api/v1/activities/" + id + "/invites/" + inviteId, (route) => {
    if (issued) issued.revoked_at = now.toISOString();
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/activities/" + slug + "/invites/redeem", (route) => {
    const body = route.request().postDataJSON();
    calls.redeem.push(body);
    if (body.token === token) return route.fulfill({ json: preview });
    const status = joined && body.token !== "unknown" ? 422 : 404;
    return route.fulfill({
      status,
      json: {
        error: {
          code: status === 404 ? "ACTIVITY_NOT_FOUND" : "INVITE_" + body.token.toUpperCase(),
        },
      },
    });
  });
  await page.route("**/api/v1/activities/" + id + "/rsvps", (route) => {
    calls.join.push(route.request().postDataJSON());
    if (failNextJoin) {
      failNextJoin = false;
      return route.fulfill({ status: 409, json: { error: { code: "ACTIVITY_FULL" } } });
    }
    joined = true;
    return route.fulfill({ status: 201, json: rsvp });
  });
  return {
    calls,
    failJoin: () => {
      failNextJoin = true;
    },
    signedOut: () => {
      account = null;
    },
  };
}

const stored = (page: Page) => page.evaluate((key) => sessionStorage.getItem(key), pendingKey);
const link = (secret: string) => path + "#invite=" + secret;

for (const width of [375, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`invitations at ${width} ${theme}`, async ({ page }) => {
      const { calls, signedOut } = await stub(page);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 960 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      const shot = async (state: string) => {
        if (process.env.INVITE_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.INVITE_SCREENSHOTS, `${width}-${theme}-${state}.png`),
            animations: "disabled",
          });
      };

      await page.goto("/create");
      const visibility = page.getByLabel("Visibility");
      await expect(visibility).toHaveValue("public");
      await visibility.selectOption("invite_only");
      await visibility.scrollIntoViewIfNeeded();
      await expect(page.getByText("People need an invitation to join.")).toBeVisible();
      await shot("01-visibility");

      await page.goto(path + "/manage");
      await page.getByRole("tab", { name: "Invites" }).click();
      const create = page.getByRole("button", { name: "Create invite", exact: true });
      await expect(page.getByText("No invitations yet.")).toBeVisible();
      await expect(page.getByText(/Default expiry: 11 Jan 2030, 18:00/)).toBeVisible();
      await shot("02-create");
      await page.getByRole("spinbutton", { name: "Maximum uses (optional)" }).fill("2");
      await create.click();
      await expect(page.getByLabel("Invite link. Copy it now.")).toHaveValue(
        new RegExp("/share/activity/" + slug + "#invite=" + token + "$"),
      );
      await expect(page.getByText("0 of 2 uses")).toBeVisible();
      await page
        .getByText("0 of 2 uses")
        .evaluate((element) => element.scrollIntoView({ block: "center" }));
      expect(calls.create).toEqual([{ max_uses: 2 }]);
      await shot("03-issued");
      await page.getByRole("button", { name: "Revoke", exact: true }).click();
      await expect(page.getByText("Revoked", { exact: true })).toBeVisible();
      await expect(page.getByLabel("Invite link. Copy it now.")).toHaveCount(0);
      await page
        .getByText("Revoked", { exact: true })
        .evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shot("04-revoked");

      signedOut();
      await page.goto(link(token));
      await expect(page).toHaveURL(/\/login\?next=/);
      expect(new URL(page.url()).searchParams.get("next")).toBe(path);
      expect(JSON.parse((await stored(page)) ?? "{}").token).toBe(token);
      await page.getByRole("button", { name: "Create an account", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
      expect(new URL(page.url()).searchParams.get("next")).toBe(path);
      expect(await stored(page)).toContain(token);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      expect(calls.redeem).toHaveLength(0);
      await shot("05-sign-in");
      await page.getByLabel("Email or username").fill("member@example.com");
      await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(path + "$"));
      await expect(page.getByText("Invitation preview")).toBeVisible();
      await expect(page.getByText("The address is shown once you have a place.")).toBeVisible();
      await expect.poll(async () => JSON.parse((await stored(page)) ?? "{}").account).toBe(visitor);
      const deadline = JSON.parse((await stored(page)) ?? "{}").deadline;
      await page.reload();
      await expect(page.getByText("Invitation preview")).toBeVisible();
      expect(await stored(page)).toContain(String(deadline));
      expect(calls.redeem).toEqual([{ token }, { token }]);
      expect(
        await page.evaluate((secret) => Object.values(localStorage).includes(secret), token),
      ).toBe(false);
      await shot("06-preview");
      await page.getByRole("button", { name: "Join activity" }).click();
      // The category asks a level (PR 6): chosen in the dialog, sent with the invitation.
      const level = page.getByRole("dialog", { name: "Your level" });
      await level.getByRole("radio", { name: "Beginner" }).check();
      await level.getByRole("button", { name: "Join activity" }).click();
      await expect(page.getByText("18 Jalan Sukan")).toBeVisible();
      expect(await stored(page)).toBeNull();
      expect(calls.join).toEqual([
        expect.objectContaining({ version: 3, invite_token: token, level: "beginner" }),
      ]);
      await shot("07-joined");

      for (const [secret, message] of [
        ["expired", "This invitation has expired."],
        ["exhausted", "This invitation has no uses left."],
        ["revoked", "This invitation was revoked."],
        ["unknown", "This activity is not available"],
      ]) {
        // Load a fresh document so we also test capturing a fragment outside the router.
        await page.goto("/login");
        await page.goto(link(secret));
        await expect(page.getByRole("alert")).toHaveText(message);
        await expect(page).toHaveURL(new RegExp(path + "$"));
        await shot("08-" + secret);
      }

      expect(await stored(page)).toContain("unknown");
      if (width < 768) await page.getByRole("button", { name: "Account", exact: true }).click();
      else await page.getByRole("button", { name: /Sam Lee/ }).click();
      await page.getByText("Sign out", { exact: true }).click();
      await expect(page).toHaveURL(/\/login/);
      expect(await stored(page)).toBeNull();
    });
  }
}

test("the pending invitation expires on the sign-in page", async ({ page }) => {
  const { signedOut } = await stub(page, false);
  signedOut();
  await page.clock.install({ time: now });
  await page.goto(link(token));
  await expect(page).toHaveURL(/\/login\?next=/);
  expect(await stored(page)).toContain(token);
  await page.clock.fastForward(3_600_001);
  expect(await stored(page)).toBeNull();
});

test("a failed RSVP keeps the invitation and sign-out in another tab clears it", async ({
  page,
  context,
}) => {
  const fixtures = await stub(page);
  fixtures.failJoin();
  fixtures.signedOut();
  await page.goto(link(token));
  await page.getByLabel("Email or username").fill("member@example.com");
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Join activity" }).click();
  const level = page.getByRole("dialog", { name: "Your level" });
  await level.getByRole("radio", { name: "Advanced" }).check();
  await level.getByRole("button", { name: "Join activity" }).click();
  await expect(page.getByText("This activity just filled up.")).toBeVisible();
  expect(await stored(page)).toContain(token);

  const other = await context.newPage();
  await stub(other);
  await other.goto("/a/" + slug + "/manage");
  await other.getByRole("button", { name: /Mei Tan/ }).click();
  fixtures.signedOut();
  await other.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  expect(await stored(page)).toBeNull();
});

test("one use is written as one", async ({ page }) => {
  await stub(page);
  const invite = (n: number, max_uses: number | null, use_count: number) => ({
    id: `00000000-0000-4000-8000-00000000090${n}`,
    expires_at: activity.starts_at,
    max_uses,
    use_count,
    revoked_at: null,
  });
  await page.route("**/api/v1/activities/" + id + "/invites", (route) =>
    route.fulfill({
      json: {
        items: [invite(1, 1, 0), invite(2, 2, 1), invite(3, null, 1), invite(4, null, 2)],
        next_cursor: null,
      },
    }),
  );
  await page.goto(path + "/manage?tab=invites");
  for (const text of ["0 of 1 use", "1 of 2 uses", "Used 1 time", "Used 2 times"])
    await expect(page.getByText(text, { exact: true })).toBeVisible();
});
