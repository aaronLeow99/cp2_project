import { render, screen } from "@testing-library/react";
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
  it("renders the sign-in form at /", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(unauthenticated, { status: 401 })),
    );
    renderAt("/");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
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

  it("shows the signed-out gate at /organiser", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(unauthenticated, { status: 401 })),
    );
    renderAt("/organiser");
    expect(
      await screen.findByRole("heading", { name: "Sign in to manage activities" }),
    ).toBeInTheDocument();
  });

  it("renders the dev ui gallery at /dev/ui in development", async () => {
    renderAt("/dev/ui");
    expect(await screen.findByRole("heading", { name: "GatherX UI" })).toBeInTheDocument();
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
