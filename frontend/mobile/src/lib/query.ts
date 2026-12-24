// The app-wide query client (A1.01). A lost session anywhere signs the app out: the signed-in
// gate (app/(app)/_layout.tsx) watches the `me` query, which becomes null.
import { focusManager, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";

import { deleteDraftFile } from "./draft-file";
import { useDrafts } from "./drafts-store";
import { SessionRequired, shouldRetry } from "./errors";
import { applyLocale, deviceLanguages } from "./i18n";
import { chooseLocale } from "./preferences";
import { deletePreferencesFile } from "./preferences-file";
import { usePreferences } from "./preferences-store";
import { useToasts } from "./toast-store";

export const meKey = ["me"] as const;
export const settingsKey = ["settings"] as const;

/**
 * Forget everything of the signed-in user: cached data, messages, unsent chat text, the unfinished Create form,
 * saved language and theme. The gate then sends the app to the sign-in screen, in the device's language.
 */
export function clearSignedInState(client: QueryClient): void {
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== meKey[0] });
  client.setQueryData(meKey, null);
  usePreferences.getState().reset();
  deletePreferencesFile();
  useToasts.getState().clear();
  useDrafts.getState().clear();
  deleteDraftFile();
  void applyLocale(chooseLocale(null, deviceLanguages()));
}

export function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof SessionRequired) clearSignedInState(client);
  };
  const client: QueryClient = new QueryClient({
    defaultOptions: { queries: { retry: shouldRetry }, mutations: { retry: false } },
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
  });
  return client;
}

/** Refetch stale queries when the app returns to the foreground (React Native has no window focus). */
export function followAppState(): () => void {
  const subscription = AppState.addEventListener("change", (status: AppStateStatus) => {
    focusManager.setFocused(status === "active");
  });
  return () => subscription.remove();
}
