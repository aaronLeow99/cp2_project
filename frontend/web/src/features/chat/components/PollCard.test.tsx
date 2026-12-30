import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import type { ChatMessage, ChatPoll } from "../api";
import { PollCard } from "./PollCard";

const poll: ChatPoll = {
  options: [
    { id: "a", label: "<b>Nasi lemak</b>", votes: 2 },
    { id: "b", label: "Roti canai", votes: 1 },
    { id: "c", label: "Teh tarik", votes: 0 },
  ],
  voters: 3,
  closes_at: null,
  closed: false,
  my_option_id: null,
  revision: 1,
};

function message(over: Partial<ChatPoll> = {}): ChatMessage {
  return {
    id: "m1",
    activity_id: "act",
    user_id: "u1",
    kind: "poll",
    client_message_id: "c1",
    body: "<i>Where to eat?</i>",
    system_code: null,
    system_params: null,
    created_at: "2026-12-18T10:00:00Z",
    sender_name: "Mei Ling",
    sender_is_organiser: true,
    poll: { ...poll, ...over },
  };
}

function show(
  over: Partial<ChatPoll> = {},
  props: { readOnly?: boolean; onVote?: () => Promise<void>; onExpire?: () => void } = {},
) {
  const onVote = vi.fn(props.onVote ?? (() => Promise.resolve()));
  const onExpire = props.onExpire ?? vi.fn();
  renderWithProviders(
    <PollCard
      message={message(over)}
      readOnly={props.readOnly ?? false}
      onVote={onVote}
      onExpire={onExpire}
    />,
  );
  return { onVote, onExpire };
}

afterEach(() => vi.useRealTimers());

describe("PollCard", () => {
  it("shows the question and options as text, in a radio group named by the question", () => {
    show();
    const group = screen.getByRole("radiogroup", { name: "<i>Where to eat?</i>" });
    expect(group.querySelector("i, b")).toBeNull();
    expect(screen.getByRole("radio", { name: /<b>Nasi lemak<\/b>/ })).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByText("Total votes: 3 · Votes are anonymous.")).toBeInTheDocument();
  });

  it("gives each count a unit for screen readers and hides the colour bar from them", () => {
    show();
    const option = screen.getByRole("radio", { name: /Roti canai/ }).closest("label")!;
    expect(option).toHaveTextContent("1 votes");
    const bar = option.querySelector("span[aria-hidden='true']");
    expect(bar).toHaveStyle({ transform: "scaleX(0.33)" });
  });

  it("votes for an option, and ignores a click on the one already chosen", async () => {
    const user = userEvent.setup();
    const { onVote } = show({ my_option_id: "b" });
    expect(screen.getByRole("radio", { name: /Roti canai/ })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /Roti canai/ }));
    expect(onVote).not.toHaveBeenCalled();
    await user.click(screen.getByRole("radio", { name: /Teh tarik/ }));
    expect(onVote).toHaveBeenCalledWith("m1", "c");
  });

  it("offers withdraw only when the viewer has voted", () => {
    show();
    expect(screen.queryByRole("button", { name: "Withdraw my vote" })).toBeNull();
  });

  it("withdraws with a null option", async () => {
    const user = userEvent.setup();
    const { onVote } = show({ my_option_id: "a" });
    await user.click(screen.getByRole("button", { name: "Withdraw my vote" }));
    expect(onVote).toHaveBeenCalledWith("m1", null);
  });

  it("takes one vote at a time while a vote is being saved", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    const { onVote } = show(
      {},
      { onVote: () => new Promise<void>((resolve) => (finish = resolve)) },
    );
    await user.click(screen.getByRole("radio", { name: /Roti canai/ }));
    await user.click(screen.getByRole("radio", { name: /Teh tarik/ }));
    expect(onVote).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await user.click(screen.getByRole("radio", { name: /Teh tarik/ }));
    expect(onVote).toHaveBeenCalledTimes(2);
  });

  it("is frozen once closed: no voting, no withdraw, the result stays", () => {
    show({ closed: true, my_option_id: "a" });
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Nasi lemak/ })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Withdraw my vote" })).toBeNull();
    expect(screen.getByText("This poll is closed.")).toBeInTheDocument();
  });

  it("is frozen when the chat is read-only", () => {
    show({ my_option_id: "a" }, { readOnly: true });
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByText("This poll is closed.")).toBeInTheDocument();
  });

  it("shows the deadline in Malaysia time", () => {
    show({ closes_at: "2026-12-20T13:00:00Z" });
    // 13:00 UTC on Sun 20 Dec is 21:00 in Kuala Lumpur.
    expect(screen.getByText("Closes Sun, 20 Dec 21:00")).toBeInTheDocument();
  });

  it("asks for the room to be read again just after the deadline, and only then", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    const { onExpire } = show({ closes_at: "2026-12-18T10:00:30Z" });
    act(() => vi.advanceTimersByTime(30_000));
    expect(onExpire).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1_000));
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("sets no deadline timer for a poll that is closed or has no deadline", () => {
    vi.useFakeTimers();
    const first = show({ closed: true, closes_at: "2026-12-18T10:00:30Z" });
    const second = show({ closes_at: null });
    act(() => vi.advanceTimersByTime(60_000));
    expect(first.onExpire).not.toHaveBeenCalled();
    expect(second.onExpire).not.toHaveBeenCalled();
  });
});
