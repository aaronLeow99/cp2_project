import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/session-cache";
import { attendanceDays } from "../features/profile/components/ProfileCharts";
import { profileKeys } from "../features/profile/keys";
import type { Profile } from "../lib/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { ProfileRoute } from "./ProfileRoute";

const ada = {
  username: "ada",
  display_name: "Ada Lovelace",
  bio: "Mixed doubles and board games.",
  home_area_name: "Petaling Jaya",
  member_since: "2026-01-02T00:00:00Z",
};

const me: Profile = {
  id: "viewer-id",
  email: "viewer@example.com",
  email_verified: true,
  username: "viewer",
  display_name: "Viewer",
  home_area_id: null,
  bio: null,
  home_point: null,
  interests: [],
  roles: ["participant"],
  consents: [],
};

const ok = (item: string) => ({
  items: [
    {
      activity_id: item,
      public_slug: item,
      status: "completed",
      title: item,
      starts_at: "2026-12-14T10:00:00Z",
      ends_at: "2026-12-14T12:00:00Z",
      category_id: "badminton",
      area_name: null,
      outcome: null,
    },
  ],
  next_cursor: item === "Doubles" ? "next" : null,
});

function openProfile(account?: Profile, path = "/u/ada") {
  const client = createQueryClient();
  if (account) client.setQueryData(sessionKeys.session, account);
  const router = createMemoryRouter([{ path: "/u/:username", element: <ProfileRoute /> }], {
    initialEntries: [path],
  });
  renderWithProviders(<RouterProvider router={router} />, client);
  return { client, router };
}

describe("ProfileRoute", () => {
  beforeEach(() => {
    server.use(
      http.get("*/api/v1/users/ada/badges", () =>
        HttpResponse.json({
          items: [{ badge_code: "attended_1", category_id: null }],
        }),
      ),
    );
  });

  it("shows history by default to signed-out visitors and never fetches personal data", async () => {
    const requests: string[] = [];
    server.use(
      http.get("*/api/v1/users/me/*", ({ request }) => {
        requests.push(request.url);
        return new HttpResponse(null, { status: 401 });
      }),
      http.get("*/api/v1/users/me", ({ request }) => {
        requests.push(request.url);
        return new HttpResponse(null, { status: 401 });
      }),
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ ...ada, relation: "anonymous" })),
      http.get("*/api/v1/users/ada/history", ({ request }) =>
        HttpResponse.json(
          ok(new URL(request.url).searchParams.has("cursor") ? "Futsal" : "Doubles"),
        ),
      ),
      http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    );
    openProfile();
    expect(await screen.findByRole("heading", { name: "Ada Lovelace" })).toBeVisible();
    expect(await screen.findByText("First verified attendance")).toBeVisible();
    expect(screen.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Groups" })).not.toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Doubles/ })).toHaveAttribute(
      "href",
      "/a/Doubles",
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: /Futsal/ })).toBeVisible();
    expect(requests).toEqual([]);
  });

  it("removes previously authorized data when a member loses visibility", async () => {
    let denied = false;
    server.use(
      http.get("*/api/v1/users/ada", () =>
        denied
          ? new HttpResponse(null, { status: 404 })
          : HttpResponse.json({ ...ada, relation: "member" }),
      ),
      http.get("*/api/v1/users/ada/history", () => HttpResponse.json(ok("Doubles"))),
      http.get("*/api/v1/users/ada/badges", () =>
        denied
          ? new HttpResponse(null, { status: 404 })
          : HttpResponse.json({ items: [{ badge_code: "attended_1", category_id: null }] }),
      ),
      http.get("*/api/v1/users/unknown", () => new HttpResponse(null, { status: 404 })),
      http.get("*/api/v1/users/me/settings", () =>
        HttpResponse.json({ theme: "system", locale: "en" }),
      ),
      http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    );
    const { client, router } = openProfile(me, "/u/ada?tab=groups");
    expect(await screen.findByRole("link", { name: /Doubles/ })).toBeVisible();
    expect(await screen.findByText("First verified attendance")).toBeVisible();
    expect(screen.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Groups" })).not.toBeInTheDocument();
    denied = true;
    await act(() => client.invalidateQueries({ queryKey: profileKeys(me.id, "ada").badges }));
    expect(await screen.findByRole("heading", { name: "User not found" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Doubles/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ada Lovelace" })).not.toBeInTheDocument();
    expect(screen.queryByText("First verified attendance")).not.toBeInTheDocument();
    await act(() => router.navigate("/u/unknown"));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "User not found" })).toBeVisible(),
    );
  });

  it("lets only the owner open Groups and Edit profile", async () => {
    const owner = { ...me, ...ada };
    server.use(
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ ...ada, relation: "self" })),
      http.get("*/api/v1/users/me/settings", () =>
        HttpResponse.json({ theme: "system", locale: "en" }),
      ),
      http.get("*/api/v1/users/me/rsvps", () =>
        HttpResponse.json({ items: [], next_cursor: null }),
      ),
      http.get("*/api/v1/activities", () => HttpResponse.json({ items: [], next_cursor: null })),
    );
    openProfile(owner);
    expect(await screen.findByText("No upcoming groups.")).toBeVisible();
    expect(screen.getByRole("tab", { name: "Groups" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeVisible();
  });

  it("ends a 20-week heatmap on the Malaysian calendar day, including days with no attendance", () => {
    const days = attendanceDays(
      [{ date: "2026-12-21", count: 2 }],
      new Date("2026-12-20T16:15:00Z"),
    );
    expect(days).toHaveLength(140);
    expect(days.at(-2)).toEqual({ day: "2026-12-20", count: 0 });
    expect(days.at(-1)).toEqual({ day: "2026-12-21", count: 2 });
  });
});
