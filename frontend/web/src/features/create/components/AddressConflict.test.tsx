import { render, screen } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import type { SavedVenue } from "../api";
import { AddressConflict } from "./AddressConflict";

it("leaves without an error in a browser whose scrollIntoView returns a promise", () => {
  // Chrome 158 does. A promise is not a clean-up function, so the effect must not return it.
  const scroll = vi.fn(() => Promise.resolve());
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scroll });
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });
  const venue = { name: "Court One", address: "9 Jalan Lama" } as SavedVenue;
  const { unmount } = render(
    <AddressConflict venue={venue} onUse={() => undefined} onRename={() => undefined} />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("9 Jalan Lama");
  expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  expect(unmount).not.toThrow();
});
