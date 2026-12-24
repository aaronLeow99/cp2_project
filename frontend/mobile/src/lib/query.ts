// The app-wide query client (A1.01). A lost login ends in l4-features/auth: the signed-in gate
// (app/(app)/_layout.tsx) watches the `me` query, which becomes null.
import { focusManager, QueryClient } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";

import { shouldRetry } from "./errors";

export const meKey = ["me"] as const;
export const settingsKey = ["settings"] as const;

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: shouldRetry }, mutations: { retry: false } } });
}

/** Refetch stale queries when the app returns to the foreground (React Native has no window focus). */
export function followAppState(): () => void {
  const subscription = AppState.addEventListener("change", (status: AppStateStatus) => {
    focusManager.setFocused(status === "active");
  });
  return () => subscription.remove();
}
