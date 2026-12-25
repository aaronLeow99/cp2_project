import { render } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";
import { SearchRoute } from "./SearchRoute";

describe("SearchRoute", () => {
  it.each([
    ["/search", "/explore"],
    ["/search?q=doubles+night", "/explore?q=doubles+night"],
    ["/search?q=doubles&price=free&cat=sports", "/explore?q=doubles&price=free"],
  ])("sends %s to %s, without a step back to it", (from, to) => {
    const router = createMemoryRouter(
      [
        { path: "/search", element: <SearchRoute /> },
        { path: "/explore", element: <p>Explore page</p> },
      ],
      { initialEntries: ["/", from], initialIndex: 1 },
    );
    render(<RouterProvider router={router} />);
    const { pathname, search } = router.state.location;
    expect(pathname + search).toBe(to);
    expect(router.state.historyAction).toBe("REPLACE");
  });
});
