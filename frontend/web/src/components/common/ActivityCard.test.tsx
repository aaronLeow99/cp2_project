import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Schemas } from "../../lib/api";
import { initI18n } from "../../lib/i18n";
import { ActivityCard } from "./ActivityCard";
import { COVER_CLASSES, categoryIcon } from "./category-visual";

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
  afterEach(() => {
    initI18n("en");
  });

  it("always shows the category icon and name on the cover, with price, seats and time", () => {
    const link = renderCard(activity());
    expect(link).toHaveAttribute("href", "/a/Ab3dE5gH7j");
    const card = within(link);
    expect(card.getByText("Sports")).toBeInTheDocument();
    expect(link.querySelector("svg[data-icon='trophy']")).not.toBeNull();
    expect(card.getByText("RM 12")).toBeInTheDocument();
    expect(card.getByText("6/8 joined")).toBeInTheDocument();
    expect(card.getByText("20:00")).toBeInTheDocument();
    expect(card.getByRole("heading", { name: "Doubles night, intermediate" })).toBeInTheDocument();
    expect(card.getByText("Sat, 12 Dec")).toBeInTheDocument();
    expect(link).toHaveAccessibleName(
      "Sports RM 12 6/8 joined 20:00 Doubles night, intermediate Sat, 12 Dec All levels",
    );
  });

  it("shows the activity's level as text (the gold badge comes in U1)", () => {
    const link = renderCard({ ...activity(), level: "advanced" });
    expect(within(link).getByText("Advanced")).toBeInTheDocument();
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
    expect(card).toHaveTextContent(/Sat, 12 Dec.*Petaling Jaya/);
    expect(card).not.toHaveTextContent(item.venue.name);
    expect(card).not.toHaveTextContent(item.venue.address);
  });

  it("shows FREE, and Full with the waitlist count when every seat is taken", () => {
    renderCard(activity({ fee_minor_units: 0, confirmed_count: 8, waitlist_count: 2 }));
    expect(screen.getByText("FREE")).toBeInTheDocument();
    expect(screen.getByText("Full · Waitlist 2")).toBeInTheDocument();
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

  it("falls back to a neutral icon for unknown keys, on the one slate cover", () => {
    expect(categoryIcon("unknown")).toBe(categoryIcon(undefined));
    expect(COVER_CLASSES).toBe("bg-cover-slate text-cover-slate-fg");
    const link = renderCard(activity());
    expect(link.querySelector(".bg-cover-slate")).not.toBeNull();
  });
});
