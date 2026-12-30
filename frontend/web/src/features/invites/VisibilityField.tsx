import { useId } from "react";
import { Label } from "../../components/ui/label";
import { useAppTranslation } from "../../lib/i18n";

export const VISIBILITIES = ["public", "unlisted", "invite_only"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export function VisibilityField({
  value,
  onChange,
  floor = 0,
  disabled,
}: {
  value: Visibility;
  onChange: (value: Visibility) => void;
  floor?: number;
  disabled?: boolean;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5 md:p-6">
      <Label htmlFor={id}>{t("activity:invites.visibility")}</Label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-describedby={id + "-hint"}
        className="min-h-11 rounded-full border border-input bg-surface px-4 text-text"
        onChange={(event) => onChange(event.target.value as Visibility)}
      >
        {VISIBILITIES.map((option, index) => (
          <option key={option} value={option} disabled={VISIBILITIES.length - index - 1 < floor}>
            {t(`activity:invites.${option}`)}
          </option>
        ))}
      </select>
      <p id={id + "-hint"} className="text-body text-text-muted">
        {t(`activity:invites.${value}Hint`)}
      </p>
      {floor > 0 && <p className="text-body text-text-muted">{t("activity:invites.widenOnly")}</p>}
    </div>
  );
}
