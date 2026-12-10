import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { AppProviders, createQueryClient } from "../app/providers";

/**
 * Renders a component inside the app providers with a fresh query cache per test. Returns the
 * query client too, so a test can wait for a query to settle instead of sleeping.
 */
export function renderWithProviders(ui: ReactElement) {
  const client = createQueryClient();
  return { ...render(<AppProviders client={client}>{ui}</AppProviders>), client };
}
