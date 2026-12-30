import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DatesSetInfo } from "fullcalendar";
import { http, HttpResponse } from "msw";
import { useEffect } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { CalendarRoute } from "./CalendarRoute";

// The library needs a real layout (e2e/calendar.spec.ts). Here only the period it would show.
vi.mock("../features/calendar/CalendarGrid", () => ({
  CalendarGrid: ({ date, onRange }: { date: string; onRange: (info: DatesSetInfo) => void }) => {
    useEffect(() => {
      const [year, month] = date.split("-").map(Number);
      onRange({
        start: new Date(Date.UTC(year, month - 1, 1)),
        end: new Date(Date.UTC(year, month, 1)),
        view: { title: `Month ${month}` },
      } as unknown as DatesSetInfo);
    }, [date, onRange]);
    return null;
  },
}));

const hosted = (title: string, day: string) => ({
  id: title,
  public_slug: title.replace(" ", ""),
  title,
  status: "published",
  starts_at: `${day}T10:00:00Z`,
  ends_at: `${day}T12:00:00Z`,
});

/** The activities of each month; `answer` holds back all but January. */
function open(months: Record<string, object[]>) {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  server.use(
    http.get("*/api/v1/users/me/rsvps", () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get("*/api/v1/activities", async ({ request }) => {
      const month = new URL(request.url).searchParams.get("from_at")!.slice(0, 7);
      if (month !== "2027-01") await held;
      return HttpResponse.json({ items: months[month] ?? [], next_cursor: null });
    }),
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "me", email: "ada@example.com" });
  renderWithProviders(
    <RouterProvider
      router={createMemoryRouter([{ path: "/calendar", element: <CalendarRoute /> }], {
        initialEntries: ["/calendar?view=month&date=2027-01-01"],
      })}
    />,
    client,
  );
  return { answer: () => answer() };
}

describe("another period in the calendar", () => {
  it("keeps the old list, dimmed, until the new one is here", async () => {
    const user = userEvent.setup();
    const { answer } = open({
      "2027-01": [hosted("January game", "2027-01-05")],
      "2027-02": [hosted("February game", "2027-02-05")],
    });
    expect(await screen.findByText("January game")).toBeInTheDocument();
    const list = screen.getByRole("list");
    expect(list).toHaveAttribute("aria-busy", "false");

    await user.click(screen.getByRole("button", { name: "Next period" }));
    // The grid is there at once, so the heading is the new month's.
    expect(screen.getByRole("heading", { name: "Month 2" })).toBeInTheDocument();
    expect(screen.getByText("January game")).toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "true");

    answer();
    expect(await screen.findByText("February game")).toBeInTheDocument();
    expect(screen.queryByText("January game")).not.toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "false");
  });

  it("does not say that a period is empty before it has answered", async () => {
    const user = userEvent.setup();
    const { answer } = open({ "2027-02": [hosted("February game", "2027-02-05")] });
    expect(await screen.findByText("No activities in this period.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next period" }));
    await waitFor(() =>
      expect(screen.queryByText("No activities in this period.")).not.toBeInTheDocument(),
    );
    answer();
    expect(await screen.findByText("February game")).toBeInTheDocument();
  });

  it("says in words and with an icon which activities the user hosts", async () => {
    open({ "2027-01": [hosted("January game", "2027-01-05")] });
    const row = await screen.findByRole("button", { name: /January game.*Hosting/ });
    expect(within(row).getByText(/Hosting/)).toBeInTheDocument();
    expect(row.querySelector("svg.calendar-marker-hosting")).not.toBeNull();
  });
});
