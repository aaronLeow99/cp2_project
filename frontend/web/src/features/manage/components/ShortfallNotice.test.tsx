import { act, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { Activity } from "../../activities/api";
import { ShortfallNotice } from "./ShortfallNotice";

const START = Date.parse("2026-12-18T12:00:00Z");
const HOUR = 3_600_000;
const TITLE = "You may be short of people on the day.";

const activity = (over: Partial<Activity> = {}) =>
  ({
    id: "act-1",
    status: "published",
    version: 3,
    confirmed_count: 8,
    min_players: 6,
    max_players: 10,
    starts_at: new Date(START).toISOString(),
    ends_at: new Date(START + 2 * HOUR).toISOString(),
    ...over,
  }) as Activity;

/** `answer` is read on every request, so a test can change it. It comes after `wait`. */
function backend(answer: { warning: string | null; status?: number; wait?: Promise<void> }) {
  const asked: string[] = [];
  server.use(
    http.get("*/api/v1/activities/:id/risk", async ({ params }) => {
      asked.push(String(params.id));
      await answer.wait;
      return answer.status
        ? HttpResponse.json({ error: { code: "NOT_FOUND" } }, { status: answer.status })
        : HttpResponse.json({ warning: answer.warning });
    }),
  );
  return asked;
}

const show = (item: Activity) =>
  renderWithProviders(<ShortfallNotice account="host" activity={item} />);

/** The host comes back to the tab, which asks again. */
const comeBack = () => act(() => void window.dispatchEvent(new Event("visibilitychange")));

describe("ShortfallNotice", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(START - 2 * HOUR);
  });
  afterEach(() => {
    vi.useRealTimers();
    initI18n("en");
  });

  it.each([
    ["en", TITLE, "not about any one person"],
    ["zh-CN", "当天到场的人可能不够。", "不针对任何一个人"],
    ["ms", "Mungkin tidak cukup orang pada hari itu.", "bukan tentang mana-mana individu"],
  ] as const)(
    "test_inv13_warns the host about the whole activity in words, in %s",
    async (locale, title, about) => {
      initI18n(locale);
      const asked = backend({ warning: "may_fall_short" });
      show(activity());
      const notice = await screen.findByRole("status");
      expect(notice).toHaveTextContent(title);
      expect(notice).toHaveTextContent(about);
      // Never who, how many or how likely.
      expect(notice.textContent).not.toMatch(/[\d%]/);
      expect(asked).toEqual(["act-1"]);
    },
  );

  it.each([
    ["the server has no warning", { warning: null }],
    ["the request fails", { warning: null, status: 500 }],
    ["the server does not answer this account", { warning: null, status: 404 }],
  ])("shows nothing, and promises nothing, when %s", async (_, answer) => {
    const asked = backend(answer);
    const { container } = show(activity());
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(container).toHaveTextContent("");
  });

  it.each([
    ["more than 24 hours before the start", START - 25 * HOUR, {}],
    ["once it has started", START, {}],
    ["for a draft", START - HOUR, { status: "draft" }],
    ["for a cancelled activity", START - HOUR, { status: "cancelled" }],
  ] as const)("does not ask %s", async (_, now, over) => {
    vi.setSystemTime(now);
    const asked = backend({ warning: "may_fall_short" });
    const { container } = show(activity(over));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(asked).toEqual([]);
    expect(container).toHaveTextContent("");
  });

  it("appears when the last 24 hours begin and goes away at the start, on an open page", async () => {
    vi.setSystemTime(START - 24 * HOUR - 1_000);
    const asked = backend({ warning: "may_fall_short" });
    show(activity());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(asked).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(24 * HOUR));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it("keeps the last answer while it asks again", async () => {
    const answer: Parameters<typeof backend>[0] = { warning: "may_fall_short" };
    const asked = backend(answer);
    show(activity());
    await screen.findByText(TITLE);
    let release = () => {};
    answer.wait = new Promise((resolve) => (release = resolve));
    answer.warning = null;
    await comeBack();
    await waitFor(() => expect(asked).toHaveLength(2));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
  });

  it("takes an old warning away when asking again fails, until there is an answer", async () => {
    const answer: Parameters<typeof backend>[0] = { warning: "may_fall_short" };
    const asked = backend(answer);
    show(activity());
    await screen.findByText(TITLE);
    answer.status = 503;
    await comeBack();
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());

    // The next request does not bring the old warning back before it is answered.
    let release = () => {};
    answer.wait = new Promise((resolve) => (release = resolve));
    answer.status = undefined;
    await comeBack();
    await waitFor(() => expect(asked).toHaveLength(3));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    release();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });
});
