import { zodResolver } from "@hookform/resolvers/zod";
import { emailOnlySchema, type EmailOnlyValues } from "@gatherx/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { resendVerification, sessionKeys, useSession, verifyEmail } from "../api";
import { useLinkToken } from "../hooks/useLinkToken";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE, AuthLayout, TEXT_LINK } from "./AuthLayout";

/** Asks for a new verification link; prefilled with the signed-in address. */
function ResendForm({ email }: { email: string }) {
  const { t } = useAppTranslation();
  const resend = useMutation({ mutationFn: resendVerification });
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email },
  });

  return (
    <>
      <p className="text-text-muted">{t("auth:verify.resendIntro")}</p>
      <form
        onSubmit={handleSubmit((values) => resend.mutate(values.email))}
        noValidate
        aria-busy={resend.isPending}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="verify-email">{t("auth:field.email")}</Label>
          <Input
            id="verify-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "verify-email-error" : undefined}
            {...register("email")}
          />
          <FieldError id="verify-email-error" message={errors.email?.message} />
        </div>
        <Button type="submit" loading={resend.isPending} className="mt-2 w-full">
          {resend.isPending ? t("common:pleaseWait") : t("auth:verify.resend")}
        </Button>
      </form>
      {resend.isError && (
        <p role="alert" className="text-sm text-danger">
          {t(errorKey(resend.error, "errors:auth.requestFailed"))}
        </p>
      )}
      {resend.isSuccess && (
        <p role="status" className="text-sm text-success">
          {t("auth:verify.sent")}
        </p>
      )}
    </>
  );
}

/**
 * /verify-email#token=...: one button uses the link, so a mail scanner opening it changes
 * nothing. Without a usable link the page offers a new one.
 */
export function VerifyEmailPage() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const session = useSession();
  const token = useLinkToken();
  const verify = useMutation({
    mutationFn: () => verifyEmail(token ?? ""),
    // The signed-in profile now reports a verified email, so the banner goes away.
    onSuccess: () => client.invalidateQueries({ queryKey: sessionKeys.session }),
  });
  const signedIn = Boolean(session.data);
  const unusable =
    verify.error instanceof AppError && verify.error.key === "errors:auth.linkUnusable";

  return (
    <AuthLayout>
      <h1 className={AUTH_TITLE}>{t("auth:verify.title")}</h1>
      {verify.isSuccess ? (
        <>
          <p role="status" className="text-sm text-success">
            {t("auth:verify.success")}
          </p>
          <Button asChild className="w-full">
            <Link to={signedIn ? "/" : "/login"}>
              {signedIn ? t("auth:verify.continue") : t("auth:action.signIn")}
            </Link>
          </Button>
        </>
      ) : token && !unusable ? (
        <>
          <p className="text-text-muted">{t("auth:verify.intro")}</p>
          <Button
            type="button"
            loading={verify.isPending}
            onClick={() => verify.mutate()}
            className="mt-2 w-full"
          >
            {verify.isPending ? t("common:pleaseWait") : t("auth:verify.action")}
          </Button>
          {verify.isError && (
            <p role="alert" className="text-sm text-danger">
              {t(errorKey(verify.error, "errors:auth.requestFailed"))}
            </p>
          )}
        </>
      ) : (
        <>
          {unusable && (
            <p role="alert" className="text-sm text-danger">
              {t("errors:auth.linkUnusable")}
            </p>
          )}
          {/* Keyed so the field picks up the address once the session has loaded. */}
          <ResendForm key={session.data?.email ?? ""} email={session.data?.email ?? ""} />
        </>
      )}
      {!signedIn && !verify.isSuccess && (
        <Link to="/login" className={`self-center text-sm ${TEXT_LINK}`}>
          {t("auth:link.backToSignIn")}
        </Link>
      )}
    </AuthLayout>
  );
}
