import type { Namespace } from "@gatherx/i18n/metadata";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useEffect, useState, type ReactNode } from "react";
import { reloadIfReachable } from "../../lib/reload";
import { PageWaiting } from "./Waiting";
import {
  hasTranslations,
  loadTranslations,
  trackTranslations,
  useAppTranslation,
} from "../../lib/i18n";

/**
 * A page whose code or text is still downloading. A download that hangs cannot be asked for again,
 * so "Try again" loads the page anew, when the server answers.
 */
export function TranslationLoading() {
  return <PageWaiting onRetry={() => void reloadIfReachable()} />;
}

/** Keep an untranslated route or dialog out of the DOM until its own text is ready. */
export function TranslationGate({
  required,
  preload,
  fallback = <TranslationLoading />,
  children,
}: {
  required: readonly Namespace[];
  preload?: () => Promise<unknown>;
  /** What shows while the text loads: a page's skeleton unless the gate is around a part of one. */
  fallback?: ReactNode;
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
    // Let the page code start while its dictionaries load. The page itself shows a code error.
    void preload?.().catch(() => undefined);
  }, [preload]);
  useEffect(() => {
    if (ready) return;
    let active = true;
    void loadTranslations(locale, required).then(
      () => {
        if (active) refresh((value) => value + 1);
      },
      async () => {
        // Retry failed too: this browser may never download the file again (lib/reload.ts). Only
        // for a page, where nothing has been typed yet.
        if (retry > 0 && preload && (await reloadIfReachable())) return;
        if (active) setFailure(attempt);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, locale, preload, ready, required, retry]);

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
  return fallback;
}
