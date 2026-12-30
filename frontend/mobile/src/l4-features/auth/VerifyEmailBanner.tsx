// Shown while the account's email is not verified (the web's VerifyEmailBanner): says where the
// link was sent and asks for a new one. The link opens the web page in the browser; when the user
// returns, the profile is fetched again and the banner goes away.
import { useMutation } from "@tanstack/react-query";

import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { breakable } from "../../lib/breakable";
import { AppText, Button, Card } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { authApi } from "./mobile";
import { useMe } from "./use-me";

export function VerifyEmailBanner() {
  const { t } = useAppTranslation();
  const profile = useMe().data;
  const email = profile?.email ?? "";
  const resend = useMutation({ mutationFn: () => authApi.resendVerification(email) });
  if (!profile || profile.email_verified !== false) return null;

  return (
    <Card>
      <AppText accessibilityRole="summary">{t("auth:banner.text", { email: breakable(email) })}</AppText>
      {resend.isSuccess && <Notice message={t("auth:banner.sent", { email: breakable(email) })} />}
      {resend.isError && <Notice tone="error" message={t(errorKey(resend.error, "errors:auth.requestFailed"))} />}
      <Button
        label={t(resend.isPending ? "common:pleaseWait" : "auth:verify.resend")}
        disabled={resend.isPending}
        onPress={() => resend.mutate()}
      />
    </Card>
  );
}
