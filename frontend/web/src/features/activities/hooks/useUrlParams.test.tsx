import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { useUrlParams } from "./useUrlParams";

function setUp(address: string) {
  let slot: ReactNode = null;
  const router = createMemoryRouter([{ path: "*", element: <Slot /> }], {
    initialEntries: ["/before", address],
  });
  function Slot() {
    return slot;
  }
  const hook = renderHook(() => useUrlParams(), {
    wrapper: ({ children }) => {
      slot = children;
      return <RouterProvider router={router} />;
    },
  });
  return {
    router,
    change: () => hook.result.current[1],
    search: () => router.state.location.search,
  };
}

describe("useUrlParams", () => {
  it("keeps the first of two changes made before the page is drawn again", async () => {
    const { change, search } = setUp("/explore?cat=sports");
    // The same function twice: what a second click before the next render calls.
    const update = change();
    await act(async () => {
      update((next) => next.set("max", "1000"));
      update((next) => next.set("seats", "2"));
    });
    expect(search()).toBe("?cat=sports&max=1000&seats=2");
  });

  it("starts from the address again after Back or a link", async () => {
    const { router, change, search } = setUp("/explore?cat=sports");
    await act(async () => change()((next) => next.set("seats", "2")));
    await act(() => router.navigate("/explore?level=beginner"));
    await act(async () => change()((next) => next.set("max", "1000")));
    expect(search()).toBe("?level=beginner&max=1000");
  });

  it("replaces the address, so Back leaves in one step", async () => {
    const { router, change } = setUp("/explore");
    await act(async () => change()((next) => next.set("seats", "2")));
    await act(async () => change()((next) => next.delete("seats")));
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/before");
  });
});
