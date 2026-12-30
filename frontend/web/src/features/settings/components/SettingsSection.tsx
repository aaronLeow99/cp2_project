import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useNavigationType } from "react-router";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { Skeleton } from "../../../components/ui/skeleton";
import { useAppTranslation } from "../../../lib/i18n";
import { useSettings, type Settings } from "../api";

/**
 * One settings section: its heading and intro, then the controls (refined-mono Settings).
 * `focusOnOpen`: the page opens from a row that then goes away, so its heading takes the focus.
 */
export function SettingsSection({
  title,
  intro,
  focusOnOpen = false,
  children,
}: {
  title: string;
  intro: string;
  focusOnOpen?: boolean;
  children: ReactNode;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // As it was opened: a dialog on the page is a navigation too.
  const type = useNavigationType();
  const [opened] = useState(type === "PUSH");
  useEffect(() => {
    if (focusOnOpen && opened) heading.current?.focus();
  }, [focusOnOpen, opened]);
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 md:p-7"
    >
      <div className="flex flex-col gap-1">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={focusOnOpen ? -1 : undefined}
          className="text-h2 focus:outline-none"
        >
          {title}
        </h2>
        <p className="text-body text-text-muted">{intro}</p>
      </div>
      {children}
    </section>
  );
}

/** The saved settings for a section's controls, with loading and error states. */
export function WithSettings({ children }: { children: (settings: Settings) => ReactNode }) {
  const { t } = useAppTranslation();
  const settings = useSettings();
  if (settings.isPending) {
    return (
      <Waiting>
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-md" />
          <Skeleton className="h-28 rounded-md" />
          <Skeleton className="h-28 rounded-md" />
        </div>
      </Waiting>
    );
  }
  if (settings.isError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-body text-text-muted">
          {t("errors:settings.loadFailed")}
        </p>
        <Button variant="outline" onClick={() => void settings.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  return children(settings.data);
}

/** A choice card: a toggle with `aria-pressed` (ui-spec), 44 px or taller. */
export const OPTION =
  "pressable flex w-full items-center gap-3 rounded-md border border-border bg-surface p-3 text-left text-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-text aria-pressed:shadow-control aria-disabled:cursor-progress";
