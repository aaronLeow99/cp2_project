import type { UseFormRegisterReturn } from "react-hook-form";
import { FieldError } from "../../../components/ui/field-error";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";

export function PasswordField({
  id,
  label,
  note,
  error,
  autoComplete,
  field,
}: {
  id: string;
  label: string;
  note?: string;
  error?: string;
  autoComplete: "current-password" | "new-password";
  field: UseFormRegisterReturn;
}) {
  const describedBy = [note && `${id}-note`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete={autoComplete}
        maxLength={128}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        // Clear of the phone's bars when it takes the focus, with its label and its error.
        className="max-md:scroll-mt-28 max-md:scroll-mb-40"
        {...field}
      />
      {note && (
        <p id={`${id}-note`} className="text-body text-text-muted">
          {note}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
