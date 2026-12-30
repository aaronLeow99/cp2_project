import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18next from "i18next";
import { DISPLAY_KEY } from "../../lib/display";
import { initI18n } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { server } from "../../test/server";
import { RequireAuth } from "../guards";
import { AppShell } from "./AppShell";

const CSRF = "test-csrf-token";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  email_verified: true,
  display_name: "Ada Lovelace",
  username: "ada" as string | null,
  interests: [],
  home_point: null,
  consents: [],
};

function renderShell(
  me = profile,
  settings: { locale: string | null; theme: string } = { locale: null, theme: "system" },
  start = "/",
) {
  let signedIn = true;
  let signOuts = 0;
  server.use(
    http.get("*/api/v1/users/me", () =>
      signedIn
        ? HttpResponse.json(me)
        : HttpResponse.json({ error: { code: "AUTH_REQUIRED", message: "x" } }, { status: 401 }),
    ),
    http.get("*/api/v1/users/me/settings", () => HttpResponse.json(settings)),
    http.post("*/api/v1/auth/logout", ({ request }) => {
      if (request.headers.get("X-CSRF-Token") !== CSRF)
        return new HttpResponse(null, { status: 403 });
      signOuts += 1;
      signedIn = false;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = createMemoryRouter(
    [
      { path: "/login", element: <p>Login page</p> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: "/", element: <h1>Feed</h1> },
              { path: "/explore", element: <h1>Explore page</h1> },
              { path: "/create", element: <h1>Create page</h1> },
              { path: "/settings/:section?", element: <h1>Settings page</h1> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [start] },
  );
  renderWithProviders(<RouterProvider router={router} />);
  return { signOuts: () => signOuts };
}

describe("AppShell", () => {
  // Compiled before the tests, whose time limits are for what the shell does.
  beforeAll(async () => {
    await Promise.all([
      import("../../features/chat/unread"),
      import("../../features/notifications/watch"),
      import("../../features/notifications/components/OfferPopup"),
    ]);
  }, 30_000);

  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    initI18n("en");
  });

  it.each(["ada", null])(
    "shows the account name and available handle %s on the sidebar",
    async (username) => {
      renderShell({ ...profile, username });
      const trigger = await screen.findByRole("button", {
        name: username ? "Ada Lovelace @ada" : "Ada Lovelace",
      });
      expect(trigger).not.toHaveTextContent(profile.email);
      if (username === null) expect(trigger).not.toHaveTextContent("@");
    },
  );

  it("renders the page in main with a skip link to it", async () => {
    renderShell();
    expect(await screen.findByRole("heading", { name: "Feed" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute(
      "href",
      "#main",
    );
  });

  it.each(["en", "zh-CN", "ms"] as const)(
    "shows the GatherX wordmark untranslated in %s",
    async (language) => {
      initI18n(language);
      try {
        renderShell();
        // Phone top bar and the rail or sidebar; text only, no GX mark (D-14).
        const marks = await screen.findAllByRole("link", { name: "GatherX" });
        expect(marks).toHaveLength(2);
        for (const mark of marks) {
          expect(mark).toHaveAttribute("href", "/");
          expect(mark).toHaveTextContent(/^GatherX$/);
        }
      } finally {
        initI18n("en");
      }
    },
  );

  // jsdom applies no CSS, so the phone bar and the rail or sidebar are both in the tree: the phone
  // bar comes first, the sidebar second.
  async function navigations(name = "Main") {
    const [bar, side] = await screen.findAllByRole("navigation", { name });
    if (!bar || !side) throw new Error("expected the phone bar and the sidebar");
    return { bar, side };
  }

  it("lists the eight sidebar destinations and links to the available pages", async () => {
    renderShell();
    const { side } = await navigations();
    const home = within(side).getByRole("link", { name: "Home" });
    expect(home).toHaveAttribute("href", "/");
    expect(home).toHaveAttribute("aria-current", "page");
    // Regression: function className through the tooltip's Slot rendered as literal text.
    expect(home).toHaveClass("bg-glass-fill-selected", "font-semibold", "rounded-full");
    const explore = within(side).getByRole("link", { name: "Explore" });
    expect(explore).toHaveAttribute("href", "/explore");
    expect(explore).not.toHaveAttribute("aria-current");
    expect(within(side).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    // T-W4.04: Chat is a page now.
    expect(within(side).getByRole("link", { name: "Chat" })).toHaveAttribute("href", "/chat");
    // T-W5.02: Notifications is a page now.
    expect(within(side).getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );
    expect(within(side).getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/calendar",
    );
    expect(within(side).getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/u/ada");
    expect(within(side).getByRole("link", { name: "History" })).toHaveAttribute("href", "/history");
  });

  it("offers Create activity under the sidebar, not among its destinations", async () => {
    renderShell();
    const { bar, side } = await navigations();
    const create = screen.getByRole("link", { name: "Create activity" });
    expect(create).toHaveAttribute("href", "/create");
    expect(create).toHaveClass("xl:border", "xl:aurora-edge");
    expect(side).not.toContainElement(create);
    expect(bar).not.toContainElement(create);
  });

  it("moves the selection line to the open page and hides it on a page without an item", async () => {
    renderShell();
    const user = userEvent.setup();
    const { side } = await navigations();
    const line = side.querySelector<HTMLElement>("[data-selection-line]")!;
    expect(line).not.toHaveClass("opacity-0");
    expect(line.style.transform).toBe("translateY(0rem)");
    await user.click(within(side).getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { name: "Settings page" });
    // The eighth row.
    expect(line.style.transform).toBe("translateY(22.75rem)");
    await user.click(screen.getByRole("link", { name: "Create activity" }));
    await screen.findByRole("heading", { name: "Create page" });
    // It fades where it was instead of sliding to a wrong row.
    expect(line).toHaveClass("opacity-0");
    expect(line.style.transform).toBe("translateY(22.75rem)");
  });

  it("puts five items in the phone bar with Create in the middle", async () => {
    renderShell();
    const { bar } = await navigations();
    const items = within(bar).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Home",
      "Explore",
      "Create",
      "Chat",
      "Notifications",
    ]);
    // T-W3.01: Create opens the create page.
    expect(within(bar).getByRole("link", { name: "Create" })).toHaveAttribute("href", "/create");
  });

  it("shows Coming soon when a destination without a page is pressed", async () => {
    renderShell({ ...profile, username: null });
    const user = userEvent.setup();
    const { side } = await navigations();
    const unavailable = within(side).getByRole("button", { name: "Profile Coming soon" });
    expect(unavailable).toHaveAttribute("aria-disabled", "true");
    await user.click(unavailable);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Coming soon");
  });

  it("opens Explore from the phone bar and marks it current", async () => {
    renderShell();
    const user = userEvent.setup();
    const { bar } = await navigations();
    await user.click(within(bar).getByRole("link", { name: "Explore" }));
    expect(await screen.findByRole("heading", { name: "Explore page" })).toBeInTheDocument();
    expect(within(bar).getByRole("link", { name: "Explore" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(bar).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("signs out from the account card menu", async () => {
    const backend = renderShell();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ada Lovelace @ada" }));
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveTextContent("Ada Lovelace");
    expect(within(menu).getByRole("menuitem", { name: /Profile/ })).not.toHaveAttribute(
      "aria-disabled",
    );
    const signOut = within(menu).getByRole("menuitem", { name: "Sign out" });
    expect(signOut.previousElementSibling).toHaveAttribute("role", "separator");
    expect(menu.lastElementChild).toBe(signOut);
    await user.click(signOut);
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(backend.signOuts()).toBe(1);
  });

  it("signs out from the phone account drawer", async () => {
    const backend = renderShell();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Account" }));
    const drawer = await screen.findByRole("dialog", { name: "Ada Lovelace" });
    expect(within(drawer).getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/u/ada");
    expect(within(drawer).getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/history",
    );
    expect(within(drawer).getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/calendar",
    );
    expect(within(drawer).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    await user.click(within(drawer).getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(backend.signOuts()).toBe(1);
  });

  it("opens Settings from the phone drawer and closes the drawer", async () => {
    renderShell();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Account" }));
    const drawer = await screen.findByRole("dialog", { name: "Ada Lovelace" });
    await user.click(within(drawer).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings page" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Ada Lovelace" })).not.toBeInTheDocument();
  });

  it("marks Settings current on a settings section", async () => {
    renderShell(profile, undefined, "/settings/appearance");
    const { side } = await navigations();
    expect(within(side).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("applies the saved theme and language and keeps them for the next load", async () => {
    renderShell(profile, { locale: "zh-CN", theme: "dark" });
    expect(await screen.findAllByRole("link", { name: "设置" })).not.toHaveLength(0);
    expect(document.documentElement).toHaveClass("dark");
    expect(JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? "null")).toEqual({
      locale: "zh-CN",
      theme: "dark",
    });
  });

  it("goes back to the OS theme and the browser language after sign-out", async () => {
    const backend = renderShell(profile, { locale: "ms", theme: "dark" });
    const user = userEvent.setup();
    await screen.findAllByRole("link", { name: "Tetapan" });
    await user.click(await screen.findByRole("button", { name: "Akaun" }));
    const drawer = await screen.findByRole("dialog", { name: "Ada Lovelace" });
    await user.click(within(drawer).getByRole("button", { name: "Log keluar" }));
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(backend.signOuts()).toBe(1);
    expect(localStorage.getItem(DISPLAY_KEY)).toBeNull();
    expect(document.documentElement).not.toHaveClass("dark");
    // jsdom's navigator language is en-US.
    expect(i18next.language).toBe("en");
  });

  it("shows the email when there is no display name", async () => {
    renderShell({ ...profile, display_name: "" });
    expect(await screen.findByRole("button", { name: "ada@example.com @ada" })).toBeInTheDocument();
  });

  it("keeps the desktop email private with no username or display name", async () => {
    renderShell({ ...profile, username: null, display_name: "" });
    const accounts = await screen.findAllByRole("button", { name: "Account" });
    const account = accounts.find((button) => button.getAttribute("aria-haspopup") === "menu");
    expect(account).toHaveTextContent("Account");
    expect(account).not.toHaveTextContent(profile.email);
  });

  it("shows the navigation in Chinese", async () => {
    try {
      renderShell(profile, { locale: "zh-CN", theme: "system" });
      const { side } = await navigations("主导航");
      expect(within(side).getByRole("link", { name: "首页" })).toBeInTheDocument();
      expect(within(side).getByRole("link", { name: "探索" })).toBeInTheDocument();
      expect(within(side).getByRole("link", { name: "通知" })).toBeInTheDocument();
      expect(within(side).getByRole("link", { name: "历史" })).toHaveAttribute("href", "/history");
    } finally {
      await initI18n("en");
    }
  });

  it.each([
    [3, "3 unread", "3"],
    [12, "12 unread", "9+"],
  ])(
    "puts %i unread notifications on the bell once the first screen is idle",
    async (unread, spoken, shown) => {
      let asked = 0;
      server.use(
        http.get("*/api/v1/notifications", ({ request }) => {
          asked += 1;
          expect(new URL(request.url).searchParams.get("limit")).toBe("1");
          return HttpResponse.json({ items: [], next_cursor: null, unread_count: unread });
        }),
      );
      renderShell();
      const { bar, side } = await navigations();
      expect(await screen.findAllByText(spoken, undefined, { timeout: 5_000 })).toHaveLength(2);
      expect(within(bar).getByRole("link", { name: `Notifications ${spoken}` })).toHaveTextContent(
        shown,
      );
      expect(
        within(side).getByRole("link", { name: `Notifications ${spoken}` }),
      ).toBeInTheDocument();
      expect(asked).toBe(1);
    },
    10_000,
  );

  it("shows no verification banner for a verified email", async () => {
    renderShell();
    expect(await screen.findByRole("heading", { name: "Feed" })).toBeInTheDocument();
    expect(screen.queryByText(/Verify your email/)).not.toBeInTheDocument();
  });

  it("asks an unverified user to verify and resends the link", async () => {
    const resends: { csrf: string | null; body: unknown }[] = [];
    server.use(
      http.post("*/api/v1/auth/resend-verification", async ({ request }) => {
        resends.push({ csrf: request.headers.get("X-CSRF-Token"), body: await request.json() });
        return HttpResponse.json({ status: "accepted" }, { status: 202 });
      }),
    );
    renderShell({ ...profile, email_verified: false });
    const banner = await screen.findByRole("region", {
      name: "Verify your email to create activities. We sent a link to ada@example.com.",
    });
    // Above the page content, inside main.
    expect(within(screen.getByRole("main")).getByRole("region")).toBe(banner);
    const user = userEvent.setup();
    await user.click(within(banner).getByRole("button", { name: "Resend verification email" }));
    expect(await within(banner).findByRole("status")).toHaveTextContent(
      "We sent a new link to ada@example.com.",
    );
    expect(resends).toEqual([{ csrf: CSRF, body: { email: "ada@example.com" } }]);
  });

  it("shows the resend rate limit in the banner", async () => {
    server.use(
      http.post("*/api/v1/auth/resend-verification", () =>
        HttpResponse.json({ error: { code: "RATE_LIMITED", message: "x" } }, { status: 429 }),
      ),
    );
    renderShell({ ...profile, email_verified: false });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Resend verification email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many emails requested. Try again in 15 minutes.",
    );
  });
});
