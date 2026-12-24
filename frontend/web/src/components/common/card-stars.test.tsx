import { render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A new visit: nothing has been loaded yet. */
async function visit() {
  vi.resetModules();
  const { useCardStars } = await import("./card-stars");
  return function Card() {
    return <p>{useCardStars() ? "with stars" : "plain"}</p>;
  };
}

describe("useCardStars", () => {
  // Loaded on demand: compiled here first, so a full parallel run does not spend findBy's 1 s on it.
  beforeAll(() => import("./ActivityPlaceholder"));
  beforeEach(() => void vi.doUnmock("./ActivityPlaceholder"));
  afterEach(() => void vi.doUnmock("./ActivityPlaceholder"));

  it("brings the drawings after the first cards, and at once for later ones", async () => {
    const Card = await visit();
    const first = render(<Card />);
    expect(screen.getByText("plain")).toBeInTheDocument();
    expect(await screen.findByText("with stars")).toBeInTheDocument();
    first.unmount();
    render(<Card />);
    expect(screen.getByText("with stars")).toBeInTheDocument();
  });

  it("leaves the card plain when they cannot be loaded, and the next card asks again", async () => {
    vi.doMock("./ActivityPlaceholder", () => {
      throw new Error("offline");
    });
    const Card = await visit();
    render(<Card />);
    await vi.dynamicImportSettled();
    expect(screen.getByText("plain")).toBeInTheDocument();
    vi.doUnmock("./ActivityPlaceholder");
    render(<Card />);
    expect(await screen.findByText("with stars")).toBeInTheDocument();
  });
});
