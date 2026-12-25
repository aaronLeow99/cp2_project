import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { expect, it } from "vitest";
import { createQueryClient } from "../app/providers";
import { sessionKeys } from "../features/auth/api";
import { renderWithProviders } from "../test/render";
import { server } from "../test/server";
import { HistoryRoute } from "./HistoryRoute";

const joined = (title: string, outcome: string) => ({
  activity_id: title,
  public_slug: title.replace(" ", ""),
  title,
  starts_at: "2026-11-30T10:00:00Z",
  ends_at: "2026-11-30T12:00:00Z",
  category_id: "sports",
  area_name: "Cheras",
  status: "completed",
  outcome,
});

it("changes the filter without asking the server or taking the list away", async () => {
  const user = userEvent.setup();
  let asked = 0;
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: [] })),
    http.get("*/api/v1/users/ada/history", () => {
      asked += 1;
      return HttpResponse.json({
        items: [joined("Night training", "attended"), joined("Board games", "removed")],
        next_cursor: null,
      });
    }),
  );
  const client = createQueryClient();
  client.setQueryData(sessionKeys.session, { id: "me", username: "ada" });
  const router = createMemoryRouter([{ path: "/history", element: <HistoryRoute /> }], {
    initialEntries: ["/history"],
  });
  renderWithProviders(<RouterProvider router={router} />, client);
  const kept = await screen.findByRole("link", { name: "Night training" });
  expect(screen.getByRole("link", { name: "Board games" })).toBeInTheDocument();

  const filter = screen.getByRole("combobox");
  await user.selectOptions(filter, "attended");
  expect(router.state.location.search).toBe("?outcome=attended");
  // The same row, not a new one after a wait.
  expect(screen.getByRole("link", { name: "Night training" })).toBe(kept);
  expect(screen.queryByRole("link", { name: "Board games" })).not.toBeInTheDocument();

  await user.selectOptions(filter, "all");
  expect(screen.getByRole("link", { name: "Night training" })).toBe(kept);
  expect(screen.getByRole("link", { name: "Board games" })).toBeInTheDocument();
  expect(asked).toBe(1);
});
