import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { server } from "../../test/server";
import { RequireAuth } from "../guards";
import { AppShell } from "./AppShell";

const CSRF = "test-csrf-token";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  display_name: "Ada Lovelace",
  roles: ["participant"],
  interests: [],
  home_point: null,
  consents: [],
};

function renderShell() {
  let signedIn = true;
  let signOuts = 0;
  server.use(
    http.get("*/api/v1/users/me", () =>
      signedIn
        ? HttpResponse.json(profile)
        : HttpResponse.json({ error: { code: "AUTH_REQUIRED", message: "x" } }, { status: 401 }),
    ),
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
        children: [{ element: <AppShell />, children: [{ path: "/", element: <h1>Feed</h1> }] }],
      },
    ],
    { initialEntries: ["/"] },
  );
  renderWithProviders(<RouterProvider router={router} />);
  return { signOuts: () => signOuts };
}

describe("AppShell", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
  });

  it("renders the page in main with a skip link to it", async () => {
    renderShell();
    expect(await screen.findByRole("heading", { name: "Feed" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute(
      "href",
      "#main",
    );
  });

  it("lists the five destinations; only For You is a link, marked current", async () => {
    renderShell();
    const nav = await screen.findByRole("navigation", { name: "Main" });
    const forYou = within(nav).getByRole("link", { name: "For You" });
    expect(forYou).toHaveAttribute("href", "/");
    expect(forYou).toHaveAttribute("aria-current", "page");
    for (const name of ["Explore", "Create", "Chat", "Profile"]) {
      expect(within(nav).queryByRole("link", { name: new RegExp(name) })).not.toBeInTheDocument();
      const item = within(nav).getByRole("button", { name: `${name} Coming soon` });
      expect(item).toHaveAttribute("aria-disabled", "true");
    }
  });

  it("shows Coming soon when a destination without a page is pressed", async () => {
    renderShell();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Explore Coming soon" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Coming soon");
  });

  it("signs out from the sidebar and returns to the sign-in page", async () => {
    const backend = renderShell();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(backend.signOuts()).toBe(1);
  });

  it("signs out from the account menu", async () => {
    const backend = renderShell();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Account" }));
    expect(await screen.findByRole("menu")).toHaveTextContent("Ada Lovelace");
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(backend.signOuts()).toBe(1);
  });

  it("shows the navigation in Chinese", async () => {
    initI18n("zh-CN");
    try {
      renderShell();
      const nav = await screen.findByRole("navigation", { name: "主导航" });
      expect(within(nav).getByRole("link", { name: "为你推荐" })).toBeInTheDocument();
      expect(within(nav).getByRole("button", { name: "探索 即将推出" })).toBeInTheDocument();
    } finally {
      initI18n("en");
    }
  });
});
