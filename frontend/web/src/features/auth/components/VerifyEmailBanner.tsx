import { useMutation } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { resendVerification } from "../api";

/**
 * Shown in the signed-in shell while `email_verified` is false (GET /users/me), so the user learns
 * about verification before trying to create an activity. Resend asks for a fresh link.
 */
export function VerifyEmailBanner({ email }: { email: string }) {
  const { t } = useAppTranslation();
  const resend = useMutation({ mutationFn: () => resendVerification(email) });
  return (
    <section
      aria-labelledby="verify-banner-text"
      className="mb-6 flex flex-col gap-3 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center"
    >
      <MailCheck aria-hidden="true" className="hidden size-6 shrink-0 sm:block" />
      <div className="flex flex-1 flex-col gap-1">
        <p id="verify-banner-text">{t("auth:banner.text", { email })}</p>
        {resend.isSuccess && (
          <p role="status" className="text-sm text-success">
            {t("auth:banner.sent", { email })}
          </p>
        )}
        {resend.isError && (
          <p role="alert" className="text-sm text-danger">
            {t(errorKey(resend.error, "errors:auth.requestFailed"))}
          </p>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        loading={resend.isPending}
        onClick={() => resend.mutate()}
        className="self-start sm:self-center"
      >
        {resend.isPending ? t("common:pleaseWait") : t("auth:verify.resend")}
      </Button>
    </section>
  );
}
