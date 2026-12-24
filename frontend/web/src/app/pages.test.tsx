import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../test/server";
import { lazyPage, page } from "./pages";

const HERE = "http://localhost:3000/";
const reloaded = vi.fn();
beforeEach(() => {
  reloaded.mockClear();
  vi.stubGlobal("location", { href: HERE, reload: reloaded });
  server.use(http.get(HERE, () => new HttpResponse(null)));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const Hello = () => <p>Hello</p>;
const failure = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));

type Download = () => Promise<typeof Hello>;
const kinds = {
  "a page inside the app": (download: Download) => ({ element: page([], download) }),
  "a page the router loads": (download: Download) => ({ lazy: lazyPage(download) }),
};

function show(route: object) {
  const router = createMemoryRouter([
    { path: "/", ...route },
    { path: "/next", element: <p>Next page</p> },
  ]);
  render(<RouterProvider router={router} />);
  return router;
}

describe.each(Object.entries(kinds))("a failed download of %s", (_, route) => {
  it("downloads again on Retry", async () => {
    let online = false;
    const download = vi.fn(() => (online ? Promise.resolve(Hello) : failure()));
    show(route(download));
    expect(await screen.findByRole("alert")).toHaveTextContent("This page could not be loaded.");
    const before = download.mock.calls.length;
    online = true;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Hello")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(download).toHaveBeenCalledTimes(before + 1);
    expect(reloaded).not.toHaveBeenCalled();
  });

  it("loads the whole page again when the browser keeps the failure", async () => {
    show(route(failure));
    const retry = await screen.findByRole("button", { name: "Retry" });
    // Only a press does it.
    expect(reloaded).not.toHaveBeenCalled();
    await userEvent.setup().click(retry);
    await vi.waitFor(() => expect(reloaded).toHaveBeenCalledTimes(1));
    expect(retry).toHaveAttribute("aria-busy", "true");
  });

  it("leaves the next page alone when the person goes there after Retry", async () => {
    let answer!: () => void;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    const asked = vi.fn();
    server.use(
      http.get(HERE, async () => {
        asked();
        await slow;
        return new HttpResponse(null);
      }),
    );
    const router = show(route(failure));
    await userEvent.setup().click(await screen.findByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await act(() => router.navigate("/next"));
    expect(await screen.findByText("Next page")).toBeInTheDocument();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reloaded).not.toHaveBeenCalled();
  });

  it("stays, and can be tried again, while the server cannot be reached", async () => {
    server.use(http.get(HERE, () => HttpResponse.error()));
    show(route(failure));
    const retry = await screen.findByRole("button", { name: "Retry" });
    await userEvent.setup().click(retry);
    await vi.waitFor(() => expect(retry).not.toHaveAttribute("aria-busy", "true"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(reloaded).not.toHaveBeenCalled();
  });
});

it("does not show the failure of one page for the next page", async () => {
  const router = createMemoryRouter([
    { path: "/", element: page([], failure) },
    { path: "/next", element: page([], () => Promise.resolve(Hello)) },
  ]);
  render(<RouterProvider router={router} />);
  await screen.findByRole("alert");
  await act(() => router.navigate("/next"));
  expect(await screen.findByText("Hello")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("downloads a page once, and shows it at once the next time", async () => {
  const download = vi.fn(() => Promise.resolve(Hello));
  const element = page([], download);
  const first = render(element);
  expect(await screen.findByText("Hello")).toBeInTheDocument();
  first.unmount();
  render(element);
  expect(screen.getByText("Hello")).toBeInTheDocument();
  expect(download).toHaveBeenCalledTimes(1);
});
