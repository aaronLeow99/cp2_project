import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "../../../components/ui/button";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { changePasswordSchema, type ChangePasswordValues } from "../../../lib/schemas";
import { useSession } from "../../auth/api";
import { useChangePassword, WRONG_PASSWORD } from "../api";
import { PasswordField } from "./PasswordField";
import { SettingsSection } from "./SettingsSection";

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
          if (cause instanceof AppError && cause.key === WRONG_PASSWORD)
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
      {failed && failed !== WRONG_PASSWORD && (
        <p role="alert" className="text-body text-danger">
          {t(failed)}
        </p>
      )}
    </SettingsSection>
  );
}
