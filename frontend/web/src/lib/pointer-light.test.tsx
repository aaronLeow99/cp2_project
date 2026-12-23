import { fireEvent, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lightCard } from "./pointer-light";

describe("lightCard", () => {
  let frames: FrameRequestCallback[] = [];
  const runFrame = () => frames.splice(0).forEach((draw) => draw(0));

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => frames.push(draw));
    vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setUp() {
    const commits = vi.fn();
    render(
      <Profiler id="card" onRender={commits}>
        <div data-testid="card" onPointerEnter={lightCard}>
          <span>
            <span data-light data-testid="light" />
          </span>
        </div>
      </Profiler>,
    );
    const card = screen.getByTestId("card");
    const light = screen.getByTestId("light");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 300, 300));
    const at = (clientX: number, clientY: number, pointerType = "mouse") => ({
      clientX,
      clientY,
      pointerType,
    });
    return { card, light, at, commits };
  }

  it("follows the mouse with one write per frame and no React render", () => {
    const { card, light, at, commits } = setUp();
    fireEvent.pointerEnter(card, at(110, 220));
    expect(light.style.transform).toBe("translate(10px, 20px)");
    fireEvent.pointerMove(card, at(150, 230));
    fireEvent.pointerMove(card, at(160, 240));
    fireEvent.pointerMove(card, at(170, 250));
    expect(frames).toHaveLength(1);
    expect(light.style.transform).toBe("translate(10px, 20px)");
    runFrame();
    expect(light.style.transform).toBe("translate(70px, 50px)");
    // The card is measured on entry only, so moving never makes the browser lay out the page.
    expect(card.getBoundingClientRect).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledTimes(1);
  });

  it("stops listening when the mouse leaves", () => {
    const { card, light, at } = setUp();
    fireEvent.pointerEnter(card, at(110, 220));
    fireEvent.pointerLeave(card, at(90, 220));
    fireEvent.pointerMove(card, at(170, 250));
    expect(frames).toHaveLength(0);
    expect(light.style.transform).toBe("translate(10px, 20px)");
  });

  it("does nothing for touch but mark the card, until the mouse is back", () => {
    const { card, light, at } = setUp();
    fireEvent.pointerEnter(card, at(110, 220, "touch"));
    fireEvent.pointerMove(card, at(170, 250, "touch"));
    expect(frames).toHaveLength(0);
    expect(light.style.transform).toBe("");
    expect(card).toHaveAttribute("data-touched");
    fireEvent.pointerEnter(card, at(110, 220));
    expect(card).not.toHaveAttribute("data-touched");
    expect(light.style.transform).toBe("translate(10px, 20px)");
  });

  it("does not follow with reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const { card, light, at } = setUp();
    fireEvent.pointerEnter(card, at(110, 220));
    fireEvent.pointerMove(card, at(170, 250));
    expect(frames).toHaveLength(0);
    expect(light.style.transform).toBe("");
  });
});
