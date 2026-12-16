import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

// jsdom has no layout: each trigger is 100 px wide in a 250 px list, laid out by `scrollLeft`.
const LIST_WIDTH = 250;
const TAB_WIDTH = 100;

function box(left: number, width: number): DOMRect {
  return {
    left,
    right: left + width,
    width,
    top: 0,
    bottom: 40,
    height: 40,
    x: left,
    y: 0,
  } as DOMRect;
}

function mockLayout() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.getAttribute("role") === "tablist") return box(0, LIST_WIDTH);
    const list = this.closest<HTMLElement>('[role="tablist"]');
    const index = list ? Array.from(list.querySelectorAll('[role="tab"]')).indexOf(this) : 0;
    return box(index * TAB_WIDTH - (list?.scrollLeft ?? 0), TAB_WIDTH);
  });
}

const KEYS = ["one", "two", "three", "four"];

function Example({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <Tabs value={value} onValueChange={setValue}>
      <TabsList aria-label="Feeds">
        {KEYS.map((key) => (
          <TabsTrigger key={key} value={key}>
            {key}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

afterEach(() => vi.restoreAllMocks());

describe("TabsList", () => {
  it("scrolls an active tab opened from the URL into the list, not the page", () => {
    mockLayout();
    const original = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<Example initial="four" />);
      // The fourth tab spans 300 to 400; the list shows 0 to 250.
      expect(screen.getByRole("tablist").scrollLeft).toBe(150);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("leaves the list alone when the active tab is already visible", () => {
    mockLayout();
    render(<Example initial="two" />);
    expect(screen.getByRole("tablist").scrollLeft).toBe(0);
  });

  it("follows the active tab when it changes, in both directions", async () => {
    mockLayout();
    const user = userEvent.setup();
    render(<Example initial="one" />);
    const list = screen.getByRole("tablist");

    await user.click(screen.getByRole("tab", { name: "one" }));
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "four" })).toHaveAttribute("data-state", "active");
    expect(list.scrollLeft).toBe(150);

    await user.keyboard("{Home}");
    await act(() => Promise.resolve());
    expect(list.scrollLeft).toBe(0);
  });
});
