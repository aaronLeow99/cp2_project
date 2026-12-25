import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { Button } from "../../../components/ui/button";
import { FieldError } from "../../../components/ui/field-error";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { changePasswordSchema, type ChangePasswordValues } from "../../../lib/schemas";
import { useSession } from "../../auth/api";
import { useChangePassword } from "../api";
import { SettingsSection } from "./SettingsSection";

const WRONG = "settings:password.wrong";

function PasswordField({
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

/** Asks for the current password, then signs every other device out; this one stays (INV-30). */
export function ChangePassword() {
  const { t } = useAppTranslation();
  const email = useSession().data?.email;
  const change = useChangePassword();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current: "", password: "", confirm: "" },
  });

  const submit = handleSubmit(({ current, password }) => {
    if (change.isPending) return;
    change.mutate(
      { current, password },
      {
        onSuccess: () => reset(),
        onError: (cause) => {
          if (cause instanceof AppError && cause.key === WRONG)
            setError("current", { message: cause.key }, { shouldFocus: true });
        },
      },
    );
  });
  const failed = change.isError && errorKey(change.error, "settings:password.failed");

  return (
    <SettingsSection
      title={t("settings:password.title")}
      intro={t("settings:password.intro")}
      focusOnOpen
    >
      <form onSubmit={submit} noValidate className="flex max-w-md flex-col gap-4">
        {/* Not shown: it tells a password manager which account the new password belongs to. */}
        <input type="text" autoComplete="username" value={email ?? ""} readOnly hidden />
        <PasswordField
          id="current-password"
          label={t("settings:password.current")}
          error={errors.current?.message}
          autoComplete="current-password"
          field={register("current")}
        />
        <PasswordField
          id="new-password"
          label={t("auth:reset.newPassword")}
          note={t("auth:passwordNote")}
          error={errors.password?.message}
          autoComplete="new-password"
          field={register("password")}
        />
        <PasswordField
          id="confirm-password"
          label={t("auth:reset.confirm")}
          error={errors.confirm?.message}
          autoComplete="new-password"
          field={register("confirm")}
        />
        <Button type="submit" aria-busy={change.isPending} className="mt-1 self-start">
          {t("settings:password.save")}
        </Button>
      </form>
      {change.isSuccess && (
        <p role="status" className="text-body text-success">
          {t("settings:password.saved")}
        </p>
      )}
      {failed && failed !== WRONG && (
        <p role="alert" className="text-body text-danger">
          {t(failed)}
        </p>
      )}
    </SettingsSection>
  );
}
