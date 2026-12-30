import { render } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AppProviders, createQueryClient } from "../app/providers";

/**
 * Renders a component inside the app providers with a fresh query cache per test. Returns the
 * query client too, so a test can wait for a query to settle instead of sleeping. Pass a client to
 * seed data first (for example the session the route guards would have loaded).
 */
export function renderWithProviders(ui: ReactElement, client: QueryClient = createQueryClient()) {
  return { ...render(<AppProviders client={client}>{ui}</AppProviders>), client };
}

/** The same on a page of its own, for a component with a window: Back closes it (overlay-history). */
export function renderOnPage(ui: ReactElement, client?: QueryClient, at = "/") {
  const router = createMemoryRouter([{ path: "*", element: ui }], { initialEntries: [at] });
  return { ...renderWithProviders(<RouterProvider router={router} />, client), router };
}
