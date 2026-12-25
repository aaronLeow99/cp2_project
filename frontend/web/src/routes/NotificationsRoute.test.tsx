import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { NotificationsRoute } from "./NotificationsRoute";

const CSRF = "test-csrf-token";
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

type Row = {
  id: string;
  kind: string;
  created_at: string;
  read_at: string | null;
  activity: { id: string; public_slug: string; title: string; starts_at: string; status: string };
  offer: { rsvp_id: string; version: number; expires_at: string } | null;
};

function row(id: string, kind: string, title: string, over: Partial<Row> = {}): Row {
  return {
    id,
    kind,
    created_at: "2026-12-11T03:00:00Z",
    read_at: null,
    activity: {
      id: `activity-${id}`,
      public_slug: `slug-${id}`,
      title,
      starts_at: "2026-12-20T10:00:00Z",
      status: "published",
    },
    offer: null,
    ...over,
  };
}

function backend(rows: Row[]) {
  const calls = {
    opened: [] as string[],
    readAll: 0,
    accepts: [] as unknown[],
    csrf: [] as string[],
  };
  server.use(
    http.get("*/api/v1/notifications", () =>
      HttpResponse.json({
        items: rows,
        next_cursor: null,
        unread_count: rows.filter((item) => item.read_at === null).length,
      }),
    ),
    http.post("*/api/v1/notifications/read-all", ({ request }) => {
      calls.readAll += 1;
      calls.csrf.push(request.headers.get("X-CSRF-Token") ?? "");
      for (const item of rows) item.read_at ??= "2026-12-12T00:00:00Z";
      return HttpResponse.json({ unread_count: 0 });
    }),
    http.post("*/api/v1/notifications/:id/opened", ({ params, request }) => {
      calls.opened.push(String(params.id));
      calls.csrf.push(request.headers.get("X-CSRF-Token") ?? "");
      return new HttpResponse(null, { status: 204 });
    }),
    http.post("*/api/v1/rsvps/:id/accept", async ({ params, request }) => {
      calls.accepts.push({ id: params.id, body: await request.json() });
      for (const item of rows) item.offer = null;
      return HttpResponse.json({
        id: params.id,
        activity_id: "activity-1",
        status: "confirmed",
        version: 3,
        queued_at: "2026-12-01T00:00:00Z",
        offer_expires_at: null,
      });
    }),
  );
  return calls;
}

function renderPage(url = "/notifications") {
  const router = createMemoryRouter(
    [
      { path: "/notifications", element: <NotificationsRoute /> },
      { path: "/a/:slug", element: <p>activity page</p> },
    ],
    { initialEntries: [url] },
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, profile);
  return { ...renderWithProviders(<RouterProvider router={router} />, client), router };
}

describe("NotificationsRoute", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    initI18n("en");
  });

  it("writes each row from its kind, marks unread rows, and has a line for a kind it does not know", async () => {
    backend([
      row("1", "rsvp_offer", "Sunday hike"),
      row("2", "t2_standard", "Doubles night", { read_at: "2026-12-11T04:00:00Z" }),
      row("3", "something_new", "Futsal", { read_at: "2026-12-11T04:00:00Z" }),
    ]);
    renderPage();
    expect(await screen.findByText("1 unread")).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("A spot opened up for you in Sunday hike. Unread");
    expect(links[0]).toHaveAttribute("href", "/a/slug-1?offer=1");
    expect(links[1]).toHaveTextContent("Doubles night starts in about 2 hours.");
    expect(links[1]).not.toHaveTextContent("Unread");
    expect(links[1]).toHaveAttribute("href", "/a/slug-2");
    expect(links[2]).toHaveTextContent("An update about Futsal.");
    // Malaysia time, whatever the machine's zone: 10:00 UTC is 18:00.
    expect(links[0]).toHaveTextContent("Starts 20 Dec 2026, 18:00");
  });

  it.each([
    [
      "en",
      "Futsal has ended. Please confirm who came. You can do this until 24 hours after the end.",
      "Last call: confirm who came to Futsal. This closes 24 hours after the end.",
      "20 Dec 2026, 18:00",
    ],
    [
      "zh-CN",
      "「Futsal」结束了，请在结束后 24 小时内确认谁到场。",
      "最后提醒：「Futsal」还有人没确认，结束满 24 小时后就不能再确认。",
      "2026-12-20 下午 6:00",
    ],
    [
      "ms",
      "Futsal telah tamat. Sila sahkan siapa yang hadir. Anda boleh berbuat demikian sehingga 24 jam selepas tamat.",
      "Peringatan terakhir: sahkan siapa yang hadir ke Futsal. Ini ditutup 24 jam selepas tamat.",
      "20 Dis 2026, 18.00",
    ],
  ] as const)(
    "asks the host in %s to confirm who came, and links to the attendance",
    async (locale, reminder, lastCall, when) => {
      initI18n(locale);
      backend([
        row("1", "verify_reminder", "Futsal", { read_at: "2026-12-21T04:00:00Z" }),
        row("2", "verify_last_call", "Futsal", { read_at: "2026-12-21T04:00:00Z" }),
      ]);
      renderPage();
      for (const text of [reminder, lastCall]) {
        const link = (await screen.findByText(text)).closest("a") as HTMLElement;
        // The activity is over: its date alone, without "Starts".
        expect(within(link).getByText(when)).toBeInTheDocument();
      }
      expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
        "/a/slug-1/manage?tab=attendance",
        "/a/slug-2/manage?tab=attendance",
      ]);
    },
  );

  it("opens a row: marks it read with the CSRF header and goes to the activity", async () => {
    const user = userEvent.setup();
    const calls = backend([row("1", "rsvp_confirmed", "Doubles night")]);
    const { router } = renderPage();
    await user.click(await screen.findByRole("link", { name: /You're in for Doubles night/ }));
    await waitFor(() => expect(calls.opened).toEqual(["1"]));
    expect(calls.csrf).toEqual([CSRF]);
    expect(router.state.location.pathname).toBe("/a/slug-1");
  });

  it("does not mark a row that is already read", async () => {
    const user = userEvent.setup();
    const calls = backend([
      row("1", "rsvp_confirmed", "Doubles night", { read_at: "2026-12-11T04:00:00Z" }),
    ]);
    renderPage();
    await user.click(await screen.findByRole("link", { name: /You're in for Doubles night/ }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.opened).toEqual([]);
  });

  it("filters to unread in the URL, and marks everything read", async () => {
    const user = userEvent.setup();
    const calls = backend([
      row("1", "rsvp_offer", "Sunday hike"),
      row("2", "rsvp_confirmed", "Doubles night", { read_at: "2026-12-11T04:00:00Z" }),
    ]);
    const { router } = renderPage();
    await screen.findByText("1 unread");
    await user.click(screen.getByRole("tab", { name: "Unread" }));
    expect(router.state.location.search).toBe("?tab=unread");
    expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(calls.readAll).toBe(1);
    expect(calls.csrf).toEqual([CSRF]);
    expect(screen.getByRole("heading", { name: "No unread notifications" })).toBeInTheDocument();
  });

  it("opens on the Unread tab from the URL", async () => {
    backend([
      row("1", "rsvp_offer", "Sunday hike"),
      row("2", "rsvp_confirmed", "Doubles night", { read_at: "2026-12-11T04:00:00Z" }),
    ]);
    renderPage("/notifications?tab=unread");
    expect(await screen.findByRole("tab", { name: "Unread" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await waitFor(() =>
      expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")).toHaveLength(1),
    );
  });

  it("accepts an open offer from its row, and says when an offer is no longer open", async () => {
    const user = userEvent.setup();
    const calls = backend([
      row("1", "rsvp_offer", "Sunday hike", {
        offer: { rsvp_id: "rsvp-1", version: 2, expires_at: "2099-12-20T09:00:00Z" },
      }),
      row("2", "rsvp_offer", "Board games", { read_at: "2026-12-11T04:00:00Z" }),
    ]);
    renderPage();
    const [open, ended] = await screen.findAllByRole("listitem");
    expect(open).toHaveTextContent("Held for you until 20 Dec 2099, 17:00");
    expect(ended).toHaveTextContent("This offer is no longer open.");
    expect(within(ended as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    await user.click(within(open as HTMLElement).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(calls.accepts).toEqual([{ id: "rsvp-1", body: { version: 2 } }]));
    expect(
      await within(open as HTMLElement).findByText("You're in. See you there."),
    ).toBeInTheDocument();
  });

  it("shows the empty state with a way to find an activity", async () => {
    backend([]);
    renderPage();
    expect(await screen.findByRole("heading", { name: "Nothing here yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find an activity" })).toHaveAttribute(
      "href",
      "/explore",
    );
    expect(screen.getByRole("button", { name: "Mark all as read" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("reads in Chinese and Malay", async () => {
    initI18n("zh-CN");
    backend([row("1", "activity_cancelled", "羽毛球")]);
    const chinese = renderPage();
    expect(await screen.findByText("「羽毛球」已取消。")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "未读" })).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend([row("1", "activity_cancelled", "Futsal")]);
    renderPage();
    expect(await screen.findByText("Futsal telah dibatalkan.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tandakan semua sebagai dibaca" }),
    ).toBeInTheDocument();
  });
});
