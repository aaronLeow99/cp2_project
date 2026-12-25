// Next checks a step without submitting the form, so React Hook Form would keep a field's message
// after the field is put right. This checks the fields that show one again after every change; also
// the others, since a new start time can put the end time right.
import { useEffect } from "react";
import type { UseFormReturn } from "react-hook-form";

import type { ActivityFormValues } from "../../lib/schemas";
import { shownErrors, STEP_FIELDS } from "./steps";

export function useRecheck(form: UseFormReturn<ActivityFormValues>): void {
  useEffect(
    () =>
      form.subscribe({
        formState: { values: true },
        callback: ({ name }) => {
          if (!name) return;
          const shown = shownErrors(STEP_FIELDS.flat(), (field) => form.getFieldState(field).error);
          if (shown.length > 0) void form.trigger(shown);
        },
      }),
    [form],
  );
}
