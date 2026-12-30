// Loads an activity for a host-only screen, or the screen to show instead.
import type { ReactNode } from "react";

import { Skeleton } from "../../l1-controls";
import { ErrorState, Notice, Screen } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { viewerOf } from "../../lib/viewer";
import { useActivity } from "../discovery/mobile";

/** The server lists `manage` only for the host; nobody else sees these screens. */
export function useManaged(id: string): { activity: Activity; instead: null } | { activity: null; instead: ReactNode } {
  const { t } = useAppTranslation();
  const result = useActivity(id);
  const show = (instead: ReactNode) => ({ activity: null, instead: <Screen edges={["top", "left", "right", "bottom"]}>{instead}</Screen> });
  if (result.isPending) return show(<Skeleton style={{ height: 200 }} />);
  if (result.data === undefined)
    return show(
      <ErrorState message={t(errorKey(result.error, "activity:manage.failed"))} retryLabel={t("common:retry")} busy={result.isFetching} onRetry={() => void result.refetch()} />,
    );
  if (result.data === null) return show(<Notice message={t("activity:notFound.title")} />);
  if (!viewerOf(result.data).actions.includes("manage")) return show(<Notice message={t("common:forbidden.title")} />);
  return { activity: result.data, instead: null };
}
