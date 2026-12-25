import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { useState } from "react";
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

/** `answer` is read on every request, so a test can change it. */
function backend(answer: { warning: string | null; status?: number }) {
  const asked: string[] = [];
  server.use(
    http.get("*/api/v1/activities/:id/risk", ({ params }) => {
      asked.push(String(params.id));
      return answer.status
        ? HttpResponse.json({ error: { code: "NOT_FOUND" } }, { status: answer.status })
        : HttpResponse.json({ warning: answer.warning });
    }),
  );
  return asked;
}

const show = (item: Activity) =>
  renderWithProviders(<ShortfallNotice account="host" activity={item} />);

/** An open page whose activity changes: each press shows the next one. */
function Changing({ steps }: { steps: Activity[] }) {
  const [at, setAt] = useState(0);
  return (
    <>
      <button onClick={() => setAt(at + 1)}>Next</button>
      <ShortfallNotice account="host" activity={steps[at] as Activity} />
    </>
  );
}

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

  it("asks again when somebody joins or the minimum changes, and keeps its place meanwhile", async () => {
    const answer = { warning: "may_fall_short" as string | null };
    const asked = backend(answer);
    const joined = activity({ confirmed_count: 9 });
    const lowered = activity({ confirmed_count: 9, min_players: 5, version: 4 });
    renderWithProviders(<Changing steps={[activity(), joined, lowered]} />);
    const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText(TITLE);
    answer.warning = null;
    next();
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
    answer.warning = "may_fall_short";
    next();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    expect(asked).toHaveLength(3);
  });
});
