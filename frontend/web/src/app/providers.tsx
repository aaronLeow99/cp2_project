import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useState, type ReactNode } from "react";

import { useSessionSync } from "../features/auth/session-cache";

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
 * App-wide providers and the one toast region. The only place a QueryClient is created
 * (web_architecture section 3).
 */
export function AppProviders({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <SessionSync />
      {children}
      <Suspense fallback={null}>
        <Toaster />
      </Suspense>
    </QueryClientProvider>
  );
}
