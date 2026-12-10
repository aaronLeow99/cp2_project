import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { resetPassword, sessionKeys } from "../api";
import { useLinkToken } from "../hooks/useLinkToken";
import { AUTH_TITLE, AuthLayout, TEXT_LINK } from "./AuthLayout";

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
  const [mismatch, setMismatch] = useState(false);
  const reset = useMutation({
    mutationFn: (password: string) => resetPassword(token ?? "", password),
    // The backend revoked every session and cleared this browser's cookies.
    onSuccess: () => client.setQueryData(sessionKeys.session, null),
  });
  const unusable =
    !token || (reset.error instanceof AppError && reset.error.key === "errors:auth.linkUnusable");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const same = password === String(data.get("confirm") ?? "");
    setMismatch(!same);
    if (same) reset.mutate(password);
  }

  return (
    <AuthLayout>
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
            onSubmit={submit}
            aria-labelledby="reset-title"
            aria-busy={reset.isPending}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-password">{t("auth:reset.newPassword")}</Label>
              <Input
                id="reset-password"
                name="password"
                type="password"
                autoComplete="new-password"
                aria-describedby="reset-password-note"
                minLength={12}
                maxLength={128}
                required
              />
              <p id="reset-password-note" className="text-sm text-text-muted">
                {t("auth:passwordNote")}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-confirm">{t("auth:reset.confirm")}</Label>
              <Input
                id="reset-confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                aria-invalid={mismatch || undefined}
                aria-describedby={mismatch ? "reset-mismatch" : undefined}
                minLength={12}
                maxLength={128}
                required
              />
              {mismatch && (
                <p id="reset-mismatch" className="text-sm text-danger">
                  {t("auth:reset.mismatch")}
                </p>
              )}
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
    </AuthLayout>
  );
}
