import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import type { Activity } from "../../activities/api";
import { InfoPanel } from "./InfoPanel";

const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

function show(over: Partial<Activity> = {}) {
  const activity = {
    id: "act-1",
    public_slug: "Chat1abcde",
    title: "Doubles night",
    status: "published",
    visibility: "public",
    organiser_name: "Mei Ling",
    starts_at: inHours(24),
    ends_at: inHours(26),
    venue: { name: "Hall", address: null },
    viewer: { role: "member", actions: [], join_blocked: null, rsvp: null },
    ...over,
  } as unknown as Activity;
  renderWithProviders(
    <MemoryRouter>
      <InfoPanel activity={activity} mutedUntil={null} onLeft={() => {}} />
    </MemoryRouter>,
  );
}

describe("the link in the group details", () => {
  it("is copied at once, without a dialog", async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    show();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(write).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/share/activity/Chat1abcde`,
    );
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each<[string, Partial<Activity>]>([
    ["invite-only", { visibility: "invite_only" }],
    ["cancelled", { status: "cancelled" }],
    ["past", { starts_at: inHours(-3), ends_at: inHours(-1) }],
  ])("is not offered for an activity that is %s", (_, over) => {
    show(over);
    expect(screen.getByRole("button", { name: "Mute" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  });
});
