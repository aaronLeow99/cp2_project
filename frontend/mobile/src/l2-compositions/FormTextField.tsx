import { Controller, type Control, type FieldPath, type FieldValues } from "react-hook-form";

import type { TranslationKey } from "../lib/errors";
import { useAppTranslation } from "../lib/i18n";
import { TextField } from "./TextField";

type Props<T extends FieldValues> = Omit<React.ComponentProps<typeof TextField>, "ref" | "value" | "onChangeText" | "onBlur" | "error"> & {
  control: Control<T>;
  name: FieldPath<T>;
  /** After the form has the new text. */
  onEdit?: (text: string) => void;
};

/**
 * A TextField wired to React Hook Form. The schemas' messages are translation keys
 * (frontend/shared/schemas), so the error is translated here.
 */
export function FormTextField<T extends FieldValues>({ control, name, onEdit, ...props }: Props<T>) {
  const { t } = useAppTranslation();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <TextField
          {...props}
          ref={field.ref}
          value={typeof field.value === "string" ? field.value : ""}
          onChangeText={(text) => {
            field.onChange(text);
            onEdit?.(text);
          }}
          onBlur={field.onBlur}
          error={fieldState.error?.message ? t(fieldState.error.message as TranslationKey) : undefined}
        />
      )}
    />
  );
}

/** A whole number: digits only, and an empty field is NaN, which the schemas refuse with their own message. */
export function FormNumberField<T extends FieldValues>({ control, name, onEdit, ...props }: Omit<Props<T>, "onEdit" | "keyboardType"> & { onEdit?: (value: number) => void }) {
  const { t } = useAppTranslation();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <TextField
          {...props}
          ref={field.ref}
          keyboardType="number-pad"
          value={Number.isFinite(field.value) ? String(field.value) : ""}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, "").slice(0, 4);
            const next = digits === "" ? NaN : Number(digits);
            field.onChange(next);
            onEdit?.(next);
          }}
          onBlur={field.onBlur}
          error={fieldState.error?.message ? t(fieldState.error.message as TranslationKey) : undefined}
        />
      )}
    />
  );
}
