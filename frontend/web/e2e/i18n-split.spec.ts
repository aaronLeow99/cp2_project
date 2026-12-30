import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { Manifest } from "vite";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";
import type { Profile } from "../src/lib/api";

const dist = path.join(import.meta.dirname, "../dist");
const locales = {
  en: { login: "Sign in to GatherX", home: "Home" },
  "zh-CN": { login: "登录 GatherX", home: "首页" },
  ms: { login: "Log masuk ke GatherX", home: "Utama" },
} as const;
type Locale = keyof typeof locales;

const gzip = (file: string) => gzipSync(readFileSync(path.join(dist, file))).length;
const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

async function mockScreen(page: Page, locale: Locale, signedIn: boolean) {
  let saved = locale;
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/users/me") {
      if (!signedIn)
        return route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED" } } });
      return route.fulfill({
        json: {
          id: "profile-1",
          username: "amira",
          display_name: "Amira",
          email: "amira@example.com",
          email_verified: true,
          bio: null,
          home_point: null,
          interests: [],
          consents: [],
          home_area_id: null,
        } satisfies Profile,
      });
    }
    if (url.pathname === "/api/v1/auth/refresh") return route.fulfill({ status: 401, json: {} });
    if (url.pathname === "/api/v1/auth/csrf") {
      return route.fulfill({
        status: 204,
        headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
      });
    }
    if (url.pathname === "/api/v1/users/me/settings") {
      if (route.request().method() === "PATCH") {
        saved = (route.request().postDataJSON() as { locale: Locale }).locale;
      }
      await wait(300);
      return route.fulfill({
        json: { locale: saved, theme: "system", profile_visibility: "everyone" },
      });
    }
    if (url.pathname === "/api/v1/users/me/category-prefs") {
      return route.fulfill({ json: { category_ids: [], is_default: true } });
    }
    return route.fulfill({
      json: { items: [], sections: [], next_cursor: null, total_count: 0, unread_count: 0 },
    });
  });
}

for (const locale of Object.keys(locales) as Locale[]) {
  for (const screen of ["login", "home"] as const) {
    test(`cold ${screen} uses only ${locale} translations on a slow connection`, async ({
      page,
    }, info) => {
      const signedIn = screen === "home";
      const requested = new Set<string>();
      await useProductionCsp(page);
      await mockScreen(page, locale, signedIn);
      const manifest: Manifest = JSON.parse(
        readFileSync(path.join(dist, ".vite/manifest.json"), "utf8"),
      );
      const named = (source: string) => manifest[`../shared/i18n/${source}`].file;
      const bootstrap = named(`src/public/${locale}.ts`);
      const required = [bootstrap, named(`${locale}/categories.json`)];
      if (signedIn) required.push(named(`${locale}/home.json`), named(`${locale}/explore.json`));
      const translationFiles = new Set(
        Object.entries(manifest)
          .filter(([source]) => source.startsWith("../shared/i18n/"))
          .map(([, chunk]) => chunk.file),
      );
      const firstEntry = manifest["index.html"].file;

      await page.addInitScript(
        ({ locale, signedIn, heading }) => {
          const languages = signedIn ? ["en-US"] : [locale];
          Object.defineProperty(navigator, "languages", { value: languages });
          const flashes = new Set<string>();
          Object.defineProperty(window, "i18nFlashes", { value: flashes });
          const readiness = { at: 0 };
          Object.defineProperty(window, "i18nReadiness", { value: readiness });
          const english =
            /Sign in to GatherX|\bFor You\b|\bHome\b|Search activities|Loading GatherX|Main navigation/;
          const rawKey =
            /\b(?:auth|calendar|categories|common|errors|explore|home|nav|profile|settings):[\w.-]+/;
          new MutationObserver(() => {
            const text = document.body?.innerText ?? "";
            const labels = [...document.querySelectorAll("[aria-label], [placeholder]")]
              .flatMap((node) => [
                node.getAttribute("aria-label"),
                node.getAttribute("placeholder"),
              ])
              .join(" ");
            const content = `${text} ${labels}`;
            if (rawKey.test(content) || (locale !== "en" && english.test(content)))
              flashes.add(content);
            const hasHeading = document.querySelector("h1")?.textContent?.trim() === heading;
            const canUseScreen = signedIn
              ? document.querySelector('main a[href="/explore"]') !== null
              : document.querySelector('button[type="submit"]:enabled') !== null;
            if (!readiness.at && hasHeading && canUseScreen) readiness.at = performance.now();
          }).observe(document, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ["aria-label", "disabled", "placeholder"],
          });
        },
        { locale, signedIn, heading: locales[locale][screen] },
      );

      // Route fulfilment serves local fixtures. Delay delivery by the same latency and byte rate
      // for every script so this test also exercises mid-load DOM frames deterministically.
      await page.route(/\/(assets\/[^/]+\.js|theme-init\.js)$/, async (route) => {
        const file = new URL(route.request().url()).pathname.slice(1);
        requested.add(file);
        await wait(180 + gzip(file) / 200);
        await route.fallback();
      });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(signedIn ? "/" : "/login");
      await expect(
        page.getByRole("heading", { name: locales[locale][screen], level: 1 }),
      ).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      if (!signedIn) await expect(page.locator('button[type="submit"]')).toBeEnabled();
      const filesAtReadiness = await page.evaluate(() => {
        const { at } = Reflect.get(window, "i18nReadiness") as { at: number };
        return performance
          .getEntriesByType("resource")
          .filter((entry) => (entry as PerformanceResourceTiming).responseEnd <= at)
          .map((entry) => new URL(entry.name).pathname.slice(1));
      });
      const firstUsable = [...new Set(filesAtReadiness)]
        .filter((file) => requested.has(file))
        .sort();
      expect(firstUsable).toEqual(expect.arrayContaining([firstEntry, ...required]));
      await expectNoCspViolations(page);
      expect([...requested].filter((file) => translationFiles.has(file)).sort()).toEqual(
        required.sort(),
      );
      expect(await page.evaluate(() => Array.from(Reflect.get(window, "i18nFlashes")))).toEqual([]);
      const measurement = {
        locale,
        screen,
        entry: gzip(firstEntry),
        publicPack: gzip(bootstrap),
        firstUsable: firstUsable.reduce((sum, file) => sum + gzip(file), 0),
        scripts: Object.fromEntries(firstUsable.map((file) => [file, gzip(file)])),
      };
      await info.attach("bundle-gzip.json", {
        body: JSON.stringify(measurement, null, 2),
        contentType: "application/json",
      });
      console.log(`i18n gzip bytes ${JSON.stringify(measurement)}`);
      if (process.env.SCREENSHOTS && locale !== "en" && screen === "home") {
        await page.screenshot({ path: info.outputPath(`slow-home-${locale}.png`) });
      }
    });
  }
}

test("keeps the old language until the new settings dictionary arrives", async ({ page }) => {
  await useProductionCsp(page);
  await mockScreen(page, "zh-CN", true);
  const manifest: Manifest = JSON.parse(
    readFileSync(path.join(dist, ".vite/manifest.json"), "utf8"),
  );
  const settingsMs = manifest["../shared/i18n/ms/settings.json"].file;
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/${settingsMs}`, async (route) => {
    await pending;
    await route.fallback();
  });

  await page.goto("/settings/language");
  const chinese = page.getByRole("heading", { name: "语言", level: 2 });
  const request = page.waitForRequest(`**/${settingsMs}`);
  await page.getByRole("button", { name: /Bahasa Melayu/ }).click();
  try {
    await request;
    await expect(chinese).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  } finally {
    release();
  }
  await expect(page.getByRole("heading", { name: "Bahasa", level: 2 })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ms");
  await expectNoCspViolations(page);
});
