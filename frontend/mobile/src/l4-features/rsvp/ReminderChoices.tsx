import { CheckRow } from "../../l2-compositions";
import { useAppTranslation } from "../../lib/i18n";
import type { ReminderOffset } from "./api";

const OFFSETS: readonly ReminderOffset[] = [30, 60, 180];

/** The same choices for one activity and for the account's defaults. */
export function ReminderChoices({
  selected,
  disabled,
  onChange,
}: {
  selected: readonly ReminderOffset[];
  disabled: boolean;
  onChange: (offsets: ReminderOffset[]) => void;
}) {
  const { t } = useAppTranslation();
  return OFFSETS.map((offset) => (
    <CheckRow
      key={offset}
      label={t("notifications:reminders.offset", { minutes: offset })}
      checked={selected.includes(offset)}
      disabled={disabled}
      onPress={() => onChange(OFFSETS.filter((value) => (value === offset) !== selected.includes(value)))}
    />
  ));
}
