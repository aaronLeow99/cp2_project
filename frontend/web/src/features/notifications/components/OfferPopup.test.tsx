import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import { OfferPopup } from "./OfferPopup";

vi.mock("../../realtime/socket", () => ({ subscribeRealtime: () => () => undefined }));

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

function rsvp(over: Record<string, unknown> = {}) {
  return {
    id: "rsvp-1",
    activity_id: "activity-1",
    status: "offered",
    version: 2,
    queued_at: "2026-12-01T00:00:00Z",
    offer_expires_at: "2099-12-20T09:00:00Z",
    activity_title: "Sunday hike",
    activity_starts_at: "2026-12-20T10:00:00Z",
    ...over,
  };
}

function backend(items: Record<string, unknown>[]) {
  const calls = { queries: [] as string[], accepts: [] as unknown[] };
  let current = items;
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
    http.get("*/api/v1/activities/:reference", ({ params }) =>
      HttpResponse.json({
        id: params.reference === "other" ? "activity-2" : "activity-1",
      }),
    ),
    http.get("*/api/v1/users/me/rsvps", ({ request }) => {
      calls.queries.push(new URL(request.url).search);
      return HttpResponse.json({ items: current, next_cursor: null });
    }),
    http.post("*/api/v1/rsvps/:id/accept", async ({ params, request }) => {
      calls.accepts.push({ id: params.id, body: await request.json() });
      current = current.map((item) => ({ ...item, status: "confirmed" }));
      return HttpResponse.json({ ...rsvp({ status: "confirmed", version: 3 }) });
    }),
  );
  return calls;
}

function renderPopup(url = "/") {
  const router = createMemoryRouter(
    [
      { path: "/", element: <OfferPopup /> },
      { path: "/a/:slug", element: <OfferPopup /> },
    ],
    { initialEntries: [url] },
  );
  return renderWithProviders(<RouterProvider router={router} />);
}

describe("OfferPopup", () => {
  beforeEach(() => {
    document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    sessionStorage.clear();
    initI18n("en");
  });

  it("shows an open offer with its deadline in Malaysia time", async () => {
    const calls = backend([rsvp()]);
    renderPopup();
    const dialog = await screen.findByRole("dialog", { name: "A spot is waiting for you" });
    expect(dialog).toHaveTextContent("Sunday hike");
    expect(dialog).toHaveTextContent("Held for you until 20 Dec 2099, 17:00");
    expect(within(dialog).getByRole("link", { name: "View activity" })).toHaveAttribute(
      "href",
      "/a/activity-1",
    );
    expect(calls.queries).toEqual(["?upcoming=true&limit=100"]);
  });

  it("shows nothing for places, waitlist spots and offers past their deadline", async () => {
    const calls = backend([
      rsvp({ id: "a", status: "confirmed", offer_expires_at: null }),
      rsvp({ id: "b", status: "waitlisted", offer_expires_at: null }),
      rsvp({ id: "c", offer_expires_at: "2020-01-01T00:00:00Z" }),
    ]);
    renderPopup();
    await waitFor(() => expect(calls.queries).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays closed for this tab once closed, and a new offer opens it again", async () => {
    const user = userEvent.setup();
    backend([rsvp()]);
    const first = renderPopup();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(JSON.parse(sessionStorage.getItem("gatherx.offer-popup.closed") ?? "[]")).toEqual([
      "rsvp-1:2",
    ]);
    first.unmount();

    // The same offer, mounted again (a new page in the same tab): still closed.
    const calls = backend([rsvp()]);
    const second = renderPopup();
    await waitFor(() => expect(calls.queries).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    second.unmount();

    // A new offer is a new version of the RSVP.
    backend([rsvp({ version: 4 })]);
    renderPopup();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it.each([
    ["/a/SundayHike", "SundayHike"],
    ["/a/SundayHike?offer=1", "SundayHike"],
    ["/a/activity-1", "activity-1"],
  ])("suppresses the current activity offer on %s", async (path, reference) => {
    backend([rsvp()]);
    const { client } = renderPopup(path);
    await waitFor(() =>
      expect(client.getQueryData(["private", profile.id, "activity", reference])).toEqual({
        id: "activity-1",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("gatherx.offer-popup.closed")).toBeNull();
  });

  it("shows the offer on another activity even with the offer query", async () => {
    backend([rsvp()]);
    renderPopup("/a/other?offer=1");
    expect(await screen.findByRole("dialog")).toHaveTextContent("Sunday hike");
  });

  it("only shows other offers while the current activity page is open", async () => {
    backend([rsvp(), rsvp({ id: "rsvp-2", activity_id: "activity-2", activity_title: "Futsal" })]);
    renderPopup("/a/SundayHike");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Futsal");
    expect(dialog).not.toHaveTextContent("Sunday hike");
  });

  it("accepts with the RSVP's version and closes once the offer is taken", async () => {
    const user = userEvent.setup();
    const calls = backend([rsvp()]);
    renderPopup();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(calls.accepts).toEqual([{ id: "rsvp-1", body: { version: 2 } }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("You're in. See you there.")).toBeInTheDocument();
  });

  /**
   * An accept whose first answer is lost (status 0), then the answers in turn. The upcoming list
   * keeps the offer open; `own` is what `GET /users/me/rsvps?activity_id=` answers afterwards.
   */
  function retryBackend(answers: { status: number; body?: unknown }[], own: Response | unknown) {
    const keys: (string | null)[] = [];
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json(profile)),
      http.get("*/api/v1/users/me/rsvps", ({ request }) => {
        if (!new URL(request.url).searchParams.has("activity_id"))
          return HttpResponse.json({ items: [rsvp()], next_cursor: null });
        return own instanceof Response
          ? own
          : HttpResponse.json({ items: [own], next_cursor: null });
      }),
      http.post("*/api/v1/rsvps/:id/accept", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        const answer = answers[Math.min(keys.length - 1, answers.length - 1)];
        if (answer.status === 0) return HttpResponse.error();
        return HttpResponse.json(answer.body as object, { status: answer.status });
      }),
    );
    return keys;
  }
  const replayed = { status: 200, body: rsvp({ status: "confirmed", version: 3 }) };

  async function acceptTwice() {
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Accept" }),
    );
  }

  it("a retried accept that left the viewer on the waitlist says so, not accepted", async () => {
    const keys = retryBackend(
      [{ status: 0 }, replayed],
      rsvp({ status: "waitlisted", offer_expires_at: null }),
    );
    renderPopup();
    await acceptTwice();
    expect(await screen.findByText("You're still on the waitlist.")).toBeInTheDocument();
    expect(screen.queryByText("You're in. See you there.")).not.toBeInTheDocument();
    expect(keys).toEqual([keys[0], keys[0]]);
  });

  it("sends a viewer whose retried accept met another body to the activity page", async () => {
    retryBackend(
      [
        { status: 0 },
        { status: 422, body: { error: { code: "VALIDATION_FAILED", message: "x" } } },
      ],
      rsvp(),
    );
    renderPopup();
    await acceptTwice();
    expect(
      await screen.findByText(
        "Your earlier try may have gone through. Open the activity page to check your place before trying again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/on this page/)).not.toBeInTheDocument();
  });

  it("sends a viewer whose retried accept cannot be checked to the activity page", async () => {
    retryBackend(
      [{ status: 0 }, replayed],
      HttpResponse.json({ error: { code: "UNAVAILABLE" } }, { status: 503 }),
    );
    renderPopup();
    await acceptTwice();
    expect(
      await screen.findByText(
        "Your request went through, but your place could not be checked. Open the activity page to check it before trying again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/this page/)).not.toBeInTheDocument();
  });

  it("names several offers and reads in Chinese and Malay", async () => {
    initI18n("zh-CN");
    backend([rsvp(), rsvp({ id: "rsvp-2", activity_title: "Futsal" })]);
    const chinese = renderPopup();
    expect(await screen.findByRole("dialog", { name: "有名额在等你" })).toBeInTheDocument();
    chinese.unmount();

    initI18n("ms");
    backend([rsvp()]);
    renderPopup();
    expect(
      await screen.findByRole("dialog", { name: "Ada satu tempat menunggu anda" }),
    ).toBeInTheDocument();
  });
});
