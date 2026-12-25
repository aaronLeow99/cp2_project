// Today, Tomorrow or another day, after the web's DateField. The form keeps only the date itself.
import { toLocalInput } from "@gatherx/i18n/time";
import { useState } from "react";
import { View } from "react-native";
import { useController, type UseFormReturn } from "react-hook-form";

import { useTheme } from "../../l0-foundations";
import { DateField, Segmented } from "../../l2-compositions";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { addDays } from "../../lib/month-grid";
import { CREATE_LIMITS, type ActivityFormValues } from "../../lib/schemas";
import { useNow } from "../../lib/use-now";

export function DayField({ form, locked }: { form: UseFormReturn<ActivityFormValues>; locked: boolean }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const { field, fieldState } = useController({ control: form.control, name: "date" });
  const [picking, setPicking] = useState(false);
  const today = toLocalInput(new Date(useNow(60_000))).slice(0, 10);
  const days = { today, tomorrow: addDays(today, 1) };
  const last = addDays(today, CREATE_LIMITS.aheadDays);
  // An activity that already lies later keeps its day: the limit is for a new start only.
  const saved = form.formState.defaultValues?.date ?? "";
  const near = field.value === days.today ? "today" : field.value === days.tomorrow ? "tomorrow" : "";
  const choice = picking || (field.value !== "" && near === "") ? "pick" : near;
  const message = fieldState.error?.message;
  const error = message ? t(message as TranslationKey) : undefined;
  return (
    <View style={{ gap: space.md }}>
      <Segmented
        label={t("activity:create.day")}
        value={choice}
        disabled={locked}
        error={choice === "pick" ? undefined : error}
        options={[
          { value: "today", label: t("activity:create.today") },
          { value: "tomorrow", label: t("activity:create.tomorrow") },
          { value: "pick", label: t("activity:create.pickDate") },
        ]}
        onChange={(value) => {
          setPicking(value === "pick");
          if (value !== "pick") field.onChange(days[value]);
        }}
      />
      {choice === "pick" && (
        <DateField
          label={t("activity:create.date")}
          value={field.value}
          min={today}
          max={saved > last ? saved : last}
          startOpen={picking}
          placeholder={t("activity:create.choose")}
          disabled={locked}
          error={error}
          onChange={(day) => {
            // Stay here also when the chosen day happens to be today.
            setPicking(true);
            field.onChange(day);
          }}
        />
      )}
    </View>
  );
}
