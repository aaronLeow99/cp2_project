import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { AppProviders, createQueryClient } from "../app/providers";

/** Renders a component inside the app providers with a fresh query cache per test. */
export function renderWithProviders(ui: ReactElement) {
  return render(<AppProviders client={createQueryClient()}>{ui}</AppProviders>);
}
