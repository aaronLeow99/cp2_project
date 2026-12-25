import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { Activity } from "../../activities/api";
import type { ChatSummary } from "../api";
import { ChatList } from "./ChatList";
import { InfoPanel } from "./InfoPanel";

/**
 * The chat after somebody deleted their account (ADR 0028). The room itself, with its header and its
 * messages, is in e2e/chat.spec.ts: the list of messages needs a real layout.
 */
describe.each([
  ["en", "Deleted user", "Hosted by Deleted user"],
  ["zh-CN", "已注销用户", "发起人 已注销用户"],
  ["ms", "Pengguna dipadam", "Dianjurkan oleh Pengguna dipadam"],
] as const)("a deleted person in chat, %s", (locale, name, host) => {
  afterEach(() => initI18n("en"));

  it("is the sender of the last message in the list", async () => {
    initI18n(locale);
    const chat: ChatSummary = {
      activity_id: "act-1",
      public_slug: "Chat1abcde",
      title: "Doubles night",
      last_message: {
        id: "m1",
        activity_id: "act-1",
        kind: "text",
        body: "See you there",
        client_message_id: null,
        created_at: "2026-12-10T02:00:00Z",
        sender_id: null,
        sender_name: null,
        sender_is_organiser: false,
        params: null,
        poll: null,
      } as unknown as ChatSummary["last_message"],
      unread_count: 0,
      last_read_message_id: null,
      joined_at: "2026-12-01T00:00:00Z",
      muted_until: null,
      read_only: false,
    };
    server.use(
      http.get("*/api/v1/users/me", () =>
        HttpResponse.json({ id: "viewer", email: "ada@example.com", display_name: "Ada" }),
      ),
      http.get("*/api/v1/chats", () => HttpResponse.json({ items: [chat], next_cursor: null })),
    );
    renderWithProviders(
      <MemoryRouter>
        <ChatList activeSlug={undefined} />
      </MemoryRouter>,
    );
    expect(await screen.findByText(`${name}: See you there`)).toBeVisible();
  });

  it("is the host in the group details, without a link to a profile", () => {
    initI18n(locale);
    const activity = {
      id: "act-1",
      public_slug: "Chat1abcde",
      title: "Doubles night",
      status: "completed",
      organiser_name: "Deleted user",
      organiser_deleted: true,
      starts_at: "2026-12-10T10:00:00Z",
      ends_at: "2026-12-10T12:00:00Z",
      visibility: "public",
      venue: { name: "Hall", address: null },
      viewer: { role: "member", actions: [], join_blocked: null, rsvp: null },
    } as unknown as Activity;
    const { container } = renderWithProviders(
      <MemoryRouter>
        <InfoPanel activity={activity} mutedUntil={null} onLeft={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByText(host)).toBeVisible();
    expect(container.querySelector('a[href^="/u/"]')).toBeNull();
  });
});
