import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { placeBox } from "./create-form";

const AREA = "00000000-0000-4000-8000-000000000020";
const HOME = "00000000-0000-4000-8000-000000000021";
const CATEGORY = "00000000-0000-4000-8000-000000000022";
const ACCOUNT = "00000000-0000-4000-8000-000000000023";
const STATE = "00000000-0000-4000-8000-000000000024";
const VENUE = "00000000-0000-4000-8000-000000000025";
const draftKey = `gatherx.create.${ACCOUNT}`;
const now = new Date("2026-12-20T16:15:00Z");
const old = {
  id: "old",
  public_slug: "OldGame001",
  title: "Saturday doubles",
  starts_at: "2026-12-10T09:00:00Z",
  ends_at: "2026-12-10T11:00:00Z",
  status: "completed",
  organiser_id: ACCOUNT,
  visibility: "invite_only",
  description: "Bring a racket",
  category_id: CATEGORY,
  venue: { id: VENUE, area_id: AREA, name: "Old arena", address: "Old address" },
  fee_minor_units: 800,
  payment_note: "Old payment details",
  viewer: { role: "host", actions: [] },
};
const future = {
  ...old,
  id: "next",
  title: "Next doubles",
  public_slug: "NextGame01",
  starts_at: "2026-12-22T09:00:00Z",
  ends_at: "2026-12-22T11:00:00Z",
  status: "published",
};
const entry = {
  activity_id: "joined",
  public_slug: "JoinedGame",
  title: "Night training",
  starts_at: "2026-11-30T16:05:00Z",
  ends_at: "2026-11-30T17:00:00Z",
  category_id: CATEGORY,
  area_name: "Petaling Jaya",
  status: "completed",
  outcome: "attended",
};

async function stub(
  page: Page,
  locale: string,
  theme: string,
  ownership: "owned" | "missing" | "foreign" = "missing",
) {
  const operations: string[] = [];
  const browse: URL[] = [];
  const venueLookups: URL[] = [];
  const replacement = {
    ...old.venue,
    id: "00000000-0000-4000-8000-000000000026",
    name: "New court",
    address: "Another address",
  };
  await useProductionCsp(page);
  await page.clock.setFixedTime(now);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname;
    if (request.method() !== "GET") operations.push(request.method());
    const reply = (json: unknown) => route.fulfill({ json });
    if (endpoint.endsWith("/users/me"))
      return reply({
        id: ACCOUNT,
        username: "amira",
        display_name: "Amira",
        email: "amira@example.com",
        email_verified: true,
        bio: null,
        home_point: null,
        home_area_id: HOME,
        interests: [],
        consents: [],
      } satisfies Profile);
    if (endpoint.endsWith("/users/me/settings")) return reply({ theme, locale });
    if (endpoint.endsWith("/users/amira/history")) {
      return reply(
        url.searchParams.has("cursor")
          ? { items: [entry], next_cursor: null }
          : {
              items: [
                { ...entry, activity_id: "removed", title: "Weekend practice", outcome: "removed" },
                { ...entry, activity_id: old.id, title: old.title, outcome: "hosted" },
              ],
              next_cursor: "next-page",
            },
      );
    }
    if (endpoint.endsWith("/categories"))
      return reply({ items: [{ id: CATEGORY, code: "sports", name: "Sports" }] });
    if (endpoint.endsWith("/regions"))
      return reply({
        items: [
          { id: STATE, level: "state", name: "Selangor", parent_id: null },
          { id: AREA, level: "area", name: "Petaling Jaya", parent_id: STATE },
          { id: HOME, level: "area", name: "Cheras", parent_id: STATE },
        ],
      });
    if (endpoint.endsWith("/category-prefs")) return reply({ category_ids: [], is_default: true });
    if (endpoint.endsWith("/activities")) {
      if (url.searchParams.get("mine") === "true")
        return reply({
          items: url.searchParams.has("from_at") ? [future] : [old],
          next_cursor: null,
        });
      browse.push(url);
      return reply({ items: [], next_cursor: null });
    }
    if (endpoint.endsWith("/venues")) {
      const ownedOnly = url.searchParams.get("owned_only") === "true";
      venueLookups.push(url);
      if (ownership === "owned") return reply([old.venue, replacement]);
      if (ownership === "foreign" && !ownedOnly) return reply([old.venue, replacement]);
      return reply([{ ...replacement, name: old.venue.name }]);
    }
    if (endpoint.endsWith(`/activities/${old.public_slug}`)) return reply(old);
    if (endpoint.endsWith(`/activities/${entry.public_slug}`))
      return reply({ ...old, viewer: { role: "visitor" } });
    return reply({ items: [], unread_count: 0, next_cursor: null });
  });
  return { operations, browse, venueLookups, replacement };
}

const copy = {
  "zh-CN": {
    history: "历史",
    hosting: "主办",
    filter: "结果",
    attended: "已出席",
    more: "加载更多",
    join: "再次参加",
    host: "再次主办",
    title: "活动名称",
    today: "今天",
    venue: "地点",
  },
  ms: {
    history: "Sejarah",
    hosting: "Anjuran",
    filter: "Keputusan",
    attended: "Hadir",
    more: "Muatkan lagi",
    join: "Sertai lagi",
    host: "Anjur lagi",
    title: "Nama aktiviti",
    today: "Hari ini",
    venue: "Tempat",
  },
} as const;

for (const locale of ["zh-CN", "ms"] as const) {
  for (const width of [390, 1440]) {
    test(`history, hosting and repeat actions in ${locale} at ${width}px`, async ({
      page,
    }, info) => {
      const words = copy[locale];
      const backend = await stub(page, locale, width === 390 ? "dark" : "light");
      if (locale === "ms" && width === 390) {
        await page.route(`**/api/v1/activities/${entry.public_slug}`, (route) =>
          route.fulfill({ status: 404, json: {} }),
        );
      }
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/history");
      await expect(page.getByRole("heading", { name: words.history, level: 1 })).toBeVisible();
      await expect(page.getByText(old.title)).toHaveCount(0);
      await page.getByLabel(words.filter).selectOption("attended");
      await expect(page.getByText("Weekend practice")).toHaveCount(0);
      await page.getByRole("button", { name: words.more }).click();
      await expect(page.getByRole("link", { name: entry.title })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(
        locale === "zh-CN" ? "2026年12月" : "Disember 2026",
      );
      const shot = (name: string) =>
        process.env.SCREENSHOTS
          ? page.screenshot({ path: info.outputPath(`history-${locale}-${width}-${name}.png`) })
          : undefined;
      await shot("participation");
      await waitForFiniteAnimations(page);
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations.map(({ id }) => id)).toEqual([]);
      await page.getByRole("button", { name: words.join }).click();
      await expect(page).toHaveURL(`/explore?cat=sports&area=${AREA}`);
      await expect
        .poll(() =>
          backend.browse.some(
            ({ searchParams }) =>
              searchParams.get("area_id") === AREA && searchParams.get("category_id") === CATEGORY,
          ),
        )
        .toBe(true);
      await page.goBack();
      await expect(page).toHaveURL("/history?outcome=attended");
      const hosting = page.getByRole("tab", { name: words.hosting });
      await hosting.focus();
      await hosting.press("Enter");
      await expect(page).toHaveURL("/history?filter=hosting");
      await page.goto("/hosted");
      await expect(page).toHaveURL("/history?filter=hosting");
      const hostPanel = page.getByRole("tabpanel", { name: words.hosting });
      await expect(hostPanel.getByRole("link").filter({ hasText: /doubles/ })).toHaveText([
        /Next doubles/,
        /Saturday doubles/,
      ]);
      await expect(hostPanel.getByRole("link", { name: /Next doubles/ })).toContainText(" · ");
      await shot("hosting");
      await page.getByRole("link", { name: words.host }).click();
      await expect(page).toHaveURL("/create");
      await expect(page.getByLabel(words.title)).toHaveValue(old.title);
      // No day is chosen and no place is filled in.
      await expect(page.getByRole("radio", { name: words.today })).toBeVisible();
      await expect(page.locator("input[name=create-day]:checked")).toHaveCount(0);
      await expect(page.getByRole("combobox", { name: words.venue, exact: true })).toHaveValue("");
      const draft = await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? "{}"),
        draftKey,
      );
      expect(draft.values).toMatchObject({
        visibility: "invite_only",
        description: old.description,
        category_id: CATEGORY,
        address: "",
        payment_note: "",
        gear_items: [],
      });
      expect(backend.operations).toEqual([]);
      await shot("draft");
      await expectNoCspViolations(page);
    });
  }
}

for (const ownership of ["owned", "missing", "foreign"] as const) {
  test(`Host again checks the original venue by ID when it is ${ownership}`, async ({ page }) => {
    const backend = await stub(page, "en", "light", ownership);
    await page.goto(`/create?from=${old.public_slug}`);
    await expect(page).toHaveURL("/create");
    const venue = placeBox(page);
    const expected = ownership === "owned" ? old.venue : undefined;
    await expect(venue).toHaveValue(expected?.name ?? "");
    // A saved place needs no address field; its address is under the box.
    await expect(page.getByLabel("Address", { exact: true })).toHaveCount(0);
    if (expected) await expect(venue).toHaveAccessibleDescription(new RegExp(expected.address));
    expect(backend.venueLookups[0]?.searchParams.get("owned_only")).toBe("true");
    expect(backend.venueLookups[0]?.searchParams.get("area_id")).toBe(AREA);
    const savedValues = () =>
      page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").values, draftKey);
    expect(await savedValues()).toMatchObject({
      area_id: expected?.area_id ?? "",
      venue_id: expected?.id ?? "",
      paid: false,
      fee: "",
      payment_note: "",
    });
    if (expected) {
      await venue.fill(backend.replacement.name.slice(0, 4));
      await page.getByRole("option", { name: new RegExp(backend.replacement.name) }).click();
      await expect(venue).toHaveAccessibleDescription(new RegExp(backend.replacement.address));
      await expect.poll(savedValues).toMatchObject({ venue_id: backend.replacement.id });
      // After a reload another name is still another place: the saved address goes with the old one.
      await page.reload();
      await expect(venue).toHaveAccessibleDescription(new RegExp(backend.replacement.address));
      await venue.fill("Another hall");
      await expect(page.getByLabel("Address", { exact: true })).toHaveValue("");
    }
    expect(backend.operations).toEqual([]);
    await expectNoCspViolations(page);
  });
}

test("a repeat protects the current draft and rejects another host's source", async ({ page }) => {
  await stub(page, "en", "light");
  await page.goto(`/create?from=${old.public_slug}`);
  await expect(page).toHaveURL("/create");
  const title = page.getByLabel("Activity name", { exact: true });
  await title.fill("Draft I want to keep");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey))
    .toContain("Draft I want to keep");
  await page.goto(`/create?from=${entry.public_slug}`);
  await expect(page.getByRole("alert")).toHaveText("This activity cannot be used as a template.");
  await page.getByRole("link", { name: "Open Create" }).click();
  await expect(title).toHaveValue("Draft I want to keep");
  await page.goto(`/create?from=${old.public_slug}`);
  await expect(page.getByText(/You have an existing draft/)).toBeVisible();
  await page.getByRole("button", { name: "Replace draft" }).click();
  await expect(title).toHaveValue(old.title);
  await page.evaluate((key) => {
    const existing = JSON.parse(localStorage.getItem(key) ?? "{}");
    localStorage.setItem(key, JSON.stringify({ ...existing, pending: true }));
  }, draftKey);
  await page.goto(`/create?from=${old.public_slug}`);
  await expect(page.getByText(/Finish or recover the existing submission/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace draft" })).toHaveCount(0);
});
