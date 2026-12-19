import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/*
 * Settings (T-W1.07) with a mocked backend (page.route): theme and language saved to
 * user_settings and applied before the first frame, and the home area changed from Account.
 */

const KL = "00000000-0000-4000-8000-000000000023";
const CHERAS = "00000000-0000-4000-8000-000000000022";
const SELANGOR = "00000000-0000-4000-8000-000000000021";
const PJ = "00000000-0000-4000-8000-000000000020";
const regions = [
  { id: KL, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 1 },
  { id: CHERAS, parent_id: KL, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];
const profile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: CHERAS,
  roles: ["participant"],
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
type Calls = { settings: unknown[]; profile: unknown[]; recommendations: number };

async function mockBackend(page: Page, saved: Saved = { locale: null, theme: "system" }) {
  const calls: Calls = { settings: [], profile: [], recommendations: 0 };
  let settings: Saved = { email_notifications: true, ...saved };
  let me = profile;
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { home_area_id: string };
      calls.profile.push(body);
      me = { ...me, home_area_id: body.home_area_id };
    }
    return route.fulfill({ json: me });
  });
  await page.route("**/api/v1/users/me/settings", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Partial<Saved>;
      calls.settings.push(body);
      settings = { ...settings, ...body, locale: body.locale ?? settings.locale ?? "en" };
    }
    return route.fulfill({ json: settings });
  });
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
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
  await page.route("**/api/v1/recommendations", (route) => {
    calls.recommendations += 1;
    return route.fulfill({ json: { recommendation_id: null, items: [] } });
  });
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

test("the home area changes in Settings, and For You follows", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const area = page.getByRole("link", {
    name: "Your area: Kuala Lumpur · Cheras. Change it in Settings",
  });
  // Phone: only the area name shows.
  await expect(area).toHaveText("Cheras", { useInnerText: true });
  await area.click();
  await expect(page).toHaveURL("/settings/account");

  await page.getByRole("button", { name: "Change Home area" }).click();
  const picker = page.getByRole("dialog", { name: "Choose your home area" });
  await picker.getByRole("button", { name: "Back to states" }).click();
  await expect(picker.getByRole("button", { name: "All areas" })).toHaveCount(0);
  await picker.getByRole("button", { name: "Selangor" }).click();
  await expect(picker.getByRole("button", { name: /^All of/ })).toHaveCount(0);
  await picker.getByRole("button", { name: "Petaling Jaya" }).click();
  expect(calls.profile).toEqual([]);
  await picker.getByRole("button", { name: "Save home area" }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByText("Home area saved.")).toBeVisible();
  expect(calls.profile).toEqual([{ home_area_id: PJ }]);

  const before = calls.recommendations;
  await page.getByRole("link", { name: "All settings" }).click();
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Your area: Selangor · Petaling Jaya. Change it in Settings" }),
  ).toHaveText("Petaling Jaya", { useInnerText: true });
  expect(calls.recommendations).toBeGreaterThan(before);
});

test("the email switch saves at once, survives a reload, and says what is always sent", async ({
  page,
}) => {
  const calls = await mockBackend(page, {
    theme: "light",
    locale: "en",
    email_notifications: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/notifications");
  const toggle = page.getByRole("switch", { name: "Optional emails" });
  await expect(toggle).toBeChecked();
  await expect(page.getByText("are always sent.", { exact: false })).toBeVisible();
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => calls.settings).toEqual([{ email_notifications: false }]);
  await page.reload();
  await expect(page.getByRole("switch", { name: "Optional emails" })).not.toBeChecked();
});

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
  // Nav (Language and Notifications follow Appearance), then the theme options in order.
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
  expect(calls.settings).toEqual([{ theme: "dark" }, { locale: "zh-CN" }]);

  // The home area picker: open, choose and save without a pointer; focus returns to Change.
  await page.getByRole("link", { name: "账号" }).focus();
  await page.keyboard.press("Enter");
  const change = page.getByRole("button", { name: "更改 常住地区" });
  await change.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "选择常住地区" });
  await expect(picker.getByRole("button", { name: "Cheras" })).toBeVisible();
  await picker.getByRole("button", { name: "返回州列表" }).focus();
  await page.keyboard.press("Enter");
  await picker.getByRole("button", { name: "Selangor" }).focus();
  await page.keyboard.press("Enter");
  await expect(picker.getByRole("button", { name: "Petaling Jaya" })).toBeFocused();
  await page.keyboard.press("Enter");
  await picker.getByRole("button", { name: "保存常住地区" }).focus();
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();
  await expect(change).toBeFocused();
  expect(calls.profile).toEqual([{ home_area_id: PJ }]);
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
    ready: (page) => page.getByRole("button", { name: "Change Home area" }),
  },
  { path: "/settings/appearance", ready: (page) => page.getByRole("group", { name: "Theme" }) },
  { path: "/settings/language", ready: (page) => page.getByRole("group", { name: "Language" }) },
  {
    path: "/settings/notifications",
    ready: (page) => page.getByRole("switch", { name: "Optional emails" }),
  },
];

for (const width of [375, 390, 768, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Settings has no axe violations at ${width}px in ${scheme}`, async ({ page }) => {
      await mockBackend(page, { theme: scheme, locale: "en" });
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      const check = async () => {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.impact}: ${v.id}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      };
      for (const view of VIEWS.filter((item) => !item.phoneOnly || width < 768)) {
        await page.goto(view.path);
        await expect(view.ready(page)).toBeVisible();
        await check();
      }
      await page.goto("/settings/account");
      await expect(page.getByRole("button", { name: "Change Home area" })).toBeEnabled();
      await page.getByRole("button", { name: "Change Home area" }).click();
      await expect(page.getByRole("dialog", { name: "Choose your home area" })).toBeVisible();
      await check();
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
