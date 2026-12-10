import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, expectTypeOf, it } from "vitest";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { RequireAuth, RequireOnboarded, RequireRole, type GuardedRole } from "./guards";

const profile = (roles: string[]) => ({
  id: crypto.randomUUID(),
  email: "ada@example.com",
  display_name: "Ada",
  roles,
  interests: [],
  home_point: null,
  consents: [],
});
const unauthenticated = { error: { code: "AUTH_REQUIRED", message: "Sign in." } };

function LoginStandIn() {
  const location = useLocation();
  return <p>Login at {location.pathname + location.search}</p>;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginStandIn /> },
      { path: "/", element: <p>Home page</p> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/explore", element: <p>Explore page</p> },
          {
            path: "/admin",
            element: (
              <RequireRole roles={["admin", "researcher"]}>
                <p>Admin page</p>
              </RequireRole>
            ),
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  renderWithProviders(<RouterProvider router={router} />);
}

describe("RequireAuth", () => {
  it("sends a signed-out visitor to /login with the full path as next", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(unauthenticated, { status: 401 })),
    );
    renderAt("/explore?cat=futsal");
    expect(
      await screen.findByText("Login at /login?next=%2Fexplore%3Fcat%3Dfutsal"),
    ).toBeInTheDocument();
  });

  it("shows loading, then the page when signed in", async () => {
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.json(profile(["participant"]))));
    renderAt("/explore");
    expect(screen.getByRole("status")).toHaveTextContent("Loading GatherX…");
    expect(await screen.findByText("Explore page")).toBeInTheDocument();
  });

  it("offers Retry when the session check fails", async () => {
    let fail = true;
    server.use(
      http.get("*/api/v1/users/me", () =>
        fail
          ? HttpResponse.json({ error: { code: "INTERNAL", message: "x" } }, { status: 500 })
          : HttpResponse.json(profile(["participant"])),
      ),
    );
    renderAt("/explore");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load your account. Try again.",
    );
    fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Explore page")).toBeInTheDocument();
  });
});

describe("RequireRole", () => {
  it.each([["admin"], ["researcher"]])("lets a %s in", async (role) => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(profile(["participant", role]))),
    );
    renderAt("/admin");
    expect(await screen.findByText("Admin page")).toBeInTheDocument();
  });

  it("shows no access in place, with a link home, for other accounts", async () => {
    server.use(http.get("*/api/v1/users/me", () => HttpResponse.json(profile(["participant"]))));
    renderAt("/admin");
    expect(
      await screen.findByRole("heading", { name: "You don't have access to this page" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Admin page")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("link", { name: "Back to home" }));
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("accepts only admin and researcher (no organiser role, D-12)", () => {
    expectTypeOf<GuardedRole>().toEqualTypeOf<"admin" | "researcher">();
  });
});

describe("RequireOnboarded", () => {
  function renderOnboarding(path: string) {
    const router = createMemoryRouter(
      [
        { path: "/onboarding", element: <LoginStandIn /> },
        {
          element: <RequireOnboarded />,
          children: [{ path: "/explore", element: <p>Explore page</p> }],
        },
      ],
      { initialEntries: [path] },
    );
    renderWithProviders(<RouterProvider router={router} />);
  }

  it("sends an account without a username to /onboarding with the full path as next", async () => {
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({ ...profile(["admin"]), username: null }),
      ),
    );
    renderOnboarding("/explore?cat=futsal");
    expect(
      await screen.findByText("Login at /onboarding?next=%2Fexplore%3Fcat%3Dfutsal"),
    ).toBeInTheDocument();
  });

  it("shows the page once the account has a username", async () => {
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({ ...profile(["participant"]), username: "ada" }),
      ),
    );
    renderOnboarding("/explore");
    expect(await screen.findByText("Explore page")).toBeInTheDocument();
  });
});
