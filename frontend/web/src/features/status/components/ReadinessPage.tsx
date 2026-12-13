import { useQuery } from "@tanstack/react-query";
import { useAppTranslation } from "../../../lib/i18n";
import { getReadiness, readinessKey } from "../api";

/** Public operations page: shows database and Redis readiness with a Retry button. */
export function ReadinessPage({ baseUrl }: { baseUrl: string }) {
  const { t } = useAppTranslation();
  const readiness = useQuery({
    queryKey: readinessKey(baseUrl),
    queryFn: ({ signal }) => getReadiness(baseUrl, signal),
    gcTime: 0,
  });
  const status = readiness.isFetching
    ? t("status:checking")
    : readiness.isError
      ? t("status:unavailable")
      : (readiness.data ?? t("status:checking"));

  return (
    <main className="grid min-h-dvh place-items-center bg-bg p-6 text-text">
      <section className="w-full max-w-md rounded-lg border border-border bg-surface p-8">
        <a className="text-sm text-primary underline" href="/">
          {t("common:home")}
        </a>
        <h1 className="mt-3 font-display text-2xl font-semibold">{t("status:title")}</h1>
        <p className="mt-4 text-text-muted" role="status">
          {status}
        </p>
        <button
          type="button"
          className="mt-6 rounded-sm bg-primary px-4 py-2 text-primary-fg"
          onClick={() => void readiness.refetch()}
        >
          {t("common:retry")}
        </button>
      </section>
    </main>
  );
}
