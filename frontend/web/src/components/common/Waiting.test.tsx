import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../lib/i18n";
import { Waiting } from "./Waiting";

const shape = (container: HTMLElement) => container.querySelector<HTMLElement>(".wait-delay")!;
const delay = (container: HTMLElement) =>
  parseFloat(shape(container).style.getPropertyValue("--wait-delay"));

describe("Waiting (ui-spec 9.3)", () => {
  beforeEach(() => {
    initI18n("en");
    vi.useFakeTimers();
  });
  afterEach(() => {
    // The next test starts a wait of its own, not the rest of this one.
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
  });

  it("holds the skeleton back for 300 ms and says Loading to a screen reader only", () => {
    vi.advanceTimersByTime(1_000);
    const { container } = render(<Waiting onRetry={() => {}}>shape</Waiting>);
    expect(delay(container)).toBe(300);
    expect(shape(container)).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.getByRole("status").parentElement).toHaveClass("sr-only");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("counts waits that follow each other as one, and a later one as new", () => {
    vi.advanceTimersByTime(1_000);
    const first = render(<Waiting onRetry={() => {}}>text</Waiting>);
    vi.advanceTimersByTime(200);
    first.unmount();
    const second = render(<Waiting onRetry={() => {}}>code</Waiting>);
    expect(delay(second.container)).toBeCloseTo(100, 0);
    vi.advanceTimersByTime(400);
    second.unmount();
    const third = render(<Waiting onRetry={() => {}}>data</Waiting>);
    expect(delay(third.container)).toBe(0);
    third.unmount();
    vi.advanceTimersByTime(500);
    expect(delay(render(<Waiting onRetry={() => {}}>later</Waiting>).container)).toBe(300);
  });

  it("offers Try again after 10 s, and again 10 s after it was pressed", () => {
    const retry = vi.fn();
    render(<Waiting onRetry={retry}>shape</Waiting>);
    act(() => vi.advanceTimersByTime(9_900));
    expect(screen.queryByRole("button")).toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole("status")).toHaveTextContent("This is taking longer than usual.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
