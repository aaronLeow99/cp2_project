import { Award, Medal } from "lucide-react";
import { useId } from "react";
import { useAppTranslation } from "../../../lib/i18n";
import { useBadgeLabel } from "../../badges/labels";
import type { ProfileBadge } from "../api";

export function BadgeWall({ items }: { items: ProfileBadge[] }) {
  const { t } = useAppTranslation();
  const label = useBadgeLabel(items.some((item) => item.category_id !== null));
  const heading = useId();
  return (
    <section
      aria-labelledby={heading}
      className="rounded-xl border border-border bg-surface p-4 md:p-5"
    >
      <h2 id={heading} className="font-display text-lg font-semibold">
        {t("badges:title")}
      </h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-text-muted">{t("badges:empty")}</p>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
          {items.map(({ badge_code, category_id }) => {
            const Icon = category_id ? Award : Medal;
            return (
              <li
                key={JSON.stringify([badge_code, category_id])}
                className="flex min-w-0 flex-col items-start gap-2 rounded-lg bg-surface-muted p-3 text-sm font-medium text-text"
              >
                <Icon className="size-6 shrink-0" aria-hidden="true" />
                <span className="break-words">{label(badge_code, category_id)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
