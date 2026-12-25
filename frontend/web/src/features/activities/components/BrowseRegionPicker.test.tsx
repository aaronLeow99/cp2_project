import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import { privateKey } from "../../auth/session-cache";
import { recommendKeys } from "../../recommend/api";
import { BrowseRegionPicker } from "./BrowseRegionPicker";

const CSRF = "test-csrf-token";
const COUNTRY = "fixture-my";
const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const PERLIS = "fixture-perlis";

const profile = {
  id: "fixture-viewer",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada",
  bio: null,
  home_area_id: null,
  interests: [],
  home_point: null,
  consents: [],
};

const regions = [
  { id: COUNTRY, parent_id: null, level: "country", code: "my", name: "Malaysia", sort_order: 0 },
  {
    id: SELANGOR,
    parent_id: COUNTRY,
    level: "state",
    code: "sgr",
    name: "Selangor",
    sort_order: 1,
  },
  { id: PERLIS, parent_id: COUNTRY, level: "state", code: "pls", name: "Perlis", sort_order: 2 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];

type SavedSettings = {
  locale: string | null;
  theme: string;
  browse_region_id: string | null;
};

function setupBackend({
  initial = { locale: "en", theme: "system", browse_region_id: null } as SavedSettings,
  failSave = false,
} = {}) {
  let current = { ...initial };
  const calls = {
    regionQueries: [] as string[],
    patches: [] as unknown[],
  };
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
    http.get("*/api/v1/regions", ({ request }) => {
      const search = new URL(request.url).search;
      calls.regionQueries.push(search);
      const items = search.includes("include_empty=true")
        ? regions
        : regions.filter((r) => r.id !== PERLIS);
      return HttpResponse.json({ items });
    }),
    http.get("*/api/v1/users/me/settings", () => HttpResponse.json(current)),
    http.patch("*/api/v1/users/me/settings", async ({ request }) => {
      const body = (await request.json()) as Partial<SavedSettings>;
      calls.patches.push(body);
      if (request.headers.get("X-CSRF-Token") !== CSRF) {
        return new HttpResponse(null, { status: 403 });
      }
      if (failSave) {
        return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: 503 });
      }
      current = { ...current, ...body };
      return HttpResponse.json(current);
    }),
  );
  return calls;
}

function renderPicker(mode: "popover" | "sheet" = "popover") {
  return renderWithProviders(<BrowseRegionPicker mode={mode} />);
}

describe("BrowseRegionPicker", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });

  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
  });

  it.each(["popover", "sheet"] as const)(
    "loads include_empty regions on open in %s mode, picks area/state/Malaysia and invalidates Home & Explore",
    async (mode) => {
      const calls = setupBackend();
      const user = userEvent.setup();
      const { client } = renderPicker(mode);

      const trigger = await screen.findByRole("button", { name: "Browse region: Malaysia" });
      await user.click(trigger);

      const dialog = await screen.findByRole("dialog", { name: "Browse region" });
      expect(
        await within(dialog).findByRole("button", { name: "All of Malaysia" }),
      ).toHaveAttribute("aria-current", "true");
      expect(calls.regionQueries).toContain("?include_empty=true");

      // Seed Home & Explore caches once the session is active, to verify they are invalidated.
      const recKey = privateKey(profile.id, ...recommendKeys.list);
      const homeKey = privateKey(profile.id, "activities", "home", 6);
      const exploreKey = privateKey(profile.id, "activities", "browse", { browse: true });
      client.setQueryData(recKey, { recommendation_id: "r1", items: [] });
      client.setQueryData(homeKey, { sections: [] });
      client.setQueryData(exploreKey, { pages: [], pageParams: [] });

      // Pick a state without areas directly (Perlis).
      await user.click(within(dialog).getByRole("button", { name: "Perlis" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(calls.patches).toEqual([{ browse_region_id: PERLIS }]);
      expect(await screen.findByRole("button", { name: "Browse region: Perlis" })).toBeVisible();
      expect(client.getQueryState(recKey)?.isInvalidated).toBe(true);
      expect(client.getQueryState(homeKey)?.isInvalidated).toBe(true);
      expect(client.getQueryState(exploreKey)?.isInvalidated).toBe(true);

      // Open again, drill into Selangor, and pick Petaling Jaya.
      await user.click(screen.getByRole("button", { name: "Browse region: Perlis" }));
      const second = await screen.findByRole("dialog", { name: "Browse region" });
      await user.click(within(second).getByRole("button", { name: "Selangor" }));
      await user.click(within(second).getByRole("button", { name: "Petaling Jaya" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(calls.patches.at(-1)).toEqual({ browse_region_id: PJ });
      expect(
        await screen.findByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }),
      ).toBeVisible();

      // Re-opening starts on Selangor (with Petaling Jaya current), then pick All of Selangor.
      await user.click(
        screen.getByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }),
      );
      const third = await screen.findByRole("dialog", { name: "Browse region" });
      expect(within(third).getByRole("button", { name: "Petaling Jaya" })).toHaveAttribute(
        "aria-current",
        "true",
      );
      await user.click(within(third).getByRole("button", { name: "All of Selangor" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(calls.patches.at(-1)).toEqual({ browse_region_id: SELANGOR });
      expect(await screen.findByRole("button", { name: "Browse region: Selangor" })).toBeVisible();

      // Go back to All of Malaysia (sends null).
      await user.click(screen.getByRole("button", { name: "Browse region: Selangor" }));
      const fourth = await screen.findByRole("dialog", { name: "Browse region" });
      await user.click(within(fourth).getByRole("button", { name: "Back to states" }));
      await user.click(within(fourth).getByRole("button", { name: "All of Malaysia" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(calls.patches.at(-1)).toEqual({ browse_region_id: null });
      expect(await screen.findByRole("button", { name: "Browse region: Malaysia" })).toBeVisible();
    },
  );

  it("keeps the picker open with an error and restores the previous region when saving fails", async () => {
    setupBackend({
      initial: { locale: "en", theme: "system", browse_region_id: PJ },
      failSave: true,
    });
    const user = userEvent.setup();
    renderPicker("popover");

    const trigger = await screen.findByRole("button", {
      name: "Browse region: Petaling Jaya, Selangor",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Browse region" });
    await user.click(within(dialog).getByRole("button", { name: "All of Selangor" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Could not save. Your previous choice is back.",
    );
    expect(screen.getByRole("dialog", { name: "Browse region" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Browse region: Petaling Jaya, Selangor" }),
    ).toBeVisible();
  });

  it("is translated into Chinese and Malay", async () => {
    setupBackend({ initial: { locale: "zh-CN", theme: "system", browse_region_id: null } });
    initI18n("zh-CN");
    const user = userEvent.setup();
    const chinese = renderPicker("popover");
    await user.click(await screen.findByRole("button", { name: "浏览地区：马来西亚" }));
    const zhDialog = await screen.findByRole("dialog", { name: "浏览地区" });
    expect(await within(zhDialog).findByRole("button", { name: "全马来西亚" })).toBeVisible();
    chinese.unmount();

    setupBackend({ initial: { locale: "ms", theme: "system", browse_region_id: null } });
    initI18n("ms");
    renderPicker("sheet");
    await user.click(await screen.findByRole("button", { name: "Kawasan semakan: Malaysia" }));
    const msDialog = await screen.findByRole("dialog", { name: "Kawasan semakan" });
    expect(await within(msDialog).findByRole("button", { name: "Seluruh Malaysia" })).toBeVisible();
  });
});
