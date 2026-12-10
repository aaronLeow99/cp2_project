import { useQuery } from "@tanstack/react-query";
import { getReadiness, readinessKey } from "../api";

/** Public operations page: shows database and Redis readiness with a Retry button. */
export function ReadinessPage({ baseUrl }: { baseUrl: string }) {
  const readiness = useQuery({
    queryKey: readinessKey(baseUrl),
    queryFn: ({ signal }) => getReadiness(baseUrl, signal),
    gcTime: 0,
  });
  const status = readiness.isFetching
    ? "Checking services…"
    : readiness.isError
      ? "API unavailable"
      : (readiness.data ?? "Checking services…");

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 p-6 text-slate-900">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8">
        <a className="text-sm underline" href="/">
          GatherX home
        </a>
        <h1 className="mt-3 text-2xl font-semibold">GatherX service status</h1>
        <p className="mt-4 text-slate-700" role="status">
          {status}
        </p>
        <button
          type="button"
          className="mt-6 rounded-md bg-slate-900 px-4 py-2 text-white"
          onClick={() => void readiness.refetch()}
        >
          Retry
        </button>
      </section>
    </main>
  );
}
