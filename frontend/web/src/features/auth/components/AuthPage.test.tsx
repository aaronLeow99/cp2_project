import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { categoryKeys } from "../../activities/api";
import { AuthPage } from "./AuthPage";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";

const CSRF = "test-csrf-token";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  email_verified: true,
  display_name: "Ada",
  interests: [],
  home_point: null,
  consents: [],
};
const unauthenticated = { error: { code: "AUTH_REQUIRED", message: "Sign in." } };

/** Catalogue order with pilots spread out, as GET /categories might return them. */
const CATALOGUE = [
  ["video-games", false],
  ["fitness-wellness", true],
  ["music-performance", false],
  ["sports", true],
  ["arts-crafts", false],
  ["tabletop-games", true],
  ["outdoor-adventure", false],
  ["food-drink", false],
  ["new-sport", false],
] as const;
const categories = CATALOGUE.map(([code, isPilot], index) => ({
  id: crypto.randomUUID(),
  code,
  name: code === "new-sport" ? "New sport" : code,
  icon: "circle",
  is_pilot: isPilot,
  is_outdoor: false,
  asks_level: true,
  sort_order: index,
}));

function backend(login: (request: Request) => Response) {
  let signedIn = false;
  server.use(
    http.get("*/api/v1/users/me", () =>
      signedIn ? HttpResponse.json(profile) : HttpResponse.json(unauthenticated, { status: 401 }),
    ),
    http.post("*/api/v1/auth/login", ({ request }) => {
      const response = login(request);
      signedIn = response.status === 204;
      return response;
    }),
  );
}

/** The sign-in page at `path`, with stand-in pages to land on afterwards. */
function renderLogin(path: string, catalogue: "ok" | "error" = "ok") {
  server.use(
    http.get("*/api/v1/categories", () =>
      catalogue === "ok"
        ? HttpResponse.json({ items: categories })
        : HttpResponse.json({ error: { code: "INTERNAL", message: "x" } }, { status: 500 }),
    ),
  );
  const router = createMemoryRouter(
    [
      {
        lazy: async () => ({
          Component: (await import("../../../app/layouts/AuthLayout")).AuthLayout,
        }),
        children: [
          { path: "/login", element: <AuthPage /> },
          { path: "/signup", element: <AuthPage initialMode="register" /> },
        ],
      },
      { path: "/forgot-password", element: <p>Forgot page</p> },
      { path: "/", element: <p>Home page</p> },
      { path: "/a/friday-futsal", element: <p>Activity page</p> },
    ],
    { initialEntries: [path] },
  );
  return renderWithProviders(<RouterProvider router={router} />).client;
}

async function signIn(path = "/login") {
  const user = userEvent.setup();
  renderLogin(path);
  await user.type(await screen.findByLabelText("Email or username"), profile.email);
  await user.type(screen.getByLabelText("Password"), "correct horse battery");
  await user.click(await screen.findByRole("button", { name: "Sign in" }));
}

describe("AuthPage", () => {
  // The first test must not also pay for compiling the page that is loaded on demand.
  beforeAll(() => import("../../../app/layouts/AuthLayout"));
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
  });

  it("signs in with the CSRF header and goes to ?next=", async () => {
    backend((request) =>
      request.headers.get("X-CSRF-Token") === CSRF
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json({ error: { code: "CSRF_FAILED", message: "No." } }, { status: 403 }),
    );
    await signIn("/login?next=%2Fa%2Ffriday-futsal");
    expect(await screen.findByText("Activity page")).toBeInTheDocument();
  });

  it("ignores a ?next= that leaves the site", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    await signIn("/login?next=https%3A%2F%2Fevil.example");
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("sends a signed-in visitor straight on", async () => {
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.json(profile)));
    renderLogin("/login?next=%2Fa%2Ffriday-futsal");
    expect(await screen.findByText("Activity page")).toBeInTheDocument();
  });

  it("shows the server error when the credentials are rejected", async () => {
    backend(() => HttpResponse.json(unauthenticated, { status: 401 }));
    await signIn();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your email or username and password and try again.",
    );
    expect(screen.getByRole("heading", { name: "Sign in to GatherX" })).toBeInTheDocument();
  });

  it("shows at most six category chips, pilots first, with translated names", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    renderLogin("/login");
    const list = await screen.findByRole("list", { name: "Activity types" });
    const chips = within(list).getAllByRole("listitem");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "Fitness & Wellness",
      "Sports",
      "Tabletop Games",
      "Video Games",
      "Music & Performance",
      "Arts & Crafts",
    ]);
  });

  it("falls back to the API name for a category without a translation", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    categories.forEach((category) => (category.is_pilot = category.code === "new-sport"));
    try {
      renderLogin("/login");
      const list = await screen.findByRole("list", { name: "Activity types" });
      expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("New sport");
    } finally {
      categories.forEach((category, index) => (category.is_pilot = CATALOGUE[index]?.[1] ?? false));
    }
  });

  it("leaves the chips out without an error when categories fail to load", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    const client = renderLogin("/login", "error");
    await waitFor(() => expect(client.getQueryState(categoryKeys.all)?.status).toBe("error"));
    expect(screen.getByRole("heading", { name: "Sign in to GatherX" })).toBeInTheDocument();
    expect(screen.getByText("Find your people.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Activity types" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers the Android app as a QR code and a download link", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    renderLogin("/login");
    expect(
      await screen.findByRole("img", { name: "QR code to download the GatherX Android app" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download GatherX for Android" })).toHaveAttribute(
      "href",
      "/download/",
    );
    // Not on the sign-in page any more; /status still works by address.
    expect(screen.queryByRole("link", { name: "System status" })).not.toBeInTheDocument();
  });

  it("shows the page and the server error in Chinese", async () => {
    initI18n("zh-CN");
    try {
      backend(() => HttpResponse.json(unauthenticated, { status: 401 }));
      const user = userEvent.setup();
      renderLogin("/login");
      await user.type(await screen.findByLabelText("电子邮箱或用户名"), profile.email);
      await user.type(screen.getByLabelText("密码"), "correct horse battery");
      await user.click(screen.getByRole("button", { name: "登录" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "请检查邮箱或用户名以及密码后重试。",
      );
      expect(screen.getByRole("heading", { name: "登录 GatherX" })).toBeInTheDocument();
      // The brand panel's wordmark is never translated (D-14).
      expect(screen.getByText("GatherX")).toBeInTheDocument();
    } finally {
      initI18n("en");
    }
  });

  it("links to password recovery from the sign-in form only", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    const user = userEvent.setup();
    renderLogin("/login");
    const recovery = await screen.findByRole("link", { name: "Forgot password?" });
    await user.click(screen.getByRole("button", { name: "Create an account" }));
    expect(recovery).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.click(screen.getByRole("link", { name: "Forgot password?" }));
    expect(await screen.findByText("Forgot page")).toBeInTheDocument();
  });

  it("opens /signup in register mode and mentions the verification email", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    server.use(
      http.post("*/api/v1/auth/register", () =>
        HttpResponse.json({ status: "accepted" }, { status: 202 }),
      ),
    );
    const user = userEvent.setup();
    renderLogin("/signup");
    expect(await screen.findByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Display name"), "Ada");
    await user.type(screen.getByLabelText("Email address"), profile.email);
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Registration submitted. Check your email for a verification link, then sign in.",
    );
  });

  it.each([
    ["en", "Create account", "Display name"],
    ["zh-CN", "创建账号", "显示名称"],
    ["ms", "Cipta akaun", "Nama paparan"],
  ])("sends the interface language (%s) with the sign-up", async (locale, button, nameLabel) => {
    let body: unknown;
    initI18n(locale as Parameters<typeof initI18n>[0]);
    backend(() => new HttpResponse(null, { status: 204 }));
    server.use(
      http.post("*/api/v1/auth/register", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ status: "accepted" }, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderLogin("/signup");
    await user.type(await screen.findByLabelText(nameLabel), "Ada");
    await user.type(screen.getByLabelText(/^(Email address|电子邮箱|Alamat e-mel)/), profile.email);
    await user.type(screen.getByLabelText(/^(Password|密码|Kata laluan)/), "correct horse battery");
    await user.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(body).toMatchObject({ email: profile.email, locale }));
  });

  it.each([
    ["an email address", "ada@example.com", { email: "ada@example.com" }],
    ["a username", "Ada_1", { username: "Ada_1" }],
  ])("sends %s from the one sign-in field as that identifier", async (_, typed, identifier) => {
    let body: unknown;
    backend(() => new HttpResponse(null, { status: 204 }));
    server.use(
      http.post("*/api/v1/auth/login", async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 401 });
      }),
    );
    const user = userEvent.setup();
    renderLogin("/login");
    await user.type(await screen.findByLabelText("Email or username"), typed);
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("alert");
    expect(body).toEqual({ ...identifier, password: "correct horse battery" });
  });

  it("shows translated errors under empty fields, focuses the first and sends nothing", async () => {
    let sent = false;
    backend(() => {
      sent = true;
      return new HttpResponse(null, { status: 204 });
    });
    const user = userEvent.setup();
    renderLogin("/login");
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    const identifier = screen.getByLabelText("Email or username");
    await waitFor(() => expect(identifier).toHaveFocus());
    expect(identifier).toHaveAttribute("aria-invalid", "true");
    expect(identifier).toHaveAccessibleDescription("Fill in this field.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Fill in this field.");
    expect(sent).toBe(false);
  });

  it("checks the register fields like the backend before sending", async () => {
    let sent = false;
    server.use(
      http.post("*/api/v1/auth/register", () => {
        sent = true;
        return HttpResponse.json({ status: "accepted" }, { status: 202 });
      }),
    );
    backend(() => new HttpResponse(null, { status: 204 }));
    const user = userEvent.setup();
    renderLogin("/signup");
    await user.type(await screen.findByLabelText("Display name"), "Ada");
    await user.type(screen.getByLabelText("Email address"), "not-an-address");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByLabelText("Email address")).toHaveAccessibleDescription(
      "Enter a valid email address.",
    );
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Use at least 12 characters. This password is too short.",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(sent).toBe(false);
  });

  it("carries an email address between the sign-in and register forms", async () => {
    backend(() => new HttpResponse(null, { status: 204 }));
    const user = userEvent.setup();
    renderLogin("/login");
    await user.type(await screen.findByLabelText("Email or username"), profile.email);
    await user.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByLabelText("Email address")).toHaveValue(profile.email);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByLabelText("Email or username")).toHaveValue(profile.email);
  });
});
