import { Controller, type Control, type FieldPath, type FieldValues } from "react-hook-form";

import type { TranslationKey } from "../lib/errors";
import { useAppTranslation } from "../lib/i18n";
import { TextField } from "./TextField";

type Props<T extends FieldValues> = Omit<React.ComponentProps<typeof TextField>, "value" | "onChangeText" | "onBlur" | "error"> & {
  control: Control<T>;
  name: FieldPath<T>;
};

/**
 * A TextField wired to React Hook Form. The schemas' messages are translation keys
 * (frontend/shared/schemas), so the error is translated here.
 */
export function FormTextField<T extends FieldValues>({ control, name, ...props }: Props<T>) {
  const { t } = useAppTranslation();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <TextField
          {...props}
          value={typeof field.value === "string" ? field.value : ""}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message ? t(fieldState.error.message as TranslationKey) : undefined}
        />
      )}
    />
  );
}
