import { QueryClient, QueryClientProvider, type Query } from "@tanstack/react-query";
import { lazy, Suspense, useState, type ReactNode } from "react";

import { useSessionSync } from "../features/auth/session-cache";
import { RetryWaiting } from "../lib/waiting";

function SessionSync() {
  useSessionSync();
  return null;
}

// Toasts load after the first paint, so sonner stays out of the initial bundle.
const Toaster = lazy(async () => ({ default: (await import("../components/ui/toast")).Toaster }));

/** Builds the app-wide query client. Failed queries are not retried; the UI offers Retry. */
export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/**
 * Starts every read a page is still waiting for once more. `refetch()` cannot: while nothing has
 * arrived yet it joins the request that hangs.
 */
async function retryWaiting(client: QueryClient): Promise<void> {
  const waiting = {
    type: "active",
    predicate: ({ state }: Query) => state.status === "pending",
  } as const;
  await client.cancelQueries(waiting);
  await client.refetchQueries(waiting);
}

/**
 * App-wide providers and the one toast region. The only place a QueryClient is created
 * (web_architecture section 3).
 */
export function AppProviders({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <SessionSync />
      <RetryWaiting value={() => void retryWaiting(queryClient)}>{children}</RetryWaiting>
      <Suspense fallback={null}>
        <Toaster />
      </Suspense>
    </QueryClientProvider>
  );
}
