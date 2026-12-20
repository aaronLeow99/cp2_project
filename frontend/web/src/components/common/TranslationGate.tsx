import type { Namespace } from "@gatherx/i18n/metadata";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useEffect, useState, type ReactNode } from "react";
import {
  hasTranslations,
  loadTranslations,
  trackTranslations,
  useAppTranslation,
} from "../../lib/i18n";

export function TranslationLoading() {
  const { t } = useAppTranslation();
  return (
    <p role="status" className="p-6">
      {t("common:loading")}
    </p>
  );
}

/** Keep an untranslated route or dialog out of the DOM until its own text is ready. */
export function TranslationGate({
  required,
  preload,
  children,
}: {
  required: readonly Namespace[];
  preload?: () => Promise<unknown>;
  children: ReactNode;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const [retry, setRetry] = useState(0);
  const [failure, setFailure] = useState<string>();
  const [, refresh] = useState(0);
  const attempt = `${locale}:${retry}`;
  const ready = hasTranslations(locale, required);

  useEffect(() => trackTranslations(required), [required]);
  useEffect(() => {
    // Let the route code start while its dictionaries load. React.lazy owns module errors.
    void preload?.().catch(() => undefined);
  }, [preload]);
  useEffect(() => {
    if (ready) return;
    let active = true;
    void loadTranslations(locale, required).then(
      () => {
        if (active) refresh((value) => value + 1);
      },
      () => {
        if (active) setFailure(attempt);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, locale, ready, required]);

  if (ready) return children;
  if (failure === attempt) {
    return (
      <div className="p-6" role="alert">
        <p>{t("errors:translation.loadFailed")}</p>
        <button type="button" className="underline" onClick={() => setRetry((value) => value + 1)}>
          {t("common:retry")}
        </button>
      </div>
    );
  }
  return <TranslationLoading />;
}
