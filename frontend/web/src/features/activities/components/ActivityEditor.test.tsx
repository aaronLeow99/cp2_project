import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { Category } from "../api";
import { ActivityEditor } from "./ActivityEditor";

function category(name: string, isPilot: boolean, sortOrder: number): Category {
  return {
    id: crypto.randomUUID(),
    code: name.toLowerCase().replace(" ", "-"),
    name,
    is_team_based: false,
    is_outdoor: false,
    is_pilot: isPilot,
    icon: "circle",
    cover_color_key: "slate",
    sort_order: sortOrder,
  };
}

const items = [
  category("Futsal", true, 10),
  category("Badminton", true, 20),
  category("Board games", true, 30),
  category("Mahjong", false, 40),
];

function renderEditor() {
  renderWithProviders(
    <ActivityEditor activity={null} venues={[]} onSaved={() => {}} onClose={() => {}} />,
  );
  return screen.getByRole("combobox", { name: "Category" });
}

describe("ActivityEditor categories", () => {
  it("disables the category select while categories load", async () => {
    server.use(
      http.get("*/api/v1/categories", async () => {
        await delay("infinite");
        return HttpResponse.json({ items });
      }),
    );
    const select = renderEditor();
    expect(select).toBeDisabled();
    expect(within(select).getByRole("option", { name: "Loading categories…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows an error with Retry and loads categories on retry", async () => {
    let fail = true;
    server.use(
      http.get("*/api/v1/categories", () =>
        fail
          ? HttpResponse.json(
              { error: { code: "INTERNAL", message: "Unavailable." } },
              { status: 500 },
            )
          : HttpResponse.json({ items }),
      ),
    );
    renderEditor();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load categories.");
    expect(screen.getByRole("combobox", { name: "Category" })).toBeDisabled();

    fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("option", { name: "Futsal" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Category" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lists only pilot categories from GET /categories", async () => {
    server.use(http.get("*/api/v1/categories", () => HttpResponse.json({ items })));
    renderEditor();
    expect(await screen.findByRole("option", { name: "Futsal" })).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "Category" });
    const names = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(names).toEqual(["Choose a category", "Futsal", "Badminton", "Board games"]);
  });
});
