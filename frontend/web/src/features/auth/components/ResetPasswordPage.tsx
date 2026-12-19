import { zodResolver } from "@hookform/resolvers/zod";
import { resetPasswordSchema, type ResetPasswordValues } from "../../../lib/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { resetPassword } from "../api";
import { setBrowserSession } from "../session-cache";
import { useLinkToken } from "../hooks/useLinkToken";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE, TEXT_LINK } from "../../../components/ui/auth-typography";

/** Shown when the link has no token or the backend rejects it: ask for a new one. */
function UnusableLink() {
  const { t } = useAppTranslation();
  return (
    <>
      <p role="alert" className="text-sm text-danger">
        {t("errors:auth.linkUnusable")}
      </p>
      <Link to="/forgot-password" className={`self-start text-sm ${TEXT_LINK}`}>
        {t("auth:link.requestNew")}
      </Link>
    </>
  );
}

/** /reset-password#token=...: choose a new password; every session is signed out. */
export function ResetPasswordPage() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const token = useLinkToken();
  const reset = useMutation({
    mutationFn: (password: string) => resetPassword(token ?? "", password),
    // The backend revoked every session and cleared this browser's cookies.
    onSuccess: () => setBrowserSession(client, null),
  });
  const unusable =
    !token || (reset.error instanceof AppError && reset.error.key === "errors:auth.linkUnusable");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  return (
    <>
      <h1 id="reset-title" className={AUTH_TITLE}>
        {t("auth:reset.title")}
      </h1>
      {reset.isSuccess ? (
        <>
          <p role="status" className="text-sm text-success">
            {t("auth:reset.success")}
          </p>
          <Button asChild className="w-full">
            <Link to="/login">{t("auth:action.signIn")}</Link>
          </Button>
        </>
      ) : unusable ? (
        <UnusableLink />
      ) : (
        <>
          <form
            onSubmit={handleSubmit(({ password }) => reset.mutate(password))}
            noValidate
            aria-labelledby="reset-title"
            aria-busy={reset.isPending}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-password">{t("auth:reset.newPassword")}</Label>
              <Input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                required
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={
                  errors.password
                    ? "reset-password-note reset-password-error"
                    : "reset-password-note"
                }
                {...register("password")}
              />
              <p id="reset-password-note" className="text-sm text-text-muted">
                {t("auth:passwordNote")}
              </p>
              <FieldError id="reset-password-error" message={errors.password?.message} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-confirm">{t("auth:reset.confirm")}</Label>
              <Input
                id="reset-confirm"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                required
                aria-invalid={errors.confirm ? true : undefined}
                aria-describedby={errors.confirm ? "reset-mismatch" : undefined}
                {...register("confirm")}
              />
              <FieldError id="reset-mismatch" message={errors.confirm?.message} />
            </div>
            <Button type="submit" loading={reset.isPending} className="mt-2 w-full">
              {reset.isPending ? t("common:pleaseWait") : t("auth:reset.action")}
            </Button>
          </form>
          {reset.isError && (
            <p role="alert" className="text-sm text-danger">
              {t(errorKey(reset.error, "errors:auth.requestFailed"))}
            </p>
          )}
        </>
      )}
      {!reset.isSuccess && (
        <Link to="/login" className={`self-center text-sm ${TEXT_LINK}`}>
          {t("auth:link.backToSignIn")}
        </Link>
      )}
    </>
  );
}
