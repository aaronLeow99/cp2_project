// Starts the connection check with the App's server, for as long as the app runs.
import type { QueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";

import { connection } from "../../lib/connection";
import { i18next } from "../../lib/i18n";
import { useToasts } from "../../lib/toast-store";
import { apiUrl } from "../auth/session";

const LIMIT_MS = 5_000;

/** Resolves on any answer; the body does not matter. */
async function probe(): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMIT_MS);
  try {
    await fetch(`${apiUrl.replace(/\/+$/, "")}/health/live`, { credentials: "omit", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Watches the connection, and reads what is on the screen again when it is back. Only reads: a
 * press that failed while offline is never sent later without the person asking.
 */
export function watchConnection(client: QueryClient): () => void {
  const stop = connection.start(probe);
  const offReturn = connection.onReturn(() => {
    useToasts.getState().withdraw(i18next.t("errors:network.unreachable"));
    client.getQueryCache().onOnline();
  });
  const subscription = AppState.addEventListener("change", (state) => connection.setForeground(state === "active"));
  return () => {
    subscription.remove();
    offReturn();
    stop();
  };
}
