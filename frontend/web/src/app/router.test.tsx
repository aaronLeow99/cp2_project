import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { server } from "../test/server";
import { AppProviders, createQueryClient } from "./providers";
import { routes } from "./router";

const unauthenticated = { error: { code: "AUTH_REQUIRED", message: "Sign in." } };

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders client={createQueryClient()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe("app routes", () => {
  it("sends a signed-out visitor from / to the sign-in form", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(unauthenticated, { status: 401 })),
    );
    renderAt("/");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in to GatherX" })).toBeInTheDocument();
  });

  it("shows For You at / when signed in", async () => {
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({
          id: crypto.randomUUID(),
          email: "ada@example.com",
          display_name: "Ada",
          roles: ["participant"],
          interests: [],
          home_point: null,
          consents: [],
        }),
      ),
      http.get("*/api/v1/recommendations", () =>
        HttpResponse.json({ recommendation_id: crypto.randomUUID(), items: [] }),
      ),
    );
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "For You" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("heading", { name: "Picked for you" }),
    ).toBeInTheDocument();
  });

  it("sends unknown paths to /", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(unauthenticated, { status: 401 })),
    );
    renderAt("/no-such-page");
    expect(await screen.findByRole("heading", { name: "Sign in to GatherX" })).toBeInTheDocument();
  });

  it("renders service readiness at /status and retries", async () => {
    let calls = 0;
    server.use(
      http.get("*/health/ready", () => {
        calls += 1;
        return HttpResponse.json({ status: "ok", db: "ok", redis: "ok" });
      }),
    );
    renderAt("/status");
    expect(await screen.findByText("db ok, redis ok")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("db ok, redis ok")).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it("renders the dev ui gallery at /dev/ui in development", async () => {
    renderAt("/dev/ui");
    // The lazy gallery chunk plus 16 sample cards can take over 1 s under full-suite load.
    expect(
      await screen.findByRole("heading", { name: "GatherX UI" }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("--primary")).toHaveLength(2);
  });
});

describe("production routes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("does not register /dev/ui when DEV is false", async () => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
    const { routes: production } = await import("./router");
    const paths = production.flatMap((route) => route.children?.map((child) => child.path) ?? []);
    expect(paths).toContain("/status");
    expect(paths).not.toContain("/dev/ui");
  });
});
