import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, Outlet } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { useApplySettings } from "../features/settings/api";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { SettingsRoute } from "./SettingsRoute";

const CSRF = "test-csrf-token";
const KL = "fixture-kl";
const CHERAS = "fixture-cheras";
const SELANGOR = "fixture-selangor";
const PJ = "fixture-pj";
const profile = {
  id: "fixture-viewer",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada",
  bio: null,
  home_area_id: PJ,
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};
const regions = [
  { id: KL, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: SELANGOR, parent_id: null, level: "state", code: "sgr", name: "Selangor", sort_order: 1 },
  { id: CHERAS, parent_id: KL, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
  { id: PJ, parent_id: SELANGOR, level: "area", code: "pj", name: "Petaling Jaya", sort_order: 0 },
];

type Saved = { locale: string | null; theme: string; email_notifications?: boolean };

function backend({
  settings = { locale: null, theme: "system" } as Saved,
  failSettings = false,
  failArea = false,
} = {}) {
  const calls = { settings: [] as unknown[], profile: [] as unknown[], recommendations: 0 };
  let current = settings;
  let me = profile;
  server.use(
    http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })),
    http.get("*/api/v1/users/ada", () => HttpResponse.json({ avatar_url: null, banner_url: null })),
    http.get("*/api/v1/users/me/settings", () => HttpResponse.json(current)),
    http.patch("*/api/v1/users/me/settings", async ({ request }) => {
      const body = (await request.json()) as Partial<Saved>;
      calls.settings.push(body);
      if (request.headers.get("X-CSRF-Token") !== CSRF)
        return new HttpResponse(null, { status: 403 });
      if (failSettings)
        return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: 503 });
      // A first write without a locale stores the column default (en), as the API does.
      current = { ...current, ...body, locale: body.locale ?? current.locale ?? "en" };
      return HttpResponse.json(current);
    }),
    http.patch("*/api/v1/users/me", async ({ request }) => {
      const body = (await request.json()) as { home_area_id: string };
      calls.profile.push(body);
      if (failArea)
        return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: 503 });
      me = { ...me, home_area_id: body.home_area_id };
      return HttpResponse.json(me);
    }),
    http.get("*/api/v1/recommendations", () => {
      calls.recommendations += 1;
      return HttpResponse.json({ recommendation_id: null, items: [] });
    }),
  );
  return calls;
}

/** The shell applies the saved settings (AppShell); this stands in for it. */
function Shell() {
  useApplySettings();
  return <Outlet />;
}

function renderPage(url = "/settings") {
  const router = createMemoryRouter(
    [
      {
        element: <Shell />,
        children: [{ path: "/settings/:section?", element: <SettingsRoute /> }],
      },
    ],
    { initialEntries: [url] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  const view = renderWithProviders(<RouterProvider router={router} />, client);
  return { ...view, router };
}

function wide(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: matches && query === "(min-width: 768px)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe("SettingsRoute", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
    wide(false);
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    vi.unstubAllGlobals();
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    initI18n("en");
  });

  it("previews a selected avatar and removes the saved image with CSRF", async () => {
    backend();
    const uploaded = "/media/avatar/fixture.webp";
    let avatar: string | null = uploaded;
    server.use(
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ avatar_url: avatar })),
      http.delete("*/api/v1/users/me/avatar", ({ request }) => {
        if (request.headers.get("X-CSRF-Token") !== CSRF)
          return new HttpResponse(null, { status: 403 });
        avatar = null;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage("/settings/account");
    const input = await screen.findByLabelText("Avatar");
    expect(screen.getByRole("img", { name: "Avatar" })).toHaveAttribute("src", uploaded);
    await user.upload(input, new File(["photo"], "personal-name.png", { type: "image/png" }));
    expect(screen.getByRole("img", { name: "Avatar" }).getAttribute("src")).toMatch(/^blob:/);
    await user.click(screen.getByRole("button", { name: "Remove avatar" }));
    expect(await screen.findByText("Image removed.")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Avatar" })).not.toBeInTheDocument();
  });

  it("blocks an oversized selection while preserving the saved image", async () => {
    backend();
    const uploaded = "/media/banner/fixture.webp";
    let requests = 0;
    server.use(
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ banner_url: uploaded })),
      http.post("*/api/v1/users/me/banner", () => {
        requests++;
        return new HttpResponse(null, { status: 415 });
      }),
    );
    const user = userEvent.setup();
    renderPage("/settings/account");
    const input = await screen.findByLabelText("Banner");
    await user.upload(
      input,
      new File([new ArrayBuffer(2 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("exceeds the file size or pixel limit");
    expect(screen.getByRole("button", { name: "Upload banner" })).toBeDisabled();
    expect(screen.getByRole("img", { name: "Banner" })).toHaveAttribute("src", uploaded);
    expect(requests).toBe(0);
  });

  it("lists the sections on phone, with no section open", async () => {
    backend();
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Account", "/settings/account"],
      ["Appearance", "/settings/appearance"],
      ["Privacy & security", "/settings/privacy"],
      ["Language", "/settings/language"],
      ["Notifications", "/settings/notifications"],
    ]);
    expect(screen.queryByRole("heading", { level: 2, name: "Account" })).not.toBeInTheDocument();
  });

  it("explains each visibility option and saves only the selected setting", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderPage("/settings/privacy");
    const everyone = await screen.findByRole("radio", { name: "Everyone" });
    const members = screen.getByRole("radio", { name: "Shared activity members" });
    const privateOption = screen.getByRole("radio", { name: "Only you" });
    expect(everyone).toBeChecked();
    expect(everyone).toHaveAccessibleDescription(/even if they are signed out/);
    expect(members).toHaveAccessibleDescription(/held a confirmed place/);
    expect(privateOption).toHaveAccessibleDescription("Only you can see your profile.");
    await user.click(members);
    expect(await screen.findByText("Profile visibility saved.")).toBeVisible();
    expect(calls.settings).toEqual([{ profile_visibility: "members" }]);
    expect(members).toBeChecked();
  });

  it("restores the saved profile visibility when the write fails", async () => {
    backend({ failSettings: true });
    const user = userEvent.setup();
    renderPage("/settings/privacy");
    await user.click(await screen.findByRole("radio", { name: "Only you" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("radio", { name: "Everyone" })).toBeChecked();
  });

  it("opens Account from 768 px, and drops an unknown section", async () => {
    backend();
    wide(true);
    const { router } = renderPage();
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/account"));
    expect(await screen.findByRole("heading", { level: 2, name: "Account" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page");

    await router.navigate("/settings/billing");
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/account"));
  });

  it("shows a section with a way back on phone", async () => {
    backend();
    renderPage("/settings/language");
    expect(await screen.findByRole("heading", { level: 2, name: "Language" })).toBeVisible();
    expect(screen.getByRole("link", { name: "All settings" })).toHaveAttribute("href", "/settings");
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toHaveClass(
      "max-md:hidden",
    );
  });

  it("applies and saves a theme at once, with the language shown on the first save", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderPage("/settings/appearance");
    const group = await screen.findByRole("group", { name: "Theme" });
    expect(within(group).getByRole("button", { name: /System/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(group).getByRole("button", { name: /Dark/ }));
    expect(document.documentElement).toHaveClass("dark");
    expect(within(group).getByRole("button", { name: /Dark/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(calls.settings).toEqual([{ locale: "en", theme: "dark" }]));
    // Later saves send only what changed.
    await user.click(within(group).getByRole("button", { name: /Light/ }));
    await waitFor(() => expect(calls.settings.at(-1)).toEqual({ theme: "light" }));
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("puts the previous theme back and says so when the save fails", async () => {
    backend({ settings: { locale: "en", theme: "light" }, failSettings: true });
    const user = userEvent.setup();
    renderPage("/settings/appearance");
    const group = await screen.findByRole("group", { name: "Theme" });
    await user.click(within(group).getByRole("button", { name: /Dark/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save. Your previous choice is back.",
    );
    expect(within(group).getByRole("button", { name: /Light/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(document.documentElement).not.toHaveClass("dark");
    expect(group).toHaveAccessibleDescription("Could not save. Your previous choice is back.");
  });

  it("marks the browser language until one is chosen, and switches the page at once", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderPage("/settings/language");
    const group = await screen.findByRole("group", { name: "Language" });
    expect(within(group).getByRole("button", { name: /English/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(/always show in Malaysia time/)).toBeVisible();
    await user.click(within(group).getByRole("button", { name: /简体中文/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "语言" })).toBeVisible();
    expect(i18next.language).toBe("zh-CN");
    await waitFor(() => expect(calls.settings).toEqual([{ locale: "zh-CN" }]));
  });

  it("shows the email switch as saved, says what is always sent, and saves a change at once", async () => {
    const calls = backend({
      settings: { locale: "en", theme: "system", email_notifications: true },
    });
    const user = userEvent.setup();
    renderPage("/settings/notifications");
    const toggle = await screen.findByRole("switch", { name: "Optional emails" });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(
      "Email booking confirmations with a calendar file, and reminders you choose.",
    );
    expect(
      screen.getByText(
        "Offers, cancellations, removal by the host, schedule or place changes and standard reminders for activities you joined are always sent.",
      ),
    ).toBeVisible();

    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    await waitFor(() => expect(calls.settings).toEqual([{ email_notifications: false }]));
    await user.click(toggle);
    await waitFor(() => expect(calls.settings.at(-1)).toEqual({ email_notifications: true }));
    expect(toggle).toBeChecked();
  });

  it("puts the email switch back and says so when the save fails", async () => {
    backend({
      settings: { locale: "en", theme: "system", email_notifications: true },
      failSettings: true,
    });
    const user = userEvent.setup();
    renderPage("/settings/notifications");
    const toggle = await screen.findByRole("switch", { name: "Optional emails" });
    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save. Your previous choice is back.",
    );
    expect(toggle).toBeChecked();
  });

  it("reads in Chinese and Malay", async () => {
    backend({ settings: { locale: "zh-CN", theme: "system", email_notifications: false } });
    initI18n("zh-CN");
    const chinese = renderPage("/settings/notifications");
    const toggle = await screen.findByRole("switch", { name: "可选邮件" });
    expect(toggle).not.toBeChecked();
    chinese.unmount();

    backend({ settings: { locale: "ms", theme: "system", email_notifications: true } });
    initI18n("ms");
    renderPage("/settings/notifications");
    expect(await screen.findByRole("switch", { name: "E-mel pilihan" })).toBeChecked();
  });

  it("saves the home area only after the picker confirms it, areas only", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderPage("/settings/account");
    expect(await screen.findByText("Selangor · Petaling Jaya")).toBeVisible();
    const change = await screen.findByRole("button", { name: "Change Home area" });
    await waitFor(() => expect(change).toBeEnabled());
    await user.click(change);
    const picker = await screen.findByRole("dialog", { name: "Choose your home area" });
    // Opens on the home area's state; no "All areas" or "All of <state>".
    expect(within(picker).getByRole("button", { name: "Petaling Jaya" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(picker).queryByRole("button", { name: /^All / })).not.toBeInTheDocument();
    const save = within(picker).getByRole("button", { name: "Save home area" });
    expect(save).toBeDisabled();
    await user.click(within(picker).getByRole("button", { name: "Back to states" }));
    expect(within(picker).queryByRole("button", { name: "All areas" })).not.toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "Kuala Lumpur" }));
    await user.click(within(picker).getByRole("button", { name: "Cheras" }));
    // Choosing is not saving.
    expect(calls.profile).toEqual([]);
    await user.click(within(picker).getByRole("button", { name: "Save home area" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Choose your home area" }),
      ).not.toBeInTheDocument(),
    );
    expect(calls.profile).toEqual([{ home_area_id: CHERAS }]);
    expect(screen.getByText("Kuala Lumpur · Cheras")).toBeVisible();
    expect(screen.getByText("Home area saved.")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Change Home area" })).toHaveFocus();
  });

  it("keeps the picker open with the error when the home area cannot be saved", async () => {
    const calls = backend({ failArea: true });
    const user = userEvent.setup();
    renderPage("/settings/account");
    const change = await screen.findByRole("button", { name: "Change Home area" });
    await waitFor(() => expect(change).toBeEnabled());
    await user.click(change);
    const picker = await screen.findByRole("dialog", { name: "Choose your home area" });
    await user.click(within(picker).getByRole("button", { name: "Back to states" }));
    await user.click(within(picker).getByRole("button", { name: "Kuala Lumpur" }));
    await user.click(within(picker).getByRole("button", { name: "Cheras" }));
    await user.click(within(picker).getByRole("button", { name: "Save home area" }));
    expect(await within(picker).findByRole("alert")).toHaveTextContent(
      "Could not save your home area. Try again.",
    );
    expect(calls.profile).toHaveLength(1);
    // Closing without saving keeps the saved area.
    await user.keyboard("{Escape}");
    expect(screen.getByText("Selangor · Petaling Jaya")).toBeVisible();
  });
});
