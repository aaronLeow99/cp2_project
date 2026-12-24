import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as reload from "../lib/reload";
import { server } from "../test/server";
import { lazyPage, page } from "./pages";

afterEach(() => {
  vi.restoreAllMocks();
});

const Hello = () => <p>Hello</p>;
const failure = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));

type Download = () => Promise<typeof Hello>;
const kinds = {
  "a page inside the app": (download: Download) => ({ element: page([], download) }),
  "a page the router loads": (download: Download) => ({ lazy: lazyPage(download) }),
};

function show(route: object) {
  const router = createMemoryRouter([{ path: "/", ...route }]);
  render(<RouterProvider router={router} />);
}

describe.each(Object.entries(kinds))("a failed download of %s", (_, route) => {
  it("downloads again on Retry", async () => {
    let online = false;
    const reloaded = vi.spyOn(reload, "reloadIfReachable");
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
    const reloaded = vi.spyOn(reload, "reloadIfReachable").mockResolvedValue(true);
    show(route(failure));
    const retry = await screen.findByRole("button", { name: "Retry" });
    // Only a press does it.
    expect(reloaded).not.toHaveBeenCalled();
    await userEvent.setup().click(retry);
    expect(reloaded).toHaveBeenCalledTimes(1);
    expect(retry).toHaveAttribute("aria-busy", "true");
  });

  it("stays, and can be tried again, while the server cannot be reached", async () => {
    server.use(http.get("*", () => HttpResponse.error()));
    show(route(failure));
    const retry = await screen.findByRole("button", { name: "Retry" });
    await userEvent.setup().click(retry);
    await vi.waitFor(() => expect(retry).not.toHaveAttribute("aria-busy", "true"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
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
