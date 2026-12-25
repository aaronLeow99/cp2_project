import { UsersRound } from "lucide-react";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../activities/api";
import { useActivityBoundaries } from "../../activities/hooks/useActivityBoundaries";
import { useMayFallShort } from "../api";

const DAY_MS = 86_400_000;

/**
 * Tells the host that too few people may come on the day (ADR 0029, INV-13): the whole activity, in
 * words, never who and never a percentage. The server warns only from 24 hours before the start
 * until the start, so the page asks only then. With nothing to say it shows nothing.
 */
export function ShortfallNotice({ account, activity }: { account: string; activity: Activity }) {
  const { t } = useAppTranslation();
  const start = Date.parse(activity.starts_at);
  const opens = start - DAY_MS;
  useActivityBoundaries(new Date(opens).toISOString(), activity.starts_at);
  const now = new Date().getTime();
  const asks = activity.status === "published" && now >= opens && now < start;
  if (!useMayFallShort(account, activity.id, asks)) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-muted px-4 py-3 text-text"
    >
      <UsersRound aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-semibold">{t("activity:manage.shortfall.title")}</p>
        <p className="text-body">{t("activity:manage.shortfall.body")}</p>
      </div>
    </div>
  );
}
