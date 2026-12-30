import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Profile, Schemas } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, gotoFromOutside } from "./back";

/*
 * Settings (T-W1.07, D-39) with a mocked backend (page.route): theme and language saved to
 * user_settings and applied before the first frame, and the three pages of Account (D-39, ADR 0028).
 */

const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: null,
  interests: [],
  home_point: null,
  consents: [],
};
/** web_architecture section 14: no inline script may run. */
const CSP =
  "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss:; frame-ancestors 'none'";
const DISPLAY_KEY = "gatherx.display";

type Saved = {
  locale: string | null;
  theme: string;
  email_notifications?: boolean;
  extra_reminder_offsets?: number[];
};
type OpenActivity = Schemas["HostingNotEndedEnvelope"]["activities"][number];
type Calls = {
  settings: unknown[];
  usernames: string[];
  passwords: unknown[];
  deletions: unknown[];
  /** What the account still hosts: a test fills it, and the deletion is refused with it. */
  hosting: OpenActivity[];
};

const CURRENT_PASSWORD = "the old password";
const NEXT_CHANGE = "2099-01-24T06:10:00Z";

async function mockBackend(page: Page, saved: Saved = { locale: null, theme: "system" }) {
  const calls: Calls = { settings: [], usernames: [], passwords: [], deletions: [], hosting: [] };
  let me = profile;
  let settings: Saved = { email_notifications: true, ...saved };
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  let deleted = false;
  const refuse = (status: number, code: string, more: object = {}) => ({
    status,
    json: { error: { code, message: "x" }, ...more },
  });
  await page.route("**/api/v1/users/me", (route) => {
    if (route.request().method() !== "DELETE")
      return route.fulfill(deleted ? refuse(401, "AUTH_REQUIRED") : { json: me });
    const body = route.request().postDataJSON() as { password: string };
    calls.deletions.push(body);
    if (body.password !== CURRENT_PASSWORD) return route.fulfill(refuse(422, "WRONG_PASSWORD"));
    if (calls.hosting.length)
      return route.fulfill(refuse(409, "HOSTING_NOT_ENDED", { activities: calls.hosting }));
    deleted = true;
    return route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0" },
    });
  });
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill(refuse(401, "AUTH_REQUIRED")),
  );
  await page.route("**/api/v1/users/me/username", (route) => {
    const { username } = route.request().postDataJSON() as { username: string };
    calls.usernames.push(username);
    if (username === "grace")
      return route.fulfill({
        status: 409,
        json: { error: { code: "USERNAME_TAKEN", message: "x" } },
      });
    me = { ...me, username, username_changeable_at: NEXT_CHANGE };
    return route.fulfill({ json: me });
  });
  // Every name this account had answers with the current one, as the API does for 90 days.
  await page.route(/\/api\/v1\/users\/ada\w*$/, (route) => {
    const view: Schemas["ProfileView"] = {
      username: me.username ?? "",
      display_name: me.display_name,
      bio: null,
      home_area_name: null,
      location_name: "Petaling Jaya",
      member_since: "2026-02-15T00:00:00Z",
      relation: "self",
      profile_visibility: "everyone",
    };
    return route.fulfill({ json: view });
  });
  // Without an answer here the page says "User not found", as it does for a real 404.
  await page.route(/\/api\/v1\/users\/ada\w*\/history(\?|$)/, (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route(/\/api\/v1\/users\/ada\w*\/stats$/, (route) =>
    route.fulfill({ json: { heatmap: [], categories: [], show_up_rate: null } }),
  );
  await page.route("**/api/v1/auth/change-password", (route) => {
    const body = route.request().postDataJSON() as { current_password: string };
    calls.passwords.push(body);
    return body.current_password === CURRENT_PASSWORD
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          status: 422,
          json: { error: { code: "WRONG_PASSWORD", message: "x" } },
        });
  });
  await page.route("**/api/v1/users/me/settings", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Partial<Saved>;
      calls.settings.push(body);
      settings = { ...settings, ...body, locale: body.locale ?? settings.locale ?? "en" };
    }
    return route.fulfill({ json: settings });
  });
  await page.route("**/api/v1/regions*", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/categories", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [], is_default: true } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({ json: { recommendation_id: null, items: [] } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  return calls;
}

/**
 * Records, from before any page script runs (there is no <html> yet), whether the page is dark at
 * its first animation frame, which comes before the first paint, and every later change of the
 * theme class.
 */
async function watchTheme(page: Page, cached: Saved | null) {
  await page.addInitScript(
    ({ key, value }) => {
      if (value) localStorage.setItem(key, value);
      const record = window as unknown as { firstFrame?: boolean; themes: boolean[] };
      record.themes = [];
      const dark = () => document.documentElement.classList.contains("dark");
      requestAnimationFrame(() => {
        record.firstFrame = dark();
      });
      new MutationObserver((changes) => {
        if (changes.some((change) => change.target === document.documentElement)) {
          record.themes.push(dark());
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
    },
    { key: DISPLAY_KEY, value: cached ? JSON.stringify(cached) : null },
  );
}

async function themeRecord(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { firstFrame?: boolean }).firstFrame))
    .toBeDefined();
  return page.evaluate(() => ({
    ...(window as unknown as { firstFrame: boolean; themes: boolean[] }),
    lang: document.documentElement.lang,
  }));
}

test("theme-init.js makes the first frame dark on a light OS, under the planned CSP", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await watchTheme(page, { theme: "dark", locale: "zh-CN" });
  await page.addInitScript(() => {
    const blocked: string[] = [];
    (window as unknown as { blocked: string[] }).blocked = blocked;
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.blockedURI));
  });
  // The page itself carries the CSP; the app never starts, so only theme-init.js can set the theme.
  await page.route("**/settings/appearance", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": CSP },
    });
  });
  await page.route("**/src/main.tsx*", (route) => route.abort());
  await page.goto("/settings/appearance");

  const record = await themeRecord(page);
  expect(record.firstFrame).toBe(true);
  expect(record.themes).toEqual([true]);
  expect(record.lang).toBe("zh-CN");
  const blocked = await page.evaluate(() => (window as unknown as { blocked: string[] }).blocked);
  expect(blocked.filter((uri) => uri.includes("theme-init"))).toEqual([]);
});

test("a reload never shows the light theme when Dark is saved on a light OS", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await mockBackend(page, { theme: "dark", locale: "en" });
  await watchTheme(page, { theme: "dark", locale: "en" });
  await page.goto("/settings/appearance");
  await expect(page.getByRole("button", { name: /Dark/, pressed: true })).toBeVisible();
  const record = await themeRecord(page);
  expect(record.firstFrame).toBe(true);
  // React and the saved settings arrive without ever switching to light.
  expect(record.themes.length).toBeGreaterThan(0);
  expect(record.themes).not.toContain(false);
});

test("exit: switch the theme and the language, reload /settings/appearance, both are kept", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/appearance");
  const theme = page.getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("button", { name: /System/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await theme.getByRole("button", { name: /Dark/ }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  await page.getByRole("link", { name: "Language" }).click();
  await page.getByRole("button", { name: /Bahasa Melayu/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Bahasa" })).toBeVisible();
  // The first save carried the language shown, so a theme change alone keeps it (owner, Q3).
  expect(calls.settings).toEqual([{ locale: "en", theme: "dark" }, { locale: "ms" }]);

  await page.goto("/settings/appearance");
  await expect(page.getByRole("heading", { level: 2, name: "Penampilan" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ms");
  await expect(page.getByRole("button", { name: /Gelap/ })).toHaveAttribute("aria-pressed", "true");
});

test("Settings Account is three rows with no region or profile image controls", async ({
  page,
}) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/settings/account");
  const main = page.getByRole("main");
  const rows = main.getByRole("region", { name: "Account" }).getByRole("listitem");
  await expect(rows).toHaveText([
    /^Account information/,
    /^Change your password/,
    /^Delete account/,
  ]);
  await expect(main.getByRole("button")).toHaveCount(0);

  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL("/settings/account/information");
  await expect(main.getByText("ada@example.com", { exact: true })).toBeVisible();
  await expect(main.getByText("Verified", { exact: true })).toBeVisible();
  await expect(main.getByRole("textbox")).toHaveCount(1);
  await main.getByRole("link", { name: "Back to Account" }).click();
  await expect(rows).toHaveCount(3);
});

test("a new username shows in the sidebar, the profile link and the address, and the old link still works", async ({
  page,
}) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/account/information");
  const card = page.getByRole("button", { name: /^Ada Lovelace/ });
  await expect(card).toHaveAccessibleName("Ada Lovelace @ada");
  const field = page.getByLabel("New username");
  await field.fill("grace");
  await page.getByRole("button", { name: "Change username" }).click();
  await expect(page.getByText("This username is not available. Try another.")).toBeVisible();
  await expect(card).toHaveAccessibleName("Ada Lovelace @ada");

  await field.fill("Ada_New");
  await page.getByRole("button", { name: "Change username" }).click();
  await expect(page.getByText("Your username is now @ada_new.")).toBeFocused();
  await expect(page.getByText("You can change it again from 24 Jan 2099, 14:10.")).toBeVisible();
  expect(calls.usernames).toEqual(["grace", "ada_new"]);
  await expect(card).toHaveAccessibleName("Ada Lovelace @ada_new");

  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page).toHaveURL("/u/ada_new");
  await expect(page.getByRole("main").getByText("@ada_new", { exact: true })).toBeVisible();
  await expect(page.getByText("Petaling Jaya", { exact: true })).toBeVisible();

  await page.goto("/u/ada?tab=history");
  await expect(page).toHaveURL("/u/ada_new?tab=history");
  await expect(page.getByRole("heading", { level: 1, name: "Ada Lovelace" })).toBeVisible();
});

test(
  "the password can be changed with the keyboard alone",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const calls = await mockBackend(page, { theme: "light", locale: "en" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/account");
    const row = page.getByRole("link", { name: /^Change your password/ });
    await expect(row).toBeVisible();
    // From the top of the page: past the sidebar and the list of sections, to the row.
    for (let presses = 0; presses < 40; presses++) {
      await page.keyboard.press("Tab");
      if (await row.evaluate((link) => link === document.activeElement)) break;
    }
    await expect(row).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { level: 2, name: "Change your password" }),
    ).toBeFocused();

    const current = page.getByLabel("Current password");
    await page.keyboard.press("Tab");
    await expect(current).toBeFocused();
    await page.keyboard.type("a wrong password");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("New password", { exact: true })).toBeFocused();
    await page.keyboard.type("a much newer password");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Confirm new password")).toBeFocused();
    await page.keyboard.type("a much newer password");
    await page.keyboard.press("Tab");
    const save = page.getByRole("button", { name: "Change password" });
    await expect(save).toBeFocused();
    await page.keyboard.press("Space");

    // Back on the field that is wrong, with the reason; the new password is still there.
    await expect(current).toBeFocused();
    await expect(current).toHaveAccessibleDescription("This is not your current password.");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(CURRENT_PASSWORD);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toHaveText(
      "Password changed. Your other devices are signed out, and this one stays signed in.",
    );
    expect(calls.passwords).toEqual([
      { current_password: "a wrong password", new_password: "a much newer password" },
      { current_password: CURRENT_PASSWORD, new_password: "a much newer password" },
    ]);
    await expect(current).toHaveValue("");
    await expect(current).toBeFocused();
    await expect(page).toHaveURL("/settings/account/password");
  },
);

/** What a host of two activities gets back: one long title, and one that ends the next day. */
const HOSTING: OpenActivity[] = [
  {
    id: "00000000-0000-4000-8000-000000000201",
    public_slug: "Futsal0001",
    title: "Friday futsal at the community hall, all levels welcome",
    starts_at: "2099-12-18T12:00:00Z",
    ends_at: "2099-12-18T14:00:00Z",
  },
  {
    id: "00000000-0000-4000-8000-000000000202",
    public_slug: "Hike000002",
    title: "Night hike",
    starts_at: "2099-12-26T12:00:00Z",
    ends_at: "2099-12-26T18:00:00Z",
  },
];

test(
  "the account can be deleted with the keyboard alone, after its activities have ended",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const calls = await mockBackend(page, { theme: "dark", locale: "en" });
    calls.hosting = HOSTING;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/account");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("link", { name: /^Delete account/ }).press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "Delete account" })).toBeFocused();

    const password = page.getByLabel("Current password");
    const dialog = page.getByRole("dialog", { name: "Delete your account for good?" });
    const keep = dialog.getByRole("button", { name: "Keep my account" });
    const forGood = dialog.getByRole("button", { name: "Delete for good" });
    await page.keyboard.press("Tab");
    await expect(password).toBeFocused();
    await page.keyboard.type("a wrong password");
    await page.keyboard.press("Enter");
    await expect(keep).toBeFocused();
    expect(calls.deletions).toEqual([]);
    await page.keyboard.press("Tab");
    await expect(forGood).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(password).toBeFocused();
    await expect(password).toHaveAccessibleDescription("This is not your current password.");

    // The right password, but two activities have not ended.
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(CURRENT_PASSWORD);
    await page.keyboard.press("Enter");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(page.getByRole("alert")).toContainText("You host activities that have not ended.");
    await page.keyboard.press("Tab");
    const first = page.getByRole("link", { name: /^Friday futsal/ });
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("href", "/a/Futsal0001/manage");
    await expect(page.getByRole("link", { name: /^Night hike/ })).toHaveAttribute(
      "href",
      "/a/Hike000002/manage",
    );

    calls.hosting = [];
    await page.getByRole("button", { name: "Delete account" }).press("Enter");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/login");
    await expect(
      page.getByText("Your account is deleted. You are signed out on every device."),
    ).toBeFocused();
    expect(calls.deletions).toEqual([
      { password: "a wrong password" },
      { password: CURRENT_PASSWORD },
      { password: CURRENT_PASSWORD },
    ]);
    // The browser is light, and the theme of the account is gone with it.
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // One step back shows nothing of the account.
    await page.goBack();
    await expect(page).toHaveURL(/\/login\?next=/);
    await expect(page.getByText("Ada Lovelace")).toHaveCount(0);
  },
);

/** Nothing lies over the top or the bottom edge of the element, such as the bar at the bottom. */
const uncovered = (target: Locator) =>
  expect
    .poll(() =>
      target.evaluate((element) => {
        const { left, width, top, bottom } = element.getBoundingClientRect();
        return [top + 3, bottom - 3].every((y) =>
          element.contains(document.elementFromPoint(left + width / 2, y)),
        );
      }),
    )
    .toBe(true);

test("on a phone, what went wrong is not under the bar at the bottom", async ({ page }) => {
  const calls = await mockBackend(page, { theme: "light", locale: "en" });
  calls.hosting = HOSTING;
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/settings/account/delete");
  const password = page.getByLabel("Current password");
  const remove = async (text: string) => {
    await password.fill(text);
    await password.press("Enter");
    await page.getByRole("button", { name: "Delete for good" }).click();
  };
  await remove("a wrong password");
  await expect(password).toBeFocused();
  await uncovered(password);
  await uncovered(page.getByText("This is not your current password."));
  await remove(CURRENT_PASSWORD);
  await expect(page.getByRole("alert")).toBeFocused();
  await uncovered(page.getByRole("alert"));
  await uncovered(page.getByRole("link", { name: /^Friday futsal/ }));
});

test(
  "the email switch saves at once, survives a reload, and says what is always sent",
  { tag: "@pr-smoke" },
  async ({ page }) => {
    const calls = await mockBackend(page, {
      theme: "light",
      locale: "en",
      email_notifications: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings/notifications");
    const toggle = page.getByRole("switch", { name: "Optional emails" });
    await expect(toggle).toBeChecked();
    await expect(page.getByText("is always sent.", { exact: false })).toBeVisible();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => calls.settings).toEqual([{ email_notifications: false }]);
    await page.reload();
    await expect(page.getByRole("switch", { name: "Optional emails" })).not.toBeChecked();
  },
);

for (const theme of ["light", "dark"]) {
  test(`the switch shows where its thumb is, on and off, in ${theme}`, async ({ page }) => {
    await mockBackend(page, { theme, locale: "en", email_notifications: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/settings/notifications");
    const toggle = page.getByRole("switch", { name: "Optional emails" });
    /** The contrast of the painted thumb with the painted track (WCAG 1.4.11). */
    const contrast = () =>
      toggle.evaluate((track) => {
        const [high, low] = [track, track.firstElementChild as Element]
          .map((part) => {
            const [r, g, b] = (getComputedStyle(part).backgroundColor.match(/[\d.]+/g) ?? [])
              .map((channel) => Number(channel) / 255)
              .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          })
          .sort((one, other) => other - one);
        return (high + 0.05) / (low + 0.05);
      });
    await expect(toggle).toBeChecked();
    await expect.poll(contrast).toBeGreaterThanOrEqual(3);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await waitForFiniteAnimations(page);
    expect(await contrast()).toBeGreaterThanOrEqual(3);
  });
}

test("booking reminder defaults save from the keyboard and survive a reload", async ({ page }) => {
  const calls = await mockBackend(page, {
    locale: "en",
    theme: "light",
    extra_reminder_offsets: [30],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings/notifications");
  const group = page.getByRole("group", { name: "Default reminders" });
  const sixty = group.getByRole("checkbox", { name: "60 minutes before" });
  await expect(group.getByRole("checkbox", { name: "30 minutes before" })).toBeChecked();
  await sixty.focus();
  await page.keyboard.press("Space");
  await expect.poll(() => calls.settings).toEqual([{ extra_reminder_offsets: [30, 60] }]);
  await page.reload();
  await expect(group.getByRole("checkbox", { name: "60 minutes before" })).toBeChecked();
});

test("the settings work with the keyboard alone", async ({ page }) => {
  const calls = await mockBackend(page, { theme: "light", locale: "en" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/appearance");
  const dark = page.getByRole("button", { name: /Dark/ });
  await expect(dark).toBeVisible();
  await page.getByRole("link", { name: "Appearance" }).focus();
  // Nav (Privacy, Language and Notifications follow Appearance), then the theme options in order.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Privacy & security" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(dark).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dark).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "Language" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/settings/language");
  await page.getByRole("button", { name: /简体中文/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "语言" })).toBeVisible();
  // The page changes its language first; the save follows.
  await expect.poll(() => calls.settings).toEqual([{ theme: "dark" }, { locale: "zh-CN" }]);

  // Account opens its first page, in the new language.
  await page.getByRole("link", { name: "账号" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: /^账号信息/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "账号信息" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("新用户名")).toBeFocused();
});

const VIEWS: {
  path: string;
  ready: (page: Page) => ReturnType<Page["getByRole"]>;
  phoneOnly?: true;
}[] = [
  {
    path: "/settings",
    ready: (page) => page.getByRole("navigation", { name: "Settings sections" }),
    phoneOnly: true,
  },
  {
    path: "/settings/account",
    ready: (page) => page.getByRole("link", { name: /^Account information/ }),
  },
  { path: "/settings/appearance", ready: (page) => page.getByRole("group", { name: "Theme" }) },
  { path: "/settings/language", ready: (page) => page.getByRole("group", { name: "Language" }) },
  {
    path: "/settings/notifications",
    ready: (page) => page.getByRole("switch", { name: "Optional emails" }),
  },
];

/** No axe violations, and nothing wider than the page. */
async function checkPage(page: Page, width: number) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

for (const [locale, width, scheme] of [
  ["en", 375, "light"],
  ["en", 375, "dark"],
  ["en", 1440, "light"],
  ["en", 1440, "dark"],
  ["zh-CN", 375, "light"],
  ["ms", 375, "dark"],
] as const) {
  test(`the pages of Account have no axe violations at ${width}px in ${scheme}, ${locale}`, async ({
    page,
  }) => {
    await mockBackend(page, { theme: scheme, locale });
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/account/information");
    const field = page.getByRole("textbox");
    await field.fill("grace");
    await field.press("Enter");
    // With an error on the field, then with the text that takes the place of the form.
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await checkPage(page, width);
    await field.fill("ada_new");
    await field.press("Enter");
    await expect(page.getByRole("status")).toBeFocused();
    await checkPage(page, width);
    await page.goto("/settings/account/password");
    await expect(page.locator("#current-password")).toBeVisible();
    await page.locator("#current-password").press("Enter");
    await expect(page.locator("#current-password")).toHaveAttribute("aria-invalid", "true");
    await checkPage(page, width);
  });
}

for (const [locale, width, scheme] of [
  ["en", 375, "light"],
  ["en", 375, "dark"],
  ["en", 1440, "light"],
  ["en", 1440, "dark"],
  ["zh-CN", 375, "light"],
  ["ms", 375, "dark"],
] as const) {
  test(`deleting the account has no axe violations at ${width}px in ${scheme}, ${locale}`, async ({
    page,
  }) => {
    const calls = await mockBackend(page, { theme: scheme, locale });
    calls.hosting = HOSTING;
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/account/delete");
    const password = page.locator("#delete-password");
    // With an error on the field, with the question open, with the list, and the page after it.
    await password.press("Enter");
    await expect(password).toHaveAttribute("aria-invalid", "true");
    await checkPage(page, width);
    await password.fill(CURRENT_PASSWORD);
    await password.press("Enter");
    const answers = page.getByRole("dialog").locator("button:not([aria-label])");
    await expect(answers).toHaveCount(2);
    await checkPage(page, width);
    await answers.last().click();
    await expect(page.getByRole("link", { name: /^Night hike/ })).toBeVisible();
    await checkPage(page, width);
    calls.hosting = [];
    await password.press("Enter");
    await answers.last().click();
    await expect(page).toHaveURL("/login");
    await expect(page.locator("p[role=status]")).toBeFocused();
    await checkPage(page, width);
  });
}

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Settings has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page, { theme: scheme, locale: "en" });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      for (const view of VIEWS.filter((item) => !item.phoneOnly || width < 768)) {
        await page.goto(view.path);
        await expect(view.ready(page)).toBeVisible();
        await checkPage(page, width);
      }
    });
  }
}

/*
 * Notifications screenshots (SCREENSHOTS=1), phone 390 and desktop 1440 px, light and dark, in all
 * three languages: the switch on, and off. Files go to
 * frontend/web/screenshots/<short commit hash>/settings-notifications-<locale>-<size>-<scheme>-<n>-<name>.png.
 */
for (const locale of ["en", "zh-CN", "ms"] as const) {
  test.describe(`notifications screenshots ${locale}`, () => {
    test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
    test.use({ locale });
    const label = {
      en: "Optional emails",
      "zh-CN": "可选邮件",
      ms: "E-mel pilihan",
    }[locale];
    for (const [name, viewport] of [
      ["phone", { width: 390, height: 844 }],
      ["desktop", { width: 1440, height: 900 }],
    ] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`${name} ${scheme}`, async ({ page }) => {
          const { execSync } = await import("node:child_process");
          const path = await import("node:path");
          const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
          const dir = path.join(import.meta.dirname, "..", "screenshots", commit);
          const shot = (suffix: string) =>
            page.screenshot({
              path: path.join(
                dir,
                `settings-notifications-${locale}-${name}-${scheme}-${suffix}.png`,
              ),
            });
          await mockBackend(page, { theme: scheme, locale, email_notifications: true });
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(viewport);
          await page.goto("/settings/notifications");
          const toggle = page.getByRole("switch", { name: label });
          await expect(toggle).toBeChecked();
          await page.waitForTimeout(400);
          await shot("1-on");
          await toggle.click();
          await expect(toggle).not.toBeChecked();
          await page.waitForTimeout(400);
          await shot("2-off");
        });
      }
    }
  });
}

/*
 * Delete account screenshots (SCREENSHOTS=1), English, phone 390 and desktop 1440 px, light and
 * dark. Files go to frontend/web/screenshots/<short commit hash>/delete-account-<size>-<scheme>-<n>-<name>.png.
 */
test.describe("delete account screenshots", () => {
  test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
  for (const [name, viewport] of [
    ["phone", { width: 390, height: 844 }],
    ["desktop", { width: 1440, height: 900 }],
  ] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${name} ${scheme}`, async ({ page }) => {
        const { execSync } = await import("node:child_process");
        const path = await import("node:path");
        const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
        const dir = path.join(import.meta.dirname, "..", "screenshots", commit);
        const shot = async (suffix: string, fullPage = false) => {
          await page.waitForTimeout(400);
          await page.screenshot({
            path: path.join(dir, `delete-account-${name}-${scheme}-${suffix}.png`),
            fullPage,
          });
        };
        const calls = await mockBackend(page, { theme: scheme, locale: "en" });
        calls.hosting = HOSTING;
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await page.goto("/settings/account");
        await page.getByRole("link", { name: /^Delete account/ }).focus();
        await shot("1-row");
        await page.goto("/settings/account/delete");
        const password = page.getByLabel("Current password");
        await expect(password).toBeVisible();
        await shot("2-page", true);
        const remove = async (text: string) => {
          await password.fill(text);
          await password.press("Enter");
          await page.getByRole("button", { name: "Delete for good" }).click();
        };
        await password.fill(CURRENT_PASSWORD);
        await password.press("Enter");
        await expect(page.getByRole("dialog")).toBeVisible();
        await shot("3-question");
        await page.keyboard.press("Escape");
        await remove("a wrong password");
        await expect(password).toBeFocused();
        await shot("4-wrong-password");
        await remove(CURRENT_PASSWORD);
        await expect(page.getByRole("alert")).toBeFocused();
        await shot("5-hosting", true);
        calls.hosting = [];
        await remove(CURRENT_PASSWORD);
        await expect(page).toHaveURL("/login");
        await shot("6-deleted");
      });
    }
  }
});

test("Back closes the last question about deleting the account", async ({ page }) => {
  const calls = await mockBackend(page);
  await gotoFromOutside(page, "/settings/account/delete");
  await expectBackCloses(page, {
    dialog: page.getByRole("dialog", { name: "Delete your account for good?" }),
    open: async () => {
      await page.getByLabel("Current password").fill(CURRENT_PASSWORD);
      await page.getByRole("button", { name: "Delete account" }).click();
    },
  });
  expect(calls.deletions).toEqual([]);
});
