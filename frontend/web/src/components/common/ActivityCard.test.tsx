import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Schemas } from "../../lib/api";
import { initI18n } from "../../lib/i18n";
import { ActivityCard } from "./ActivityCard";
import { categoryIcon } from "./category-visual";

const category: Schemas["CategoryView"] = {
  id: "fixture-10",
  code: "sports",
  name: "sports",
  icon: "trophy",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: 20,
};

function activity(overrides: Partial<Schemas["ActivityView"]> = {}): Schemas["ActivityView"] {
  return {
    id: "fixture-100",
    public_slug: "Ab3dE5gH7j",
    organiser_id: "fixture-1",
    organiser_name: "Mei Ling",
    organiser_hidden: false,
    visibility: "public",
    payment_note: null,
    viewer: null,
    asks_level: true,
    category_id: category.id,
    title: "Doubles night, intermediate",
    description: "",
    // Saturday 12 Dec 2026, 20:00 in Kuala Lumpur.
    starts_at: "2026-12-12T12:00:00Z",
    ends_at: "2026-12-12T14:00:00Z",
    min_players: 4,
    max_players: 8,
    waitlist_capacity: 4,
    fee_minor_units: 1200,
    currency: "MYR",
    level: "all_levels",
    status: "published",
    version: 1,
    cancelled_at: null,
    confirmed_count: 6,
    waitlist_count: 0,
    venue: {
      id: "fixture-200",
      name: "Petaling Jaya sports hall",
      area_id: "fixture-300",
      address: null,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
    ...overrides,
  };
}

function renderCard(item: Schemas["ActivityView"], onOpen?: () => void) {
  render(
    <MemoryRouter>
      <ActivityCard activity={item} category={category} onOpen={onOpen} />
    </MemoryRouter>,
  );
  return screen.getByRole("link");
}

describe("ActivityCard", () => {
  // Loaded on demand: compiled here first, so a full parallel run does not spend findBy's 1 s on it.
  beforeAll(() => import("./ActivityPlaceholder"));

  afterEach(() => {
    initI18n("en");
  });

  it("shows the category, date, title, area, price, level and seats, in that order", () => {
    const link = renderCard(activity());
    expect(link).toHaveAttribute("href", "/a/Ab3dE5gH7j");
    const card = within(link);
    expect(card.getByText("Sports")).toBeInTheDocument();
    expect(link.querySelector("svg[data-icon='trophy']")).not.toBeNull();
    expect(card.getByText("RM 12")).toBeInTheDocument();
    expect(card.getByText("6/8 joined")).toBeInTheDocument();
    expect(card.getByText("Sat, 12 Dec · 20:00")).toBeInTheDocument();
    expect(card.getByRole("heading", { name: "Doubles night, intermediate" })).toBeInTheDocument();
    expect(link).toHaveAccessibleName(
      "Sports Sat, 12 Dec · 20:00 Doubles night, intermediate RM 12 All levels 6/8 joined",
    );
  });

  it("shows the level as a gold badge with its name, and sets the same gold on the card", () => {
    const link = renderCard({ ...activity(), level: "advanced" });
    expect(within(link).getByText("Advanced")).toHaveClass("bg-level-advanced");
    expect(link.querySelector('[class*="--level:var(--level-advanced)"]')).not.toBeNull();
  });

  it("draws the same placeholder for the same activity and another one for another", async () => {
    const drawing = async (id: string) => {
      const view = render(
        <MemoryRouter>
          <ActivityCard activity={activity({ id })} category={category} />
        </MemoryRouter>,
      );
      // The drawings are loaded on demand (card-stars.ts).
      const paths = () => [...view.container.querySelectorAll("[data-placeholder] path")];
      await waitFor(() => expect(paths()).not.toHaveLength(0));
      const stars = paths().map((path) => path.getAttribute("d"));
      view.unmount();
      return stars.join();
    };
    const first = await drawing("fixture-100");
    expect(first).toMatch(/^M/);
    expect(await drawing("fixture-100")).toBe(first);
    expect(await drawing("fixture-101")).not.toBe(first);
  });

  describe("with a photo from the host", () => {
    const card = (cover_url: string) => (
      <MemoryRouter>
        <ActivityCard activity={activity({ cover_url })} category={category} />
      </MemoryRouter>
    );
    const image = () => document.querySelector("img");

    it("shows it in the place of the drawing, above the gold line, and names nothing new", () => {
      render(card("/media/cover/court.webp"));
      expect(image()).toHaveAttribute("src", "/media/cover/court.webp");
      expect(image()).toHaveAttribute("alt", "");
      expect(image()?.parentElement).toHaveClass("aspect-video", "border-(--level)");
      expect(document.querySelector("[data-placeholder]")).toBeNull();
      expect(screen.getByRole("link")).toHaveAccessibleName(
        "Sports Sat, 12 Dec · 20:00 Doubles night, intermediate RM 12 All levels 6/8 joined",
      );
      // It fades in once it is there.
      expect(image()).not.toHaveAttribute("data-photo");
      fireEvent.load(image()!);
      expect(image()).toHaveAttribute("data-photo");
    });

    it("shows the drawing when it cannot be loaded, and tries the next photo", async () => {
      const { rerender } = render(card("/media/cover/removed.webp"));
      fireEvent.error(image()!);
      expect(image()).toBeNull();
      await waitFor(() =>
        expect(document.querySelector("[data-placeholder] path")).toBeInTheDocument(),
      );
      rerender(card("/media/cover/next.webp"));
      expect(image()).toHaveAttribute("src", "/media/cover/next.webp");
      expect(document.querySelector("[data-placeholder]")).toBeNull();
    });
  });

  it.each([
    ["hosting", "Hosting"],
    ["member", "Joined"],
  ] as const)("says beside the category, never on the picture, that it is %s", (tag, label) => {
    render(
      <MemoryRouter>
        <ActivityCard activity={activity()} category={category} tag={tag} />
      </MemoryRouter>,
    );
    const card = screen.getByRole("link");
    expect(card).toHaveAccessibleName(new RegExp(`^Sports ${label} Sat, 12 Dec`));
    // The category icon has another place on every picture, so nothing may lie on it.
    expect(card.querySelector(".aspect-video")).not.toHaveTextContent(label);
  });

  it("shows the supplied area without the venue name or address", () => {
    const item = activity();
    item.venue.address = "17 Private Lane";
    render(
      <MemoryRouter>
        <ActivityCard activity={item} category={category} areaName="Petaling Jaya" />
      </MemoryRouter>,
    );
    const card = screen.getByRole("link");
    expect(card).toHaveTextContent("Petaling Jaya · RM 12");
    expect(card).not.toHaveTextContent(item.venue.name);
    expect(card).not.toHaveTextContent(item.venue.address);
  });

  it("shows Free, and Full with the waitlist count in the text colour when every seat is taken", () => {
    renderCard(activity({ fee_minor_units: 0, confirmed_count: 8, waitlist_count: 2 }));
    expect(screen.getByText("Free")).toBeInTheDocument();
    // Not a fault: never the danger colour (ui-spec 7.2).
    const full = screen.getByText("Full · Waitlist 2");
    expect(full).toHaveClass("text-text");
    expect(full).not.toHaveClass("text-danger");
  });

  it("translates the card text", () => {
    initI18n("zh-CN");
    renderCard(activity({ confirmed_count: 8, waitlist_count: 3 }));
    expect(screen.getByText("体育运动")).toBeInTheDocument();
    expect(screen.getByText("已满 · 候补 3")).toBeInTheDocument();
  });

  it("calls onOpen when the card is activated by mouse or keyboard", async () => {
    const onOpen = vi.fn();
    const link = renderCard(activity(), onOpen);
    const user = userEvent.setup();
    await user.click(link);
    link.focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("falls back to a neutral icon for unknown keys", () => {
    expect(categoryIcon("unknown")).toBe(categoryIcon(undefined));
  });
});
