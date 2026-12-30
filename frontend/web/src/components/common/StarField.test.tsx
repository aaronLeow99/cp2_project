import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawStarField, type Sky } from "../../lib/star-field";
import { StarField } from "./StarField";

vi.mock("../../lib/star-field", () => ({ drawStarField: vi.fn() }));

const SKY: Sky = { seed: "test", slope: 0, middle: 0.5, half: 0.3, spikes: [] };

describe("StarField", () => {
  let hidden = false;
  beforeEach(() => {
    hidden = false;
    vi.mocked(drawStarField).mockClear();
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  });
  afterEach(() => vi.restoreAllMocks());

  const show = (value: boolean) =>
    act(() => {
      hidden = !value;
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("draws the sky once, hidden from assistive technology", async () => {
    const view = render(<StarField sky={SKY} />);
    const canvas = view.container.querySelector("canvas")!;
    await waitFor(() => expect(canvas).toHaveAttribute("data-drawn"));
    view.rerender(<StarField sky={SKY} className="inset-0" />);
    show(false);
    show(true);
    expect(drawStarField).toHaveBeenCalledTimes(1);
    expect(drawStarField).toHaveBeenCalledWith(canvas, SKY);
    expect(view.container.firstChild).toHaveAttribute("aria-hidden", "true");
  });

  it("stops moving while the page is hidden", () => {
    const { container } = render(<StarField sky={SKY} />);
    const canvas = container.querySelector("canvas")!;
    expect(canvas).not.toHaveAttribute("data-paused");
    show(false);
    expect(canvas).toHaveAttribute("data-paused");
    show(true);
    expect(canvas).not.toHaveAttribute("data-paused");
  });

  it("is a negative only where asked: the sign-in panel keeps white stars in both themes", () => {
    const { container } = render(
      <>
        <StarField sky={SKY} />
        <StarField sky={SKY} negative />
      </>,
    );
    const [plain, negative] = container.querySelectorAll("canvas");
    expect(plain).not.toHaveClass("star-field-negative");
    expect(negative).toHaveClass("star-field-negative");
  });
});
