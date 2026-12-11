import { zodResolver } from "@hookform/resolvers/zod";
import { emailOnlySchema, type EmailOnlyValues } from "@gatherx/schemas";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { forgotPassword } from "../api";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE, AuthLayout, TEXT_LINK } from "./AuthLayout";

/** /forgot-password: asks for a reset link. The answer is the same for every address. */
export function ForgotPasswordPage() {
  const { t } = useAppTranslation();
  const request = useMutation({ mutationFn: forgotPassword });
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: "" },
  });

  return (
    <AuthLayout>
      <h1 id="forgot-title" className={AUTH_TITLE}>
        {t("auth:link.forgotPassword")}
      </h1>
      <p className="text-text-muted">{t("auth:recovery.intro")}</p>
      <form
        onSubmit={handleSubmit(({ email }) => request.mutate(email))}
        noValidate
        aria-labelledby="forgot-title"
        aria-busy={request.isPending}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="forgot-email">{t("auth:field.email")}</Label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "forgot-email-error" : undefined}
            {...register("email")}
          />
          <FieldError id="forgot-email-error" message={errors.email?.message} />
        </div>
        <Button type="submit" loading={request.isPending} className="mt-2 w-full">
          {request.isPending ? t("common:pleaseWait") : t("auth:recovery.action")}
        </Button>
      </form>
      {request.isError && (
        <p role="alert" className="text-sm text-danger">
          {t(errorKey(request.error, "errors:auth.requestFailed"))}
        </p>
      )}
      {request.isSuccess && (
        <p role="status" className="text-sm text-success">
          {t("auth:recovery.sent")}
        </p>
      )}
      <Link to="/login" className={`self-center text-sm ${TEXT_LINK}`}>
        {t("auth:link.backToSignIn")}
      </Link>
    </AuthLayout>
  );
}
