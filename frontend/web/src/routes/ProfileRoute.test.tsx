import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";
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
  home_area_name: "Kajang",
  location_name: "Petaling Jaya",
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
      http.get("*/api/v1/users/ada/history", () =>
        denied ? new HttpResponse(null, { status: 404 }) : HttpResponse.json(ok("Doubles")),
      ),
      http.get("*/api/v1/users/unknown", () => new HttpResponse(null, { status: 404 })),
      http.get("*/api/v1/users/me/settings", () =>
        HttpResponse.json({ theme: "system", locale: "en" }),
      ),
      http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    );
    const { client, router } = openProfile(me, "/u/ada?tab=groups");
    expect(await screen.findByRole("link", { name: /Doubles/ })).toBeVisible();
    expect(screen.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Groups" })).not.toBeInTheDocument();
    denied = true;
    await act(() => client.invalidateQueries({ queryKey: profileKeys(me.id, "ada").history }));
    expect(await screen.findByRole("heading", { name: "User not found" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Doubles/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ada Lovelace" })).not.toBeInTheDocument();
    await act(() => router.navigate("/u/unknown"));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "User not found" })).toBeVisible(),
    );
  });

  it("shows the chosen location in the header, not the home area", async () => {
    server.use(
      http.get("*/api/v1/users/me", () => new HttpResponse(null, { status: 401 })),
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ ...ada, relation: "anonymous" })),
      http.get("*/api/v1/users/grace", () =>
        HttpResponse.json({
          ...ada,
          username: "grace",
          display_name: "Grace",
          location_name: null,
          relation: "anonymous",
        }),
      ),
    );
    const { router } = openProfile();
    expect(await screen.findByText("Petaling Jaya")).toBeVisible();
    expect(screen.queryByText("Kajang")).not.toBeInTheDocument();
    await act(() => router.navigate("/u/grace"));
    expect(await screen.findByRole("heading", { name: "Grace" })).toBeVisible();
    expect(screen.queryByText("Petaling Jaya")).not.toBeInTheDocument();
    expect(screen.queryByText("Kajang")).not.toBeInTheDocument();
  });

  it("moves the address of an old username to the current one, and asks for nothing by the old name", async () => {
    const asked: string[] = [];
    const answer = ({ request }: { request: Request }) => {
      const { pathname } = new URL(request.url);
      asked.push(pathname);
      return pathname.endsWith("/history")
        ? HttpResponse.json(ok("Futsal"))
        : HttpResponse.json({ ...ada, relation: "anonymous" });
    };
    server.use(
      http.get("*/api/v1/users/me", () => new HttpResponse(null, { status: 401 })),
      http.get("*/api/v1/users/ada_old", answer),
      http.get("*/api/v1/users/ada_old/*", answer),
      http.get("*/api/v1/users/ada", answer),
      http.get("*/api/v1/users/ada/history", answer),
    );
    const { router } = openProfile(undefined, "/u/ada_old?tab=history");
    expect(await screen.findByRole("heading", { name: "Ada Lovelace" })).toBeVisible();
    expect(await screen.findByRole("link", { name: /Futsal/ })).toBeVisible();
    expect(router.state.location.pathname + router.state.location.search).toBe(
      "/u/ada?tab=history",
    );
    expect(router.state.historyAction).toBe("REPLACE");
    expect(asked.filter((path) => path.includes("ada_old"))).toEqual(["/api/v1/users/ada_old"]);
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

  const twelve = [
    "sports",
    "tabletop-games",
    "video-games",
    "outdoor-adventure",
    "fitness-wellness",
    "music-performance",
    "arts-crafts",
    "food-drink",
    "learning-workshops",
    "social-meetups",
    "volunteering",
    "culture-trips",
  ].map((code, index) => ({
    id: `cat-${code}`,
    code,
    name: code,
    icon: "trophy",
    is_pilot: false,
    is_outdoor: false,
    asks_level: false,
    sort_order: index,
  }));

  function visitor(stats: () => Response) {
    server.use(
      http.get("*/api/v1/users/ada", () => HttpResponse.json({ ...ada, relation: "anonymous" })),
      http.get("*/api/v1/users/ada/history", () => HttpResponse.json(ok("Doubles"))),
      http.get("*/api/v1/users/ada/stats", stats),
      http.get("*/api/v1/categories", () => HttpResponse.json({ items: twelve })),
    );
  }

  it("shows the charts under the header with no attendance, and an old Stats link opens the profile", async () => {
    visitor(() => HttpResponse.json({ heatmap: [], categories: [], show_up_rate: null }));
    openProfile(undefined, "/u/ada?tab=stats");
    expect(await screen.findByRole("heading", { name: "Attendance over time" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Attendance by category" })).toBeVisible();
    // Someone else's profile says so neutrally; "Your activity" is for the owner alone.
    expect(await screen.findByText("No activity to show yet.")).toBeVisible();
    expect(screen.queryByText("Your activity will show up here.")).not.toBeInTheDocument();
    expect(screen.getByText("Only attendance confirmed by the host counts.")).toBeVisible();
    // Every category is an axis and a row, at 0; the scale has five steps.
    await waitFor(() => expect(screen.getAllByRole("term")).toHaveLength(12));
    expect(screen.getAllByRole("term").at(-1)).toHaveTextContent("Culture & Trips");
    expect(screen.getAllByRole("definition").map((cell) => cell.textContent)).toEqual(
      Array(12).fill("0"),
    );
    const legend = screen.getByRole("list", { name: "Daily attendance scale" });
    expect(legend).toHaveTextContent("01234+");
    expect(screen.queryByRole("tab", { name: "Stats" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
  });

  it("counts attendance per category and drops the empty line once there is some", async () => {
    visitor(() =>
      HttpResponse.json({
        heatmap: [],
        categories: [{ category_id: "cat-tabletop-games", count: 3 }],
        show_up_rate: null,
      }),
    );
    openProfile();
    await waitFor(() => expect(screen.getAllByRole("term")).toHaveLength(12));
    const rows = screen.getAllByRole("term").map((term) => term.parentElement?.textContent);
    expect(rows.filter((row) => !row?.endsWith("0"))).toEqual(["Tabletop Games3"]);
    expect(screen.queryByText("No activity to show yet.")).not.toBeInTheDocument();
  });

  it("tells the owner with no attendance that their activity will show up here", async () => {
    visitor(() => HttpResponse.json({ heatmap: [], categories: [], show_up_rate: null }));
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
    openProfile({ ...me, ...ada });
    expect(await screen.findByText("Your activity will show up here.")).toBeVisible();
    expect(screen.queryByText("No activity to show yet.")).not.toBeInTheDocument();
  });

  it("offers Retry when the charts fail to load", async () => {
    let failed = false;
    visitor(() => {
      if (failed) return HttpResponse.json({ heatmap: [], categories: [], show_up_rate: null });
      failed = true;
      return new HttpResponse(null, { status: 500 });
    });
    openProfile();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Attendance over time" })).toBeVisible();
  });

  it("offers Retry in the radar when the categories fail, and draws the axes once they load", async () => {
    let categoryCalls = 0;
    visitor(() => HttpResponse.json({ heatmap: [], categories: [], show_up_rate: null }));
    server.use(
      http.get("*/api/v1/categories", () =>
        ++categoryCalls === 1
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ items: twelve }),
      ),
    );
    openProfile();
    const radar = await screen.findByRole("region", { name: "Attendance by category" });
    expect(await within(radar).findByRole("alert")).toHaveTextContent(
      "Could not load activity types.",
    );
    await userEvent.setup().click(within(radar).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(within(radar).getAllByRole("term")).toHaveLength(12));
    expect(within(radar).queryByRole("alert")).not.toBeInTheDocument();
    expect(categoryCalls).toBe(2);
  });
});
