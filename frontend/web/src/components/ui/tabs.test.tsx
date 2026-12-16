import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

function Example({ value }: { value: string }) {
  return (
    <Tabs value={value}>
      <TabsList>
        <TabsTrigger value="first">First</TabsTrigger>
        <TabsTrigger value="last">Last</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

it("scrolls the list in either direction as the active tab changes", async () => {
  const { rerender } = render(<Example value="first" />);
  const list = screen.getByRole("tablist");
  const first = screen.getByRole("tab", { name: "First" });
  const last = screen.getByRole("tab", { name: "Last" });
  Object.defineProperties(list, {
    clientWidth: { value: 200 },
    scrollWidth: { value: 300 },
  });
  vi.spyOn(list, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 10, width: 200 }));
  vi.spyOn(first, "getBoundingClientRect").mockImplementation(() =>
    DOMRect.fromRect({ x: 10 - list.scrollLeft, width: 80 }),
  );
  vi.spyOn(last, "getBoundingClientRect").mockImplementation(() =>
    DOMRect.fromRect({ x: 210 - list.scrollLeft, width: 100 }),
  );
  rerender(<Example value="last" />);
  await waitFor(() => expect(list.scrollLeft).toBe(100));
  rerender(<Example value="first" />);
  await waitFor(() => expect(list.scrollLeft).toBe(0));
});
