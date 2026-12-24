import type { Namespace } from "@gatherx/i18n/metadata";
import { createElement, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { TranslationGate, TranslationLoading } from "../components/common/TranslationGate";
import { Button } from "../components/ui/button";
import { useAppTranslation } from "../lib/i18n";
import { useReload } from "../lib/reload";

type Download = () => Promise<ComponentType>;

interface Code {
  /** The page, once it is here: it is then shown at once, without a loading screen. */
  component: () => ComponentType | undefined;
  /** Downloads the code once. After a failure the next call downloads it again. */
  load: Download;
}

function code(download: Download): Code {
  let component: ComponentType | undefined;
  let loading: Promise<ComponentType> | undefined;
  return {
    component: () => component,
    load: () =>
      (loading ??= download().then(
        (loaded) => (component = loaded),
        (cause: unknown) => {
          loading = undefined;
          throw cause;
        },
      )),
  };
}

let count = 0;

/** The element of a route whose code and text load on demand. */
export function page(
  required: readonly Namespace[],
  download: Download,
  waiting: ReactNode = <TranslationLoading />,
) {
  const source = code(download);
  count += 1;
  // The key keeps the failure of one page from showing for the next page.
  return (
    <TranslationGate
      key={count}
      required={required}
      preload={source.load}
      reloadsPage
      fallback={waiting}
    >
      <PageCode source={source} waiting={waiting} />
    </TranslationGate>
  );
}

/** The same for a route that the router itself loads (`lazy`): sign-in and the pages beside it. */
export function lazyPage(download: Download) {
  const source = code(download);
  return async () => ({
    Component: await source.load().catch(() => {
      const Failed = () => <PageCode source={source} waiting={null} failed />;
      return Failed;
    }),
  });
}

/**
 * Shows the page once its code is here. A failed download offers Retry, which downloads the code
 * again. If that fails too, the whole page is loaded again, but only when the server answers;
 * without a connection the message stays (lib/reload.ts). Nothing happens without a press, and
 * nothing happens any more once the person has gone to another page.
 */
function PageCode({
  source,
  waiting,
  failed = false,
}: {
  source: Code;
  waiting: ReactNode;
  failed?: boolean;
}) {
  const { t } = useAppTranslation();
  const reload = useReload();
  const [state, setState] = useState<"loading" | "failed" | "retrying" | "ready">(
    failed ? "failed" : "loading",
  );
  const Component = source.component();
  const ready = Component !== undefined;
  useEffect(() => {
    if (ready || failed) return;
    let active = true;
    source.load().then(
      () => active && setState("ready"),
      () => active && setState("failed"),
    );
    return () => {
      active = false;
    };
  }, [source, ready, failed]);

  if (Component) return createElement(Component);
  if (state === "loading") return waiting;
  return (
    <div className="flex flex-col items-start gap-3 p-6 [main_&]:p-0">
      <p role="alert">{t("common:pageFailed")}</p>
      <Button
        variant="outline"
        loading={state === "retrying"}
        onClick={() => {
          setState("retrying");
          void source
            .load()
            .then(() => true, reload)
            .then((done) => {
              // While the whole page loads again, the button stays busy.
              if (!done) setState("failed");
              else if (source.component()) setState("ready");
            });
        }}
      >
        {t("common:retry")}
      </Button>
    </div>
  );
}
